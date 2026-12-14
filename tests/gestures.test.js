import { describe, expect, it } from 'vitest';
import { GESTURE, GestureTracker, wheelToUnits } from '../src/interactions/gestures.js';

const touch = () => new GestureTracker();

describe('GestureTracker', () => {
  it('a still, short touch is a tap', () => {
    const g = touch();
    g.begin(1, 100, 100, 0, 'touch');
    g.move(1, 103, 102);
    expect(g.end(1, 103, 102, 120).type).toBe('tap');
  });

  it('a vertical swipe never produces a tap, even if it ends over a screen', () => {
    const g = touch();
    g.begin(1, 100, 400, 0, 'touch');
    let scrolled = 0;
    for (let y = 395; y >= 200; y -= 5) scrolled += g.move(1, 100, y);
    expect(scrolled).toBeGreaterThan(0);
    expect(g.end(1, 100, 200, 300).type).toBe('swipe');
  });

  it('swipe up reports a POSITIVE amount (forward) and swipe down a negative one', () => {
    const up = touch(); up.begin(1, 0, 300, 0); let a = 0; for (let y = 290; y > 150; y -= 10) a += up.move(1, 0, y);
    const down = touch(); down.begin(1, 0, 300, 0); let b = 0; for (let y = 310; y < 450; y += 10) b += down.move(1, 0, y);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeLessThan(0);
  });

  it('applies a dead zone: tiny finger jitter does not scroll', () => {
    const g = touch();
    g.begin(1, 0, 300, 0);
    let total = 0;
    for (const y of [301, 299, 304, 297, 302, 300]) total += g.move(1, 0, y);
    expect(total).toBe(0);
  });

  it('does not jump by the dead zone when the swipe starts', () => {
    const g = touch();
    g.begin(1, 0, 300, 0);
    let first = 0;
    for (let y = 299; y > 250 && first === 0; y--) first = g.move(1, 0, y);
    expect(first === 0 || Math.abs(first) <= 2).toBe(true);
  });

  it('a mostly horizontal drag is neither a tap nor a vertical scroll', () => {
    const g = touch();
    g.begin(1, 100, 300, 0);
    let s = 0;
    for (let x = 110; x < 300; x += 10) s += g.move(1, x, 305);
    expect(s).toBe(0);
    expect(g.end(1, 300, 305, 200).type).toBe('swipe');
  });

  it('a long press is not a tap', () => {
    const g = touch();
    g.begin(1, 5, 5, 0);
    expect(g.end(1, 5, 5, GESTURE.MAX_TAP_MS + 50).type).not.toBe('tap');
  });

  it('a second finger cancels both tap and swipe (pinch / two-finger gestures)', () => {
    const g = touch();
    g.begin(1, 100, 100, 0);
    g.begin(2, 200, 100, 10);
    expect(g.end(2, 200, 100, 50).type).toBe('none');
    expect(g.end(1, 100, 100, 60).type).not.toBe('tap');
  });

  it('mouse: click is a tap, dragging suppresses the tap and never scrolls', () => {
    const click = new GestureTracker();
    click.begin(1, 50, 50, 0, 'mouse');
    expect(click.end(1, 51, 50, 80).type).toBe('tap');
    const drag = new GestureTracker();
    drag.begin(1, 50, 50, 0, 'mouse');
    expect(drag.move(1, 50, 200)).toBe(0);
    expect(drag.end(1, 50, 200, 200).type).not.toBe('tap');
  });

  it('ignores events from other pointers and resets cleanly between gestures', () => {
    const g = touch();
    g.begin(1, 0, 0, 0);
    expect(g.move(9, 0, 100)).toBe(0);
    expect(g.end(9, 0, 100, 10).type).toBe('none');
    expect(g.end(1, 0, 0, 20).type).toBe('tap');
    g.begin(2, 0, 0, 100);
    expect(g.end(2, 0, 0, 150).type).toBe('tap');
  });
});

describe('wheelToUnits (YAML scroll_direction)', () => {
  const opt = { speed: 0.012 };
  it('scroll_direction: true (default) - wheel DOWN = forward (+), wheel UP = backward (-)', () => {
    expect(wheelToUnits({ deltaY: 100 }, opt)).toBeCloseTo(1.2);
    expect(wheelToUnits({ deltaY: -100 }, opt)).toBeCloseTo(-1.2);
    expect(wheelToUnits({ deltaY: 100 }, { ...opt, scrollDownForward: true })).toBeCloseTo(1.2);
  });
  it('scroll_direction: false - wheel DOWN = backward (-), wheel UP = forward (+)', () => {
    expect(wheelToUnits({ deltaY: 100 }, { ...opt, scrollDownForward: false })).toBeCloseTo(-1.2);
    expect(wheelToUnits({ deltaY: -100 }, { ...opt, scrollDownForward: false })).toBeCloseTo(1.2);
  });
  it('normalises line/page modes and clamps huge flicks, in both directions', () => {
    expect(wheelToUnits({ deltaY: 3, deltaMode: 1 }, opt)).toBeCloseTo(3 * 16 * 0.012);
    expect(wheelToUnits({ deltaY: 1, deltaMode: 2 }, { ...opt, pageHeight: 500 })).toBeCloseTo(400 * 0.012); // 500px clamped to 400
    expect(wheelToUnits({ deltaY: 99999 }, opt)).toBeCloseTo(400 * 0.012);
    expect(wheelToUnits({ deltaY: -99999 }, { ...opt, scrollDownForward: false })).toBeCloseTo(400 * 0.012);
  });
  it('touch swipes are NOT affected by it: swipe up is always forward (positive)', () => {
    const g = new GestureTracker(); g.begin(1, 0, 300, 0); let a = 0; for (let y = 290; y > 150; y -= 10) a += g.move(1, 0, y);
    expect(a).toBeGreaterThan(0);
  });
});
