import { gsap } from 'gsap';
import { NEUTRAL_POSE, solveFraming } from '../core/framing.js';
import { travelForSlot } from '../core/loop.js';

/** Idle time after the last manual movement input before Auto resumes. */
export const MANUAL_RESUME_MS = 2000;

const poseOf = (f) => ({ yaw: f.yaw, shiftX: f.shiftX, shiftY: f.shiftY, zoom: f.zoom });

/**
 * Interaction state machine.
 *
 *   welcome --start()--> browse --tap screen--> focus --tap same screen--> detail
 *      ^                   ^  \                  |  \                        |
 *      |                   |   '--scroll/Esc/<---'   '--tap other: refocus   |
 *      |                   '---- tap anywhere / Escape / same screen <-------'
 *
 * Movement modes (what the user sees as AUTO / MANUAL / PAUSED):
 *   - `auto` is the user's PREFERENCE (default ON after Start; OFF for prefers-reduced-motion; the toggle sets it).
 *   - While browsing with auto on, the corridor drifts ("auto" mode).
 *   - Manual wheel/swipe/arrow input switches to temporary "manual" mode; MANUAL_RESUME_MS after the LAST input
 *     the corridor goes back to auto. Every new input restarts the countdown.
 *   - Focusing a poster or opening details "pauses" auto. Nothing resumes while a screen is focused or details are
 *     open; closing returns to browsing and auto continues (if it was on).
 *   - With auto off (toggle, or reduced motion) manual input never returns to auto by itself.
 *
 * Rules
 *  - Exactly one transition is active at a time; starting a new one cancels the old one (tweens AND the
 *    delayed panel reveal), so the UI can never disagree with the camera.
 *  - Taps arrive from the canvas only (InputController): opening a panel can never also close it.
 *  - No DOM or WebGL dependency; everything is injected, which is what makes it unit-testable.
 */
export class GalleryController {
  /**
   * @param {object} d
   * @param {import('./CameraRig.js').CameraRig} d.rig
   * @param {{open(p:object):void, close():void}} d.panel
   * @param {(ndcX:number, ndcY:number)=>object|null} d.pick   hit-test at NDC coords
   * @param {()=>{aspect:number, vfov:number, stacked:boolean}} d.getViewport
   * @param {number} d.spacing
   * @param {number} d.lateral        screenLateral(corridorWidth)
   * @param {number} d.autoSpeed      units / second
   * @param {boolean} d.autoDefault   auto-movement default after Start
   * @param {()=>boolean} [d.reducedMotion]
   * @param {(s:object)=>void} [d.onChange]
   * @param {(fn:()=>void, seconds:number)=>{kill():void}} [d.schedule]  delayed call (injectable for tests)
   * @param {()=>number} [d.now]       clock in ms (injectable for tests)
   * @param {number} [d.manualDelayMs]
   */
  constructor(d) {
    Object.assign(this, d);
    this.reducedMotion = d.reducedMotion ?? (() => false);
    this.now = d.now ?? (() => performance.now());
    this.manualDelayMs = d.manualDelayMs ?? MANUAL_RESUME_MS;
    this.schedule =
      d.schedule ??
      ((fn, seconds) => {
        const call = gsap.delayedCall(seconds, fn);
        return { kill: () => call.kill() };
      });
    this.phase = 'welcome';
    this.auto = false;
    this.manualActive = false; // a manual burst is in progress (auto temporarily yielded)
    this._lastInput = 0;
    this.selection = null; // { slot, projectIndex, side, project }
    this._revealCall = null;
    this._lastMode = null;
  }

  /** 'welcome' | 'auto' | 'manual' | 'paused' */
  get mode() {
    if (this.phase === 'welcome') return 'welcome';
    if (this.phase !== 'browse') return this.auto ? 'paused' : 'manual';
    return this.auto && !this.manualActive ? 'auto' : 'manual';
  }

  get snapshot() {
    return { phase: this.phase, auto: this.auto, mode: this.mode, paused: this.mode === 'paused', selection: this.selection };
  }
  _emit() {
    this._lastMode = this.mode;
    this.onChange?.(this.snapshot);
  }
  _emitIfModeChanged() {
    if (this.mode !== this._lastMode) this._emit();
  }
  /** Push the current state to the UI (used once after wiring). */
  sync() {
    this._emit();
  }

  /** Seconds, shortened (not removed) under prefers-reduced-motion. */
  _dur(seconds) {
    return this.reducedMotion() ? seconds * 0.2 : seconds;
  }

  // ---- lifecycle ----------------------------------------------------------

  start() {
    if (this.phase !== 'welcome') return;
    this.phase = 'browse';
    this.auto = this.autoDefault && !this.reducedMotion();
    this._emit();
  }

  /** Called every frame BEFORE the corridor is updated. */
  update(dt) {
    // Auto comes back MANUAL_RESUME_MS after the last manual input - but only while browsing, so it can never
    // restart during a focus transition or while details are open.
    if (this.manualActive && this.phase === 'browse' && this.now() - this._lastInput >= this.manualDelayMs) {
      this.manualActive = false;
      this._emit();
    }
    let speed = 0;
    // The corridor keeps drifting behind the welcome overlay (unless reduced motion is requested).
    if (this.phase === 'welcome') speed = this.reducedMotion() ? 0 : this.autoSpeed;
    else if (this.mode === 'auto') speed = this.autoSpeed;
    this.rig.advance(dt, speed);
  }

  // ---- user intents -------------------------------------------------------

  setAuto(on) {
    if (this.phase === 'welcome') return;
    if (on && this.phase !== 'browse') this._release(); // auto implies free movement
    this.auto = !!on;
    this.manualActive = false; // an explicit choice overrides any pending manual burst
    this._emit();
  }

  /** Positive = forward. Wheel / swipe / keys all arrive here. */
  scroll(units) {
    if (this.phase === 'welcome' || this.phase === 'detail' || !units) return;
    if (this.phase === 'focus') this._release();
    if (this.auto) {
      this.manualActive = true; // temporary: auto returns MANUAL_RESUME_MS after the last input
      this._lastInput = this.now(); // every input restarts the countdown
    }
    this.rig.nudge(units);
    this._emitIfModeChanged();
  }

  /** A deliberate tap/click on the canvas (swipes are filtered out upstream). */
  tap(ndcX, ndcY) {
    if (this.phase === 'welcome') return;
    if (this.phase === 'detail') {
      this._closeDetail(); // same screen again OR anywhere outside the panel
      return;
    }
    const hit = this.pick(ndcX, ndcY);
    if (!hit) return;
    if (this.phase === 'focus' && this.selection.slot === hit.slot && this.selection.side === hit.side) this._openDetail(); // each position has two posters
    else this._select(hit);
  }

  escape() {
    if (this.phase === 'detail') this._closeDetail();
    else if (this.phase === 'focus') this._release();
  }

  /** Viewport changed (rotation, resize, stacked-layout switch): re-solve any active framing. */
  refreshFraming() {
    if (this.phase !== 'focus' && this.phase !== 'detail') return;
    const f = this._frame(this.phase === 'detail' ? 'detail' : 'select');
    this.rig.goTo({
      travel: travelForSlot(this.selection.slot, this.spacing, f.distance),
      pose: poseOf(f),
      duration: this._dur(0.35),
    });
  }

  // ---- transitions --------------------------------------------------------

  _frame(mode) {
    const v = this.getViewport();
    return solveFraming({ mode, side: this.selection.side, lateral: this.lateral, ...v });
  }

  _track() {
    return { side: this.selection.side, lateral: this.lateral, slotTravel: this.selection.slot * this.spacing };
  }

  _cancelPending() {
    this._revealCall?.kill();
    this._revealCall = null;
  }

  _select(hit) {
    this._cancelPending();
    this.panel.close();
    // Auto is NOT cleared: update() only moves while browsing, so it is paused while a screen is focused or
    // details are open, and is restored automatically when we return to browsing.
    this.manualActive = false;
    this.phase = 'focus';
    this.selection = hit;
    const f = this._frame('select');
    const travel = travelForSlot(hit.slot, this.spacing, f.distance);
    const far = Math.abs(travel - this.rig.travel);
    this.rig.goTo({
      travel,
      pose: poseOf(f),
      track: this._track(),
      duration: this._dur(Math.min(1.9, 1.05 + far * 0.012)),
    });
    this._emit();
  }

  _openDetail() {
    this._cancelPending();
    this.phase = 'detail';
    const f = this._frame('detail');
    const duration = this._dur(1.2);
    this.rig.goTo({
      travel: travelForSlot(this.selection.slot, this.spacing, f.distance),
      pose: poseOf(f),
      track: this._track(),
      duration,
    });
    const project = this.selection.project;
    const reveal = () => {
      this._revealCall = null;
      if (this.phase === 'detail') this.panel.open(project);
    };
    if (duration <= 0) reveal();
    else this._revealCall = this.schedule(reveal, duration * 0.6);
    this._emit();
  }

  _closeDetail() {
    this._cancelPending();
    this.panel.close();
    this._returnToBrowse(0.85);
  }

  _release() {
    this._cancelPending();
    this.panel.close();
    this._returnToBrowse(0.8);
  }

  /** Leave focus/detail without moving along the corridor: only yaw/shift/zoom ease back, so nothing jumps. */
  _returnToBrowse(seconds) {
    this.phase = 'browse';
    this.selection = null;
    this.manualActive = false; // a fresh start: auto (if it was on) continues
    this.rig.poseTo(NEUTRAL_POSE, this._dur(seconds));
    this._emit();
  }
}
