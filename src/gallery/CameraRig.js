import { gsap } from 'gsap';
import { EYE_Y, trackYaw } from '../core/framing.js';
import { clamp, damp, lerp, smoothstep } from '../core/math.js';
import { clampTravel } from '../core/loop.js';

/**
 * Owns the camera and the corridor `travel` value. It is the ONLY writer of both.
 *
 * The camera never translates: it sits at (0, EYE_Y, 0) and only yaws, zooms and applies an off-axis view
 * shift. Forward motion is expressed purely through `travel`.
 */
export class CameraRig {
  constructor(camera, { spacing, projectCount, looping, startTravel }) {
    this.camera = camera;
    this.limits = { spacing, projectCount, looping };
    this.travel = startTravel;
    this.targetTravel = startTravel;
    this.pose = { yaw: 0, shiftX: 0, shiftY: 0, zoom: 1 };
    this.tweening = false;
    this._timeline = null;
    this._viewW = 1;
    this._viewH = 1;
    this._applied = { yaw: NaN, shiftX: NaN, shiftY: NaN, zoom: NaN, w: NaN, h: NaN };
    camera.position.set(0, EYE_Y, 0);
    this.applyCamera(true);
  }

  setViewport(w, h) {
    this._viewW = Math.max(1, w);
    this._viewH = Math.max(1, h);
    this.applyCamera(true);
  }

  /** Forward is positive. Smoothed toward in advance(). */
  nudge(units) {
    this.targetTravel += units;
  }

  /** Per-frame movement. `speed` is auto-drift in units/second (0 = none). */
  advance(dt, speed = 0) {
    if (!this.tweening) {
      this.targetTravel = clampTravel(this.targetTravel + speed * dt, this.limits);
      this.travel = damp(this.travel, this.targetTravel, 4, dt);
    }
    this.applyCamera();
  }

  /**
   * Tween travel and pose together. Interrupts any tween in flight.
   * `track` ({side, lateral, slotTravel}) keeps the camera pointed at the poster while it flies in, so the
   * poster stays near the middle of the view and the turn ends exactly front-on.
   */
  goTo({ travel = this.travel, pose = this.pose, duration, ease = 'power2.inOut', track = null, onComplete }) {
    this.killTween();
    const target = { yaw: pose.yaw, shiftX: pose.shiftX, shiftY: pose.shiftY, zoom: pose.zoom ?? 1 };
    const endTravel = clampTravel(travel, this.limits);
    const finish = () => {
      this.pose.yaw = target.yaw; // land exactly on the solved pose
      this.tweening = false;
      this.targetTravel = this.travel;
      this._timeline = null;
      this.applyCamera();
      onComplete?.();
    };
    if (duration <= 0) {
      this.travel = endTravel;
      Object.assign(this.pose, target);
      this.targetTravel = this.travel;
      this.applyCamera();
      onComplete?.();
      return;
    }
    this.tweening = true;
    const yaw0 = this.pose.yaw;
    const timeline = gsap.timeline({
      onComplete: finish,
      onUpdate: () => {
        this.targetTravel = this.travel;
        if (track) {
          const w = smoothstep(0, 0.4, timeline.progress()); // ease from the current yaw onto the tracking yaw
          this.pose.yaw = lerp(yaw0, trackYaw(track.side, track.lateral, track.slotTravel - this.travel), w);
        }
        this.applyCamera();
      },
    });
    timeline.to(this, { travel: endTravel, duration, ease }, 0);
    const poseTween = { shiftX: target.shiftX, shiftY: target.shiftY, zoom: target.zoom, duration, ease };
    if (!track) poseTween.yaw = target.yaw;
    timeline.to(this.pose, poseTween, 0);
    this._timeline = timeline;
  }

  /** Tween only the pose; scrolling stays live while it runs. */
  poseTo(pose, duration, ease = 'power2.inOut') {
    this.killTween();
    this.targetTravel = this.travel;
    const t = { yaw: pose.yaw, shiftX: pose.shiftX, shiftY: pose.shiftY, zoom: pose.zoom ?? 1 };
    if (duration <= 0) {
      Object.assign(this.pose, t);
      this.applyCamera();
      return;
    }
    this._timeline = gsap
      .timeline({ onUpdate: () => this.applyCamera(), onComplete: () => (this._timeline = null) })
      .to(this.pose, { ...t, duration, ease }, 0);
  }

  killTween() {
    if (this._timeline) {
      this._timeline.kill();
      this._timeline = null;
    }
    if (this.tweening) {
      this.tweening = false;
      this.targetTravel = this.travel;
    }
  }

  /** Debug / test helper: jump with no animation. Never used by normal interaction. */
  jumpTo(travel) {
    this.killTween();
    this.travel = this.targetTravel = clampTravel(travel, this.limits);
  }

  applyCamera(force = false) {
    const a = this._applied;
    const p = this.pose;
    if (!force && a.yaw === p.yaw && a.shiftX === p.shiftX && a.shiftY === p.shiftY && a.zoom === p.zoom) return;
    a.yaw = p.yaw;
    a.shiftX = p.shiftX;
    a.shiftY = p.shiftY;
    a.zoom = p.zoom;
    this.camera.rotation.y = clamp(p.yaw, -Math.PI, Math.PI);
    this.camera.zoom = p.zoom;
    // Off-axis shift: positive offsetX moves the content LEFT, positive offsetY moves it UP.
    // (setViewOffset / clearViewOffset both rebuild the projection matrix, so zoom is applied too.)
    const ox = (-p.shiftX * this._viewW) / 2;
    const oy = (p.shiftY * this._viewH) / 2;
    if (Math.abs(ox) < 0.01 && Math.abs(oy) < 0.01) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this._viewW, this._viewH, ox, oy, this._viewW, this._viewH);
  }

  dispose() {
    this.killTween();
  }
}
