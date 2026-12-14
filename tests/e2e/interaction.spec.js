import { expect, test } from '@playwright/test';
import { boot, frames, phase, screenPx, settle, setTravel, travel } from './helpers.js';

const panelState = (page) => page.evaluate(() => {
  const p = document.getElementById('project-panel');
  const r = p.getBoundingClientRect();
  return { visible: p.classList.contains('panel-visible'), aria: p.getAttribute('aria-hidden'), rect: { x: r.x, y: r.y, w: r.width, h: r.height }, title: document.getElementById('project-title').textContent, category: document.getElementById('project-category').textContent, chips: [...document.querySelectorAll('.technology-chip')].map((c) => c.textContent), status: document.getElementById('project-status').textContent, statusHidden: document.getElementById('project-status').hidden };
});
const click = async (page, slot) => { const p = await screenPx(page, slot); await page.mouse.click(p.x, p.y); return p; };
const openDetail = async (page, slot = 0) => {
  await click(page, slot); await settle(page);
  expect(await phase(page)).toBe('focus');
  await click(page, slot); await settle(page);
  await page.waitForFunction(() => document.getElementById('project-panel').classList.contains('panel-visible'));
};
const visibleProjects = (page, side = 1) => page.evaluate((side) => window.__myWorld.corridor.pool.filter((s) => s.screen.visible && s.alpha > 0).map((s) => s.screens[side === -1 ? 0 : 1].userData.projectIndex), side);

test.describe('desktop', () => {
  test('first click focuses, second click opens details: screen left, glass panel right, correct content', async ({ page }) => {
    const errors = await boot(page);
    await setTravel(page, -10.5);
    await click(page, 0); await settle(page);
    expect(await phase(page)).toBe('focus');
    expect((await panelState(page)).visible).toBe(false);
    await page.screenshot({ path: 'test-results/desktop-1-focus.png' });

    await click(page, 0); await settle(page);
    await page.waitForFunction(() => document.getElementById('project-panel').classList.contains('panel-visible'));
    await page.waitForTimeout(700); // CSS transition
    const px = await screenPx(page, 0);
    const panel = await panelState(page);
    expect(await phase(page)).toBe('detail');
    expect(px.ndcX, 'selected screen is left of centre').toBeLessThan(-0.2);
    expect(px.x, 'screen centre is left of the panel').toBeLessThan(panel.rect.x);
    expect(panel.rect.x + panel.rect.w).toBeLessThanOrEqual(1280);
    expect(panel.title).toBe('Hand Tracking Hologram');
    expect(panel.category).toBe('Computer Vision');
    expect(panel.chips.length).toBeGreaterThan(0);
    expect(panel.statusHidden ? '' : panel.status).toContain('STATUS');
    expect(panel.aria).toBe('false');
    await page.screenshot({ path: 'test-results/desktop-2-detail.png' });
    expect(errors).toEqual([]);
  });

  for (const how of ['same screen again', 'tap outside the panel', 'Escape']) {
    test(`closes with: ${how}`, async ({ page }) => {
      await boot(page);
      await setTravel(page, -10.5);
      await openDetail(page, 0);
      if (how === 'same screen again') await click(page, 0);
      else if (how === 'tap outside the panel') await page.mouse.click(120, 650);
      else await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.getElementById('project-panel').classList.contains('panel-visible'));
      expect(await phase(page)).toBe('browse');
      expect((await panelState(page)).aria).toBe('true');
      await settle(page);
      await page.waitForTimeout(300);
      expect(await phase(page), 'stays closed (no ghost panel / re-open)').toBe('browse');
      expect((await panelState(page)).visible).toBe(false);
    });
  }

  test('REGRESSION: opening details never closes itself (the original open-then-close race)', async ({ page }) => {
    await boot(page);
    await setTravel(page, -10.5);
    await openDetail(page, 0);
    await page.waitForTimeout(1500);
    expect(await phase(page)).toBe('detail');
    expect((await panelState(page)).visible).toBe(true);
  });

  test('wheel down = forward, wheel up = backward, ArrowDown forward / ArrowUp backward; scroll ignored while details are open', async ({ page }) => {
    await boot(page);
    await page.mouse.move(640, 360);
    const t0 = await travel(page);
    await page.mouse.wheel(0, 300); await page.waitForTimeout(900);
    const t1 = await travel(page);
    expect(t1).toBeGreaterThan(t0 + 1);
    await page.mouse.wheel(0, -300); await page.waitForTimeout(900);
    expect(await travel(page)).toBeLessThan(t1 - 1);
    const t2 = await travel(page);
    await page.keyboard.press('ArrowDown'); await page.waitForTimeout(700);
    expect(await travel(page)).toBeGreaterThan(t2);
    const t3 = await travel(page);
    await page.keyboard.press('ArrowUp'); await page.waitForTimeout(700);
    expect(await travel(page)).toBeLessThan(t3);

    await setTravel(page, -10.5); await openDetail(page, 0);
    const held = await travel(page);
    await page.mouse.wheel(0, 500); await page.waitForTimeout(800);
    expect(await travel(page)).toBeCloseTo(held, 3);
    expect(await phase(page)).toBe('detail');
  });

  test('Auto: ON after Start; paused during details; restored on close; stays OFF if it was OFF', async ({ page }) => {
    await boot(page, { autoOff: false });
    expect(await page.evaluate(() => window.__myWorld.controller.auto)).toBe(true);
    await expect(page.locator('#auto-toggle')).toHaveText('Auto: On');
    const a0 = await travel(page);
    // wait for the drift instead of assuming a frame rate (software WebGL can run at ~2 fps, and dt is clamped)
    await page.waitForFunction((a) => window.__myWorld.rig.travel > a + 0.1, a0, { timeout: 15000 }); // drifting

    await openDetail(page, await page.evaluate(() => {
      // pick the nearest visible screen ahead
      const c = window.__myWorld.corridor; return c.pool.filter((s) => s.screen.visible && s.slot * c.ring.spacing - window.__myWorld.rig.travel > 5).sort((a, b) => a.slot - b.slot)[0].slot;
    }));
    await expect(page.locator('#mode-label')).toHaveText('PAUSED');
    const held = await travel(page); await page.waitForTimeout(1200);
    expect(await travel(page), 'no drift while details are open').toBeCloseTo(held, 4);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__myWorld.controller.phase === 'browse');
    expect(await page.evaluate(() => window.__myWorld.controller.auto)).toBe(true);
    await expect(page.locator('#mode-label')).toHaveText('AUTO');
    const b0 = await travel(page);
    await page.waitForFunction((a) => window.__myWorld.rig.travel > a + 0.1, b0, { timeout: 15000 }); // drift resumed

    // Auto OFF before -> OFF after
    await page.click('#auto-toggle');
    await expect(page.locator('#auto-toggle')).toHaveText('Auto: Off');
    const slot = await page.evaluate(() => { const c = window.__myWorld.corridor; return c.pool.filter((s) => s.screen.visible && s.slot * c.ring.spacing - window.__myWorld.rig.travel > 5).sort((a, b) => a.slot - b.slot)[0].slot; });
    await openDetail(page, slot); await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__myWorld.controller.phase === 'browse');
    expect(await page.evaluate(() => window.__myWorld.controller.auto)).toBe(false);
  });

  test('welcome: logo top-left fades with the overlay, subtle toggle appears after Start', async ({ page }) => {
    await boot(page, { start: false });
    const vis = (sel) => page.evaluate((s) => { const st = getComputedStyle(document.querySelector(s)); return { o: st.opacity, v: st.visibility }; }, sel);
    expect((await vis('#brand-mark')).v).toBe('visible');
    expect((await vis('#auto-toggle')).v).toBe('hidden');
    const r = await page.evaluate(() => { const b = document.getElementById('brand-mark').getBoundingClientRect(); return { x: b.x, y: b.y }; });
    expect(r.x).toBeLessThan(60); expect(r.y).toBeLessThan(60);
    await page.click('#start-button');
    await page.waitForFunction(() => getComputedStyle(document.getElementById('brand-mark')).visibility === 'hidden');
    expect((await vis('#auto-toggle')).v).toBe('visible');
  });

  test('dynamic YAML: 7 projects load, work, and never show a duplicate at once', async ({ page }) => {
    const yaml = ['website: {name: T}', 'gallery: {auto_movement: true}', 'projects:', ...Array.from({ length: 7 }, (_, i) => `  - {id: p${i}, title: Project ${i}, category: Cat, description: d, technologies: [A, B]}`)].join('\n');
    await page.route('**/config/projects.yml', (r) => r.fulfill({ contentType: 'text/yaml', body: yaml }));
    const errors = await boot(page);
    expect(await page.evaluate(() => window.__myWorld.corridor.projects.length)).toBe(7);
    for (const T of [-10.5, 0, 33.3, 500, -400, 1e5]) {
      await setTravel(page, T);
      for (const side of [-1, 1]) {
        const v = await visibleProjects(page, side);
        expect(new Set(v).size, `no duplicate on wall ${side}`).toBe(v.length);
        expect(v.length, `wall ${side} has posters`).toBeGreaterThan(0);
      }
    }
    await setTravel(page, -10.5); await openDetail(page, 0);
    expect((await panelState(page)).title).toBe('Project 0');
    expect((await panelState(page)).statusHidden).toBe(true); // optional status omitted
    expect(errors).toEqual([]);
  });

  test('1 project: still infinite, one screen at a time, no errors', async ({ page }) => {
    const yaml = 'projects:\n  - {id: only, title: Only One, category: C}';
    await page.route('**/config/projects.yml', (r) => r.fulfill({ contentType: 'text/yaml', body: yaml }));
    const errors = await boot(page);
    for (const T of [-10.5, 7, 31, 1234.5, -987.6]) { await setTravel(page, T); for (const side of [-1, 1]) expect((await visibleProjects(page, side)).length).toBeLessThanOrEqual(1); }
    expect(errors).toEqual([]);
  });

  test('the real 3-project scene never shows the same project twice (sampled across 200 positions)', async ({ page }) => {
    await boot(page);
    const sampled = await page.evaluate(() => {
      const w = window.__myWorld; const bad = []; let n = 0;
      for (let i = 0; i < 400; i++) {
        const T = -10.5 + (i % 2 ? 1 : -1) * i * 1.37; w.rig.jumpTo(T); w.corridor.update(T);
        const vis = w.corridor.pool.filter((s) => s.screen.visible && s.alpha > 0);
        for (const k of [0, 1]) { const v = vis.map((s) => s.screens[k].userData.projectIndex); if (new Set(v).size !== v.length) bad.push([T, k, v]); } // per wall
        for (const s of vis) if (s.screens[0].userData.projectIndex === s.screens[1].userData.projectIndex) bad.push([T, 'left==right', s.slot]); // paired posters differ
        n++;
      }
      return { bad, n, spacing: w.ring.spacing, fogFar: w.plan.fogFar };
    });
    expect(sampled.bad).toEqual([]);
    expect(sampled.spacing).toBeGreaterThan(12); // spacing was raised for only 3 projects
    expect(sampled.fogFar).toBeLessThan(100);
  });
});

test.describe('touch phone portrait (390x844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

  const TRAVEL = -30;
  const swipe = async (page, x, y0, y1, steps = 12) => {
    const cdp = await page.context().newCDPSession(page);
    const pt = (yy) => [{ x, y: yy, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(y0) });
    for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y0 + ((y1 - y0) * i) / steps) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  test('swipe up moves forward and NEVER selects a screen (even when it starts/ends over one); swipe down moves back; tap selects', async ({ page }) => {
    const errors = await boot(page);
    await expect(page.locator('#navigation-hint')).toContainText('Swipe');
    await setTravel(page, TRAVEL); // (at the start position a portrait phone sees slot 0 off-canvas)
    // swipe starting right on a screen and ending right on it
    const slot = 0; const p = await screenPx(page, slot);
    expect(p.x, 'screen is on the canvas').toBeGreaterThan(0); expect(p.x).toBeLessThan(390);
    const t0 = await travel(page);
    await swipe(page, p.x, p.y + 100, p.y - 100);
    await page.waitForTimeout(900);
    expect(await phase(page), 'swipe must not select').toBe('browse');
    expect(await travel(page)).toBeGreaterThan(t0 + 2); // swipe up = forward
    const t1 = await travel(page);
    await swipe(page, 200, 300, 600);
    await page.waitForTimeout(900);
    expect(await phase(page)).toBe('browse');
    expect(await travel(page)).toBeLessThan(t1 - 2); // swipe down = backward

    await setTravel(page, TRAVEL);
    const q = await screenPx(page, 0);
    expect(q.x).toBeGreaterThan(0);
    await page.touchscreen.tap(q.x, q.y); await settle(page);
    expect(await phase(page), 'a tap selects').toBe('focus');
    expect(errors).toEqual([]);
  });

  test('stacked layout: screen in the upper half, panel below it', async ({ page }) => {
    await boot(page);
    await setTravel(page, TRAVEL);
    let q = await screenPx(page, 0); await page.touchscreen.tap(q.x, q.y); await settle(page);
    q = await screenPx(page, 0); await page.touchscreen.tap(q.x, q.y); await settle(page);
    await page.waitForFunction(() => document.getElementById('project-panel').classList.contains('panel-visible'));
    await page.waitForTimeout(700);
    const px = await screenPx(page, 0); const panel = await panelState(page);
    expect(px.ndcY, 'screen centre in upper half').toBeGreaterThan(0.2);
    expect(px.y).toBeLessThan(panel.rect.y);
    expect(panel.rect.x).toBeGreaterThanOrEqual(0); expect(panel.rect.x + panel.rect.w).toBeLessThanOrEqual(390);
    expect(panel.rect.y + panel.rect.h).toBeLessThanOrEqual(844);
    await page.screenshot({ path: 'test-results/phone-detail.png' });
    await page.touchscreen.tap(15, 400);
    await page.waitForFunction(() => window.__myWorld.controller.phase === 'browse');
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('no drift behind the welcome, Auto defaults OFF after Start, explicit toggle still works', async ({ page }) => {
    await boot(page, { start: false });
    const t0 = await travel(page); await page.waitForTimeout(1200);
    expect(await travel(page)).toBeCloseTo(t0, 6);
    await page.click('#start-button');
    await page.waitForFunction(() => window.__myWorld.controller.phase === 'browse');
    expect(await page.evaluate(() => window.__myWorld.controller.auto)).toBe(false);
    await expect(page.locator('#auto-toggle')).toHaveText('Auto: Off');
    await page.click('#auto-toggle'); // user explicitly asks for it
    const a = await travel(page);
    await page.waitForFunction((a) => window.__myWorld.rig.travel > a + 0.05, a, { timeout: 15000 });
  });
});
