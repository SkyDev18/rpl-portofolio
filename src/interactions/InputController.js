import { GestureTracker, wheelToUnits } from './gestures.js';

/**
 * Translates raw DOM input into three intents: scroll(units), tap(clientX, clientY), escape().
 *  - Desktop: wheel scrolls; a click without dragging is a tap.
 *  - Touch/pen: vertical swipe scrolls; a short, still touch is a tap. Swipes never tap.
 *  - Keyboard: ArrowDown/ArrowUp scroll, Escape closes.
 * Forward is POSITIVE everywhere. Swipe up and ArrowDown go forward; the wheel follows `scroll_direction`.
 */
export class InputController {
  /**
   * @param {object} o
   * @param {HTMLElement} o.element
   * @param {(units:number)=>void} o.onScroll
   * @param {(e:{clientX:number, clientY:number})=>void} o.onTap
   * @param {()=>void} o.onEscape
   * @param {number} [o.wheelSpeed]  units per wheel px
   * @param {number} [o.touchSpeed]  units per swipe px
   * @param {boolean} [o.scrollDownForward]  YAML scroll_direction: true = wheel down moves forward
   */
  constructor({ element, onScroll, onTap, onEscape, wheelSpeed = 0.012, touchSpeed = 0.055, scrollDownForward = true }) {
    this.scrollDownForward = scrollDownForward;
    this.el = element;
    this.onScroll = onScroll;
    this.onTap = onTap;
    this.onEscape = onEscape;
    this.wheelSpeed = wheelSpeed;
    this.touchSpeed = touchSpeed;
    this.tracker = new GestureTracker();

    this._wheel = (e) => this._handleWheel(e);
    this._down = (e) => this._handleDown(e);
    this._move = (e) => this._handleMove(e);
    this._up = (e) => this._handleUp(e);
    this._cancel = () => this.tracker.cancel();
    this._key = (e) => this._handleKey(e);

    element.addEventListener('wheel', this._wheel, { passive: false });
    element.addEventListener('pointerdown', this._down);
    element.addEventListener('pointermove', this._move);
    element.addEventListener('pointerup', this._up);
    element.addEventListener('pointercancel', this._cancel);
    window.addEventListener('keydown', this._key);
  }

  _handleWheel(e) {
    if (e.ctrlKey) return; // browser pinch-zoom gesture: leave it alone
    e.preventDefault();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    this.onScroll(wheelToUnits(e, { speed: this.wheelSpeed, scrollDownForward: this.scrollDownForward, pageHeight: window.innerHeight }));
  }

  _handleDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.tracker.begin(e.pointerId, e.clientX, e.clientY, e.timeStamp, e.pointerType);
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone */
    }
  }

  _handleMove(e) {
    const px = this.tracker.move(e.pointerId, e.clientX, e.clientY);
    if (px) this.onScroll(px * this.touchSpeed); // finger up => positive => forward
  }

  _handleUp(e) {
    const r = this.tracker.end(e.pointerId, e.clientX, e.clientY, e.timeStamp);
    if (r.type === 'tap') this.onTap({ clientX: r.x, clientY: r.y });
  }

  _handleKey(e) {
    if (e.key === 'Escape') this.onEscape();
    else if (e.key === 'ArrowDown' && !e.target.closest?.('button')) this.onScroll(1.4);
    else if (e.key === 'ArrowUp' && !e.target.closest?.('button')) this.onScroll(-1.4);
  }

  dispose() {
    this.el.removeEventListener('wheel', this._wheel);
    this.el.removeEventListener('pointerdown', this._down);
    this.el.removeEventListener('pointermove', this._move);
    this.el.removeEventListener('pointerup', this._up);
    this.el.removeEventListener('pointercancel', this._cancel);
    window.removeEventListener('keydown', this._key);
  }
}
