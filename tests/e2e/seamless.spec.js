import { expect, test } from '@playwright/test';
import { boot, diff, frames, setTravel, shot, travel } from './helpers.js';

test.use({ viewport: { width: 640, height: 360 } }); // smaller = faster frame comparisons

test('welcome: no console errors, WebGL renders, corridor drifts behind the overlay', async ({ page }) => {
  const errors = await boot(page, { start: false });
  const t0 = await travel(page);
  // Wait for the drift to happen rather than assuming a frame rate (software WebGL can stall on shader compile).
  await page.waitForFunction((t) => window.__myWorld.rig.travel > t + 0.2, t0, { timeout: 15000 });
  expect(await page.evaluate(() => window.__myWorld.renderer.info.render.calls)).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

test('PERIODICITY: the frame one full project cycle (±n laps) away is pixel-identical, forward and backward', async ({ page }) => {
  await boot(page);
  const cycleSlots = await page.evaluate(() => window.__myWorld.corridor.projects.length); // each project once per wall per N positions
  const period = cycleSlots * (await page.evaluate(() => window.__myWorld.ring.spacing));
  for (const T0 of [-10.5, 7.3, 31.9]) {
    await setTravel(page, T0);
    const base = await shot(page);
    for (const k of [1, -1, 40, -40]) {
      await setTravel(page, T0 + k * period);
      const d = diff(base, await shot(page));
      expect(d.frac, `T0=${T0} +${k} periods`).toBeLessThan(0.0005);
    }
    // non-vacuous: a quarter-step away must look different
    await setTravel(page, T0 + 3);
    expect(diff(base, await shot(page)).frac).toBeGreaterThan(0.01);
  }
});

const ORACLES = [
  { name: 'neutral view', steps: 20, step: 3.4, pose: () => ({ yaw: 0, shiftX: 0, shiftY: 0, zoom: 1 }) },
  // The riskiest view for the BACK of the recycling window: facing a wall, widest zoom/shift, alternating walls.
  { name: 'facing a wall, yaw +-90deg, zoom 1.15, shifted', steps: 12, step: 5.3, pose: (i) => ({ yaw: (i % 2 ? 1 : -1) * (Math.PI / 2), shiftX: -0.5, shiftY: 0, zoom: 1.15 }) },
];
for (const cfg of ORACLES) test(`ORACLE (${cfg.name}): recycled corridor is pixel-identical to an ideal oversized corridor, both directions`, async ({ page }) => {
  test.setTimeout(280_000);
  await boot(page);
  // Build an "ideal" corridor: same projects/size, but with a window so large that its own recycling is never visible.
  await page.evaluate(() => {
    const w = window.__myWorld;
    const spacing = w.ring.spacing;
    // 300 ahead / 60 behind: far beyond the far plane (105) and anything the camera can see behind it.
    const ring = { spacing, ahead: 300, behind: 60, count: Math.ceil(360 / spacing) };
    const big = new w.Corridor({
      projects: w.corridor.projects, ring, width: w.corridor.width, height: w.corridor.height, looping: true,
      colors: { floor: '#dce3e6', wall: '#e7ecee' },
      anisotropy: w.corridor.textures[0].anisotropy, // same texture filtering, or glyph edges differ
      screenRange: w.corridor.fade.screenRange, fadeStart: w.corridor.fade.fadeStart,
    });
    // Use the SAME shell geometry/placement as production. Different-sized shell planes alone change a few
    // dozen pixels through rasterisation numerics (verified), which would mask what we actually test here:
    // that the production *pool window* shows everything an oversized window would.
    const prodShell = w.corridor.group.children.filter((m) => m.isMesh);
    big.group.children.filter((m) => m.isMesh).forEach((m, i) => { m.geometry = prodShell[i].geometry; m.position.copy(prodShell[i].position); });
    big.group.visible = false;
    w.scene.add(big.group);
    window.__ideal = big;
  });
  const show = (which, T) => page.evaluate(([which, T]) => {
    const w = window.__myWorld;
    w.corridor.group.visible = which === 'recycled';
    window.__ideal.group.visible = which === 'ideal';
    if (which === 'ideal') window.__ideal.update(T);
  }, [which, T]);

  let compared = 0;
  let worst = 0;
  const slotsSeen = new Set();
  for (const dir of [1, -1]) {
    for (let i = 0; i <= cfg.steps; i++) {
      const T = -10.5 + dir * i * cfg.step;
      await page.evaluate((pose) => window.__myWorld.rig.goTo({ pose, duration: 0 }), cfg.pose(i));
      await setTravel(page, T);                 // main loop updates the recycled corridor
      await show('recycled', T); await frames(page, 2);
      const a = await shot(page);
      await show('ideal', T); await frames(page, 2);
      const b = await shot(page);
      slotsSeen.add(await page.evaluate(() => window.__myWorld.corridor.pool.map((s) => s.slot).join()));
      worst = Math.max(worst, diff(a, b).frac);
      compared++;
    }
  }
  expect(compared).toBe(2 * (cfg.steps + 1));
  // Guard against a vacuous pass: the sweep must really have crossed many slot boundaries (each one rebinds a segment).
  const spacing = await page.evaluate(() => window.__myWorld.ring.spacing);
  const crossings = Math.floor((2 * cfg.steps * cfg.step) / spacing);
  expect(slotsSeen.size, `pool re-bound along the way (~${crossings} boundary crossings)`).toBeGreaterThanOrEqual(crossings);
  expect(crossings).toBeGreaterThanOrEqual(5);
  expect(worst, 'worst pixel-difference fraction between recycled and ideal').toBe(0);
});

test('LONG RUN: auto-drift crosses many laps with no console errors and no empty corridor', async ({ page }) => {
  const errors = await boot(page, { autoOff: false });
  await page.evaluate(() => { window.__myWorld.controller.setAuto(true); });
  for (const T of [200, 5000, -3000, 1e6, -1e6]) {
    await setTravel(page, T);
    const info = await page.evaluate(() => {
      const c = window.__myWorld.corridor;
      return { screens: c.pool.filter((s) => s.screen.visible).length, slots: new Set(c.pool.map((s) => s.slot)).size, n: c.pool.length };
    });
    expect(info.slots).toBe(info.n);
    expect(info.screens).toBeGreaterThan(0); // some screens always in range, never an empty corridor
  }
  expect(errors).toEqual([]);
});
