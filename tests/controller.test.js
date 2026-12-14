import { describe, expect, it } from 'vitest';
import { NEUTRAL_POSE, screenLateral, solveFraming } from '../src/core/framing.js';
import { travelForSlot } from '../src/core/loop.js';
import { GalleryController } from '../src/gallery/GalleryController.js';

const VIEW = { aspect: 16 / 9, vfov: 66, stacked: false };
const projects = [{ title: 'A' }, { title: 'B' }, { title: 'C' }];
const hitFor = (slot) => ({ slot, projectIndex: ((slot % 3) + 3) % 3, side: slot % 2 === 0 ? -1 : 1, project: projects[((slot % 3) + 3) % 3] });

function setup(over = {}) {
  const log = { goTo: [], poseTo: [], nudge: [], advance: [], panel: [], scheduled: [] };
  const rig = {
    travel: -10.5,
    goTo: (o) => log.goTo.push(o),
    poseTo: (p, d) => log.poseTo.push({ p, d }),
    nudge: (u) => log.nudge.push(u),
    advance: (dt, speed) => log.advance.push(speed),
  };
  const panel = { open: (p) => log.panel.push(['open', p.title]), close: () => log.panel.push(['close']) };
  let hit = null;
  let reduced = false;
  const clock = { t: 1000 };
  const changes = [];
  const c = new GalleryController({
    rig, panel, spacing: 12, lateral: screenLateral(12), autoSpeed: 1.15, autoDefault: true,
    getViewport: () => VIEW,
    pick: () => hit,
    reducedMotion: () => reduced,
    now: () => clock.t,
    onChange: (s) => changes.push(s),
    schedule: (fn, seconds) => { const e = { fn, seconds, killed: false }; log.scheduled.push(e); return { kill: () => (e.killed = true) }; },
    ...over,
  });
  const fire = () => log.scheduled.filter((e) => !e.killed).forEach((e) => { e.killed = true; e.fn(); });
  return { c, log, clock, setHit: (h) => (hit = h), setReduced: (v) => (reduced = v), fire, changes };
}

describe('welcome', () => {
  it('ignores scroll and taps, but the corridor keeps drifting behind the overlay', () => {
    const { c, log, setHit } = setup();
    setHit(hitFor(0));
    c.scroll(5); c.tap(0, 0);
    expect(c.phase).toBe('welcome');
    expect(log.nudge).toEqual([]);
    expect(log.goTo).toEqual([]);
    c.update(0.016);
    expect(log.advance.at(-1)).toBeCloseTo(1.15);
  });

  it('start() enters browse with auto ON by default', () => {
    const { c } = setup();
    c.start();
    expect(c.phase).toBe('browse');
    expect(c.auto).toBe(true);
  });

  it('honours auto_movement: false from YAML', () => {
    const { c } = setup({ autoDefault: false });
    c.start();
    expect(c.auto).toBe(false);
  });
});

describe('selection flow', () => {
  it('first tap frames the screen (focus), second tap opens details (panel after the move starts)', () => {
    const { c, log, setHit, fire } = setup();
    c.start();
    setHit(hitFor(2));
    c.tap(0, 0);
    expect(c.phase).toBe('focus');
    expect(c.auto).toBe(true); // preference kept...
    expect(c.snapshot.paused).toBe(true); // ...but paused while a screen is focused
    const sel = solveFraming({ mode: 'select', side: -1, lateral: screenLateral(12), ...VIEW });
    expect(log.goTo.at(-1).travel).toBeCloseTo(travelForSlot(2, 12, sel.distance));
    expect(log.goTo.at(-1).pose.yaw).toBeCloseTo(sel.yaw);
    expect(log.panel.some((e) => e[0] === 'open')).toBe(false);

    c.tap(0, 0);
    expect(c.phase).toBe('detail');
    const det = solveFraming({ mode: 'detail', side: -1, lateral: screenLateral(12), ...VIEW });
    expect(log.goTo.at(-1).travel).toBeCloseTo(travelForSlot(2, 12, det.distance));
    expect(log.panel.some((e) => e[0] === 'open')).toBe(false); // not yet: waits for the move
    fire();
    expect(log.panel.at(-1)).toEqual(['open', 'C']); // slot 2 -> project index 2
  });

  it('tapping a different screen while focused re-focuses instead of opening details', () => {
    const { c, setHit } = setup();
    c.start(); setHit(hitFor(1)); c.tap(0, 0); setHit(hitFor(2)); c.tap(0, 0);
    expect(c.phase).toBe('focus');
    expect(c.selection.slot).toBe(2);
  });

  it('each position has two posters: the other wall at the SAME position re-focuses, only the same poster opens details', () => {
    const { c, setHit } = setup();
    c.start(); setHit({ ...hitFor(1), side: -1 }); c.tap(0, 0);
    setHit({ ...hitFor(1), side: 1 }); c.tap(0, 0);
    expect(c.phase).toBe('focus');
    expect(c.selection.side).toBe(1);
    c.tap(0, 0);
    expect(c.phase).toBe('detail');
  });

  it('empty-space taps do nothing while browsing or focused', () => {
    const { c, setHit, log } = setup();
    c.start(); setHit(null); c.tap(0, 0);
    expect(c.phase).toBe('browse');
    setHit(hitFor(1)); c.tap(0, 0); setHit(null); c.tap(0, 0);
    expect(c.phase).toBe('focus');
    expect(log.poseTo).toEqual([]);
  });
});

describe('closing details', () => {
  const openDetail = () => {
    const ctx = setup();
    ctx.c.start(); ctx.setHit(hitFor(1)); ctx.c.tap(0, 0); ctx.c.tap(0, 0); ctx.fire();
    return ctx;
  };

  it('same screen again closes', () => {
    const { c, log, setHit } = openDetail();
    setHit(hitFor(1)); c.tap(0, 0);
    expect(c.phase).toBe('browse');
    expect(log.panel.at(-1)).toEqual(['close']);
    expect(log.poseTo.at(-1).p).toEqual(NEUTRAL_POSE);
  });

  it('a tap outside the panel (empty canvas or another screen) closes', () => {
    for (const hit of [null, hitFor(2)]) {
      const { c, setHit } = openDetail();
      setHit(hit); c.tap(0, 0);
      expect(c.phase).toBe('browse');
      expect(c.selection).toBeNull();
    }
  });

  it('Escape closes details and also releases a plain focus', () => {
    const a = openDetail(); a.c.escape();
    expect(a.c.phase).toBe('browse');
    const b = setup(); b.c.start(); b.setHit(hitFor(1)); b.c.tap(0, 0); b.c.escape();
    expect(b.c.phase).toBe('browse');
  });

  it('closing never moves along the corridor (no jump): only the pose eases back', () => {
    const { c, log } = openDetail();
    const before = log.goTo.length;
    c.escape();
    expect(log.goTo.length).toBe(before);
    expect(log.poseTo.length).toBe(1);
  });
});

describe('REGRESSION: original open-then-immediately-close race', () => {
  it('opening details can never be followed by a spurious close; the panel opens exactly once and stays', () => {
    const { c, log, setHit, fire } = setup();
    c.start(); setHit(hitFor(1)); c.tap(0, 0); c.tap(0, 0); // the original's 2nd click also fired a close here
    fire();
    expect(c.phase).toBe('detail');
    expect(log.panel.filter((e) => e[0] === 'open').length).toBe(1);
    expect(log.panel.at(-1)).toEqual(['open', 'B']); // nothing closed it afterwards
  });

  it('closing before the delayed reveal fires cancels it (no ghost panel)', () => {
    const { c, log, setHit, fire } = setup();
    c.start(); setHit(hitFor(1)); c.tap(0, 0); c.tap(0, 0);
    c.escape(); // user closes mid-animation
    fire(); // a stale timer must not resurrect the panel
    expect(log.panel.some((e) => e[0] === 'open')).toBe(false);
    expect(c.phase).toBe('browse');
  });

  it('panel visibility and controller phase can never disagree', () => {
    const { c, log, setHit, fire } = setup();
    c.start();
    let open = false;
    log.panel.push = (e) => { open = e[0] === 'open'; return 0; };
    setHit(hitFor(1)); c.tap(0, 0); c.tap(0, 0); fire();
    expect(open).toBe(c.phase === 'detail');
    c.tap(0, 0);
    expect(open).toBe(c.phase === 'detail');
  });
});

describe('scroll and auto', () => {
  it('scroll while focused releases the selection then moves in (temporary) manual mode', () => {
    const { c, log, setHit } = setup();
    c.start(); setHit(hitFor(1)); c.tap(0, 0);
    c.scroll(2);
    expect(c.phase).toBe('browse');
    expect(c.snapshot.mode).toBe('manual');
    expect(c.auto).toBe(true); // the preference is kept; auto comes back after 2 s of no input
    expect(log.nudge).toEqual([2]);
  });

  it('scroll is ignored while details are open', () => {
    const { c, log, setHit } = setup();
    c.start(); setHit(hitFor(1)); c.tap(0, 0); c.tap(0, 0);
    c.scroll(3);
    expect(c.phase).toBe('detail');
    expect(log.nudge).toEqual([]);
  });

  it('toggling Auto ON during details closes them and resumes movement', () => {
    const { c, setHit, fire, log } = setup();
    c.start(); setHit(hitFor(1)); c.tap(0, 0); c.tap(0, 0); fire();
    c.setAuto(true);
    expect(c.phase).toBe('browse');
    expect(c.auto).toBe(true);
    expect(log.panel.at(-1)).toEqual(['close']);
    c.update(0.016);
    expect(log.advance.at(-1)).toBeCloseTo(1.15);
  });

  it('auto drift only runs when browsing with auto on', () => {
    const { c, log, setHit } = setup();
    c.start(); c.update(0.016); expect(log.advance.at(-1)).toBeGreaterThan(0);
    c.setAuto(false); c.update(0.016); expect(log.advance.at(-1)).toBe(0);
    setHit(hitFor(1)); c.tap(0, 0); c.update(0.016); expect(log.advance.at(-1)).toBe(0);
  });
});

describe('prefers-reduced-motion', () => {
  it('no drift behind the welcome, auto defaults OFF, transitions are shortened not removed', () => {
    const { c, log, setHit, setReduced } = setup();
    setReduced(true);
    c.update(0.016); expect(log.advance.at(-1)).toBe(0);
    c.start(); expect(c.auto).toBe(false);
    setHit(hitFor(1)); c.tap(0, 0);
    expect(log.goTo.at(-1).duration).toBeGreaterThan(0);
    expect(log.goTo.at(-1).duration).toBeLessThan(0.5);
  });

  it('an explicit Auto toggle is still honoured', () => {
    const { c, log, setReduced } = setup();
    setReduced(true); c.start(); c.setAuto(true); c.update(0.016);
    expect(log.advance.at(-1)).toBeGreaterThan(0);
  });
});

describe('viewport changes', () => {
  it('refreshFraming re-solves for a stacked layout while details are open', () => {
    let view = VIEW;
    const { c, log, setHit, fire } = setup({ getViewport: () => view });
    c.start(); setHit(hitFor(1)); c.tap(0, 0); c.tap(0, 0); fire();
    const before = log.goTo.at(-1).pose;
    view = { aspect: 390 / 844, vfov: 74, stacked: true };
    c.refreshFraming();
    const after = log.goTo.at(-1).pose;
    expect(after.shiftY).toBeGreaterThan(0.3); // screen moved up for the bottom panel
    expect(after).not.toEqual(before);
  });

  it('refreshFraming is a no-op while browsing', () => {
    const { c, log } = setup(); c.start(); c.refreshFraming();
    expect(log.goTo).toEqual([]);
  });
});

describe('Auto is paused while a screen is focused / details are open, then restored', () => {
  const run = (autoBefore) => {
    const ctx = setup();
    ctx.c.start();
    ctx.c.setAuto(autoBefore);
    ctx.setHit(hitFor(1));
    return ctx;
  };

  it('Auto ON before -> no drift during focus and detail -> ON again after closing', () => {
    const { c, log, fire, setHit } = run(true);
    c.tap(0, 0); c.update(0.016); expect(log.advance.at(-1)).toBe(0);
    c.tap(0, 0); fire(); c.update(0.016); expect(log.advance.at(-1)).toBe(0);
    expect(c.snapshot).toMatchObject({ auto: true, paused: true, phase: 'detail' });
    setHit(hitFor(1)); c.tap(0, 0); // close
    expect(c.snapshot).toMatchObject({ auto: true, paused: false, phase: 'browse' });
    c.update(0.016); expect(log.advance.at(-1)).toBeCloseTo(1.15);
  });

  it('Auto OFF before -> stays OFF after closing (never silently switched on)', () => {
    const { c, log, fire } = run(false);
    c.tap(0, 0); c.tap(0, 0); fire(); c.escape();
    expect(c.auto).toBe(false);
    c.update(0.016); expect(log.advance.at(-1)).toBe(0);
  });

  it('Escape from plain focus also restores Auto', () => {
    const { c } = run(true);
    c.tap(0, 0); c.escape();
    expect(c.snapshot).toMatchObject({ auto: true, paused: false, phase: 'browse' });
  });

  it('manual scroll during focus ends the focus and starts a manual burst (auto returns after 2 s idle)', () => {
    const { c, clock } = run(true);
    c.tap(0, 0); c.scroll(2);
    expect(c.snapshot).toMatchObject({ phase: 'browse', mode: 'manual', auto: true });
    clock.t += 2000; c.update(0.016);
    expect(c.mode).toBe('auto');
  });
});

describe('Automatic <-> Manual movement modes (2 s idle returns to Auto)', () => {
  const started = () => { const ctx = setup(); ctx.c.start(); return ctx; };

  it('Auto is ON after Start and the mode is shown as auto', () => {
    const { c, changes } = started();
    expect(c.snapshot).toMatchObject({ auto: true, mode: 'auto', phase: 'browse' });
    expect(changes.at(-1).mode).toBe('auto');
  });

  it('wheel/swipe input switches to Manual immediately and stops the drift', () => {
    const { c, log, changes } = started();
    c.scroll(1);
    expect(c.mode).toBe('manual');
    expect(changes.at(-1).mode).toBe('manual'); // the UI is told
    c.update(0.016);
    expect(log.advance.at(-1)).toBe(0);
    expect(log.nudge).toEqual([1]);
  });

  it('returns to Auto after 2 seconds without input - not before', () => {
    const { c, clock, log, changes } = started();
    c.scroll(1);
    clock.t += 1999; c.update(0.016);
    expect(c.mode).toBe('manual'); expect(log.advance.at(-1)).toBe(0);
    clock.t += 1; c.update(0.016);
    expect(c.mode).toBe('auto');
    expect(log.advance.at(-1)).toBeCloseTo(1.15);
    expect(changes.at(-1).mode).toBe('auto');
  });

  it('every new input restarts the 2 second countdown', () => {
    const { c, clock } = started();
    c.scroll(1);
    clock.t += 1500; c.update(0.016); c.scroll(1); // 1.5 s in: another input
    clock.t += 1500; c.update(0.016); // 3 s after the first input, 1.5 s after the second
    expect(c.mode).toBe('manual');
    clock.t += 499; c.update(0.016); expect(c.mode).toBe('manual');
    clock.t += 1; c.update(0.016); expect(c.mode).toBe('auto');
    // and a burst of continuous input keeps it manual indefinitely
    for (let i = 0; i < 40; i++) { clock.t += 100; c.scroll(0.2); c.update(0.016); }
    expect(c.mode).toBe('manual');
  });

  it('keyboard / swipe use the same path (any scroll() call is manual input)', () => {
    const { c } = started(); c.scroll(-1.4); expect(c.mode).toBe('manual');
  });

  it('never resumes by itself when the user turned Auto OFF', () => {
    const { c, clock, log } = started();
    c.setAuto(false); c.scroll(1);
    clock.t += 60_000; c.update(0.016);
    expect(c.mode).toBe('manual'); expect(log.advance.at(-1)).toBe(0);
  });

  it('does NOT resume while a poster is being focused or details are open', () => {
    const { c, clock, log, setHit, fire } = started();
    c.scroll(1); // manual burst in progress
    setHit(hitFor(1)); c.tap(0, 0); // focus the poster
    clock.t += 10_000; c.update(0.016);
    expect(c.phase).toBe('focus'); expect(log.advance.at(-1)).toBe(0); expect(c.mode).toBe('paused');
    c.tap(0, 0); fire(); // open details
    clock.t += 10_000; c.update(0.016);
    expect(c.phase).toBe('detail'); expect(log.advance.at(-1)).toBe(0); expect(c.mode).toBe('paused');
    expect(log.goTo.length).toBe(2); // and the camera was not touched by the timer
  });

  it('closing details restores Auto (the previous state), even if the manual timer expired meanwhile', () => {
    const { c, clock, log, setHit, fire } = started();
    c.scroll(1); setHit(hitFor(1)); c.tap(0, 0); c.tap(0, 0); fire();
    clock.t += 30_000; c.update(0.016);
    c.escape();
    expect(c.snapshot).toMatchObject({ phase: 'browse', mode: 'auto' });
    c.update(0.016); expect(log.advance.at(-1)).toBeCloseTo(1.15);
  });

  it('manual input while details are open is ignored (no mode change, no timer)', () => {
    const { c, setHit, fire } = started();
    setHit(hitFor(1)); c.tap(0, 0); c.tap(0, 0); fire();
    c.scroll(5);
    expect(c.mode).toBe('paused');
    expect(c.manualActive).toBe(false);
  });

  it('toggling Auto while in a manual burst takes effect at once', () => {
    const { c } = started();
    c.scroll(1); c.setAuto(true); expect(c.mode).toBe('auto');
    c.scroll(1); c.setAuto(false); expect(c.mode).toBe('manual'); expect(c.auto).toBe(false);
  });

  it('REDUCED MOTION: Auto defaults OFF, manual input never brings it back, explicit toggle still works', () => {
    const { c, clock, log, setReduced } = setup();
    setReduced(true); c.start();
    expect(c.snapshot).toMatchObject({ auto: false, mode: 'manual' });
    c.scroll(1); clock.t += 10_000; c.update(0.016);
    expect(c.mode).toBe('manual'); expect(log.advance.at(-1)).toBe(0);
    c.setAuto(true); c.update(0.016);
    expect(c.mode).toBe('auto'); expect(log.advance.at(-1)).toBeCloseTo(1.15);
  });
});
