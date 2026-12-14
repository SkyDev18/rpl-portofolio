import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { START_LEAD, computeRing } from '../src/core/loop.js';
import { VIS, planVisibility, screenAlpha } from '../src/core/visibility.js';
import { Corridor } from '../src/gallery/Corridor.js';

const build = (n, spacing = 12) => {
  const plan = planVisibility({ projectCount: n, spacing, looping: true });
  const ring = computeRing({ spacing: plan.spacing, fogFar: plan.fogFar, halfWidth: 6 });
  const corridor = new Corridor({
    projects: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, title: `P${i}` })), ring, width: 12, height: 7, looping: true,
    colors: { floor: '#dce3e6', wall: '#e7ecee' }, textureFactory: () => new THREE.Texture(),
    screenRange: plan.screenRange, fadeStart: plan.fadeStart,
  });
  return { plan, ring, corridor };
};
const visibleProjects = (corridor, side = 1) => corridor.pool.filter((s) => s.screen.visible && s.alpha > 0).map((s) => s.screens[side === -1 ? 0 : 1].userData.projectIndex);

describe('planVisibility', () => {
  it('never lowers the YAML spacing and keeps a finite gallery exactly as before', () => {
    for (const n of [1, 2, 3, 5, 9, 30]) expect(planVisibility({ projectCount: n, spacing: 12, looping: true }).spacing).toBeGreaterThanOrEqual(12);
    expect(planVisibility({ projectCount: 3, spacing: 40, looping: true }).spacing).toBe(40);
    expect(planVisibility({ projectCount: 3, spacing: 12, looping: false })).toMatchObject({ spacing: 12, fogFar: 100, screenRange: Infinity });
  });

  it('visible stretch is always shorter than one project repeat period, for any N and spacing', () => {
    for (const n of [1, 2, 3, 4, 5, 6, 8, 12, 40]) for (const sp of [8, 12, 17.5, 30]) {
      const p = planVisibility({ projectCount: n, spacing: sp, looping: true });
      expect(p.screenRange + VIS.BEHIND).toBeLessThan(n * p.spacing);
      expect(p.fogFar).toBeGreaterThanOrEqual(p.screenRange); // fog never cuts screens short
      expect(p.fogFar).toBeLessThanOrEqual(100);
      expect(p.fadeStart).toBeLessThan(p.screenRange);
    }
  });

  it('keeps the original look when there are plenty of projects', () => {
    const p = planVisibility({ projectCount: 20, spacing: 12, looping: true });
    expect(p).toMatchObject({ spacing: 12, fogFar: 100, fogNear: 25 });
  });

  it('screens fade out smoothly behind the camera too (continuous, so facing a wall can never reveal a pop)', () => {
    const p = planVisibility({ projectCount: 3, spacing: 12, looping: true });
    expect(screenAlpha(-VIS.BEHIND_FADE_START, p)).toBe(1);
    expect(screenAlpha(-VIS.BEHIND, p)).toBe(0);
    let prev = 1;
    for (let r = -VIS.BEHIND_FADE_START; r >= -VIS.BEHIND; r -= 0.05) { const a = screenAlpha(r, p); expect(a).toBeLessThanOrEqual(prev + 1e-12); prev = a; }
  });

  it('screenAlpha is 1 near, fades smoothly to 0 at the range, 0 behind', () => {
    const p = planVisibility({ projectCount: 3, spacing: 12, looping: true });
    expect(screenAlpha(10, p)).toBe(1);
    expect(screenAlpha(p.screenRange, p)).toBe(0);
    expect(screenAlpha(-VIS.BEHIND - 0.1, p)).toBe(0);
    let prev = 1;
    for (let r = p.fadeStart; r <= p.screenRange; r += 0.1) { const a = screenAlpha(r, p); expect(a).toBeLessThanOrEqual(prev + 1e-12); prev = a; }
  });
});

describe('no project is ever visible twice ON THE SAME WALL, and left != right at every position (infinite movement, both directions)', () => {
  for (const n of [1, 2, 3, 4, 5, 7, 10]) {
    for (const sp of [12, 8]) {
      it(`N=${n}, YAML spacing ${sp}`, () => {
        const { corridor, plan } = build(n, sp);
        let maxVisible = 0;
        let empty = 0;
        let samples = 0;
        for (const dir of [1, -1]) for (let i = 0; i < 2500; i++) {
          corridor.update(-START_LEAD + dir * i * 0.37);
          for (const side of [-1, 1]) { const w = visibleProjects(corridor, side); expect(new Set(w).size, `duplicate on wall ${side} at step ${i * dir}: ${w}`).toBe(w.length); }
          if (n > 1) for (const s of corridor.pool) if (s.screen.visible) expect(s.screens[0].userData.projectIndex, `slot ${s.slot}`).not.toBe(s.screens[1].userData.projectIndex);
          const v = visibleProjects(corridor);
          maxVisible = Math.max(maxVisible, v.length);
          samples++;
          if (!v.length) empty++;
        }
        expect(maxVisible).toBeLessThanOrEqual(n);
        if (n >= 2) expect(empty).toBe(0); // the corridor never goes empty of screens
        expect(plan.spacing).toBeGreaterThanOrEqual(sp);
        expect(samples).toBe(5000);
      });
    }
  }

  it('opacity changes continuously with travel (a screen can never pop in or out)', () => {
    const { corridor } = build(3);
    const step = 0.05;
    let prev = new Map();
    for (let T = -START_LEAD; T < 400; T += step) {
      corridor.update(T);
      const now = new Map(corridor.pool.map((s) => [s.slot, s.alpha]));
      for (const [slot, a] of now) {
        if (!prev.has(slot)) continue;
        const rel = Math.abs(a - prev.get(slot));
        // ahead fade >= ~20 units long and behind fade 5 units long: a 0.05 step changes opacity by <= 0.011.
        expect(rel).toBeLessThan(0.02);
      }
      prev = now;
    }
  });

  it('a hidden/faded screen cannot be clicked', () => {
    const { corridor, plan } = build(3);
    corridor.update(-START_LEAD);
    const far = corridor.pool.find((s) => s.hasScreen && s.alpha === 0 && s.slot * plan.spacing + START_LEAD > plan.screenRange);
    expect(far).toBeDefined();
    expect(far.screen.visible).toBe(false);
  });
});
