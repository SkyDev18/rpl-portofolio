/*
 * Gesture classification, kept free of DOM so it can be unit-tested.
 *
 * Problem in the original: a vertical swipe also produced a click on release, which
 * could select whatever screen the finger lifted over. Here a pointer is either a
 * TAP (never moved beyond the slop, short) or a SWIPE/DRAG (moved beyond it) - never
 * both - and only taps are reported as selections.
 */

export const GESTURE = Object.freeze({
  TAP_SLOP_TOUCH: 10, // px a finger may wander and still count as a tap
  TAP_SLOP_MOUSE: 5,
  MAX_TAP_MS: 600, // long-press is not a selection
  SWIPE_START: 10, // px of vertical travel before a swipe starts scrolling (dead zone)
});

export class GestureTracker {
  constructor(options = {}) {
    this.o = { ...GESTURE, ...options };
    this.reset();
  }

  reset() {
    this.active = false;
    this.id = null;
    this.type = 'touch';
    this.startX = this.startY = this.lastY = 0;
    this.startT = 0;
    this.moved = false; // moved beyond the tap slop
    this.scrolling = false; // swipe recognised (vertical, past dead zone)
    this.cancelled = false; // e.g. second finger landed
  }

  begin(id, x, y, t, pointerType = 'touch') {
    if (this.active) {
      this.cancelled = true; // multi-touch: neither tap nor swipe
      return;
    }
    this.reset();
    this.active = true;
    this.id = id;
    this.type = pointerType;
    this.startX = x;
    this.startY = this.lastY = y;
    this.startT = t;
  }

  /** @returns {number} scroll amount in px for this move (positive = finger moved UP), 0 if none */
  move(id, x, y) {
    if (!this.active || id !== this.id || this.cancelled) return 0;
    const slop = this.type === 'mouse' ? this.o.TAP_SLOP_MOUSE : this.o.TAP_SLOP_TOUCH;
    const dx = x - this.startX;
    const dy = y - this.startY;
    if (!this.moved && Math.hypot(dx, dy) > slop) this.moved = true;
    if (this.type === 'mouse') return 0; // desktop scrolls with the wheel; dragging only suppresses the tap

    if (!this.scrolling) {
      // Vertical intent: past the dead zone and more vertical than horizontal.
      if (Math.abs(dy) > this.o.SWIPE_START && Math.abs(dy) > Math.abs(dx)) {
        this.scrolling = true;
        this.lastY = y; // start counting here so the swipe does not jump by the dead zone
      }
      return 0;
    }
    const delta = this.lastY - y;
    this.lastY = y;
    return delta;
  }

  /** @returns {{type:'tap'|'swipe'|'none', x:number, y:number}} */
  end(id, x, y, t) {
    if (!this.active || id !== this.id) return { type: 'none', x, y };
    const wasCancelled = this.cancelled;
    const isTap = !wasCancelled && !this.moved && t - this.startT <= this.o.MAX_TAP_MS;
    const out = { type: isTap ? 'tap' : this.scrolling || this.moved ? 'swipe' : 'none', x, y };
    this.reset();
    return out;
  }

  cancel() {
    this.reset();
  }
}

/**
 * Convert a wheel event to corridor units. Positive = forward.
 * `scrollDownForward` is the YAML option `scroll_direction` (true: scroll down = forward).
 */
export function wheelToUnits({ deltaY, deltaMode = 0 }, { speed, scrollDownForward = true, pageHeight = 800 }) {
  let dy = deltaY;
  if (deltaMode === 1) dy *= 16; // lines -> px
  else if (deltaMode === 2) dy *= pageHeight; // pages -> px
  dy = Math.max(-400, Math.min(400, dy)); // tame notchy mice and fast flicks
  return dy * speed * (scrollDownForward ? 1 : -1);
}
