import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import { boot, frames, phase, screenPx, settle, setTravel, travel } from './helpers.js';

const alphaOf = (rgba) => { const m = rgba.match(/rgba?\(([^)]+)\)/)[1].split(',').map(Number); return m.length === 4 ? m[3] : 1; };
const blurPx = (v) => parseFloat(/blur\(([\d.]+)px\)/.exec(v)?.[1] ?? 'NaN');
const style = (page, sel, props) => page.evaluate(([sel, props]) => { const st = getComputedStyle(document.querySelector(sel)); return Object.fromEntries(props.map((p) => [p, st.getPropertyValue(p)])); }, [sel, props]);
const label = (page) => page.locator('#mode-label');
const mode = (page) => page.evaluate(() => window.__myWorld.controller.mode);
const now = (page) => page.evaluate(() => performance.now());
const nearestSlot = (page) => page.evaluate(() => { const c = window.__myWorld.corridor; const r = window.__myWorld.rig; return c.pool.filter((s) => s.screen.visible && s.alpha > 0.9 && s.slot * c.ring.spacing - r.travel > 6).sort((a, b) => a.slot - b.slot)[0].slot; });
const yamlWith = (gallery, n = 3) => ['gallery:', ...Object.entries(gallery).map(([k, v]) => `  ${k}: ${v}`), 'projects:', ...Array.from({ length: n }, (_, i) => `  - {id: p${i}, title: Project ${i}, category: Cat, description: d, technologies: [A, B]}`)].join('\n');
const withYaml = (page, body) => page.route('**/config/projects.yml', (r) => r.fulfill({ contentType: 'text/yaml', body }));

/** Corners + centre of a slot's poster in NDC, plus camera state. */
const poster = (page, slot) => page.evaluate((slot) => {
  const { THREE, camera, corridor, rig } = window.__myWorld;
  const seg = corridor.segmentForSlot(slot);
  camera.updateMatrixWorld(true);
  const g = seg.screen.geometry.parameters;
  const pt = (sx, sy) => seg.screen.localToWorld(new THREE.Vector3((sx * g.width) / 2, (sy * g.height) / 2, 0)).project(camera);
  const c = pt(0, 0); const tl = pt(-1, 1); const tr = pt(1, 1); const bl = pt(-1, -1); const br = pt(1, -1);
  return { centre: { x: c.x, y: c.y }, xs: [tl.x, tr.x, bl.x, br.x], ys: [tl.y, tr.y, bl.y, br.y],
    leftEdge: Math.abs(tl.y - bl.y), rightEdge: Math.abs(tr.y - br.y), topEdge: Math.abs(tl.x - tr.x),
    yaw: camera.rotation.y, zoom: camera.zoom, side: seg.screen.userData.side, travel: rig.travel, spacing: corridor.ring.spacing, vw: innerWidth };
}, slot);

const lum = (png, x0, y0, x1, y1) => { const px = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (png.width * y + x) * 4; px.push(0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2]); } return px; };
const sharpness = (png) => { const w = 150; const h = 480; const px = lum(png, 0, 120, w, 120 + h); let s = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w - 1; x++) s += Math.abs(px[y * w + x + 1] - px[y * w + x]); for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) s += Math.abs(px[(y + 1) * w + x] - px[y * w + x]); return s / (w * h); };

test.describe('1. welcome overlay', () => {
  test('outer layer is more transparent and less blurry; card and transition are unchanged', async ({ page }) => {
    await boot(page, { start: false });
    const veil = await style(page, '#welcome-veil', ['background-color', 'backdrop-filter', 'transition-property', 'transition-duration', 'pointer-events']);
    expect(alphaOf(veil['background-color']), 'veil opacity (was 0.22)').toBeLessThanOrEqual(0.12);
    expect(blurPx(veil['backdrop-filter']), 'veil blur (was 9px)').toBeLessThanOrEqual(5);
    expect(blurPx(veil['backdrop-filter']), 'still some blur').toBeGreaterThanOrEqual(2);
    expect(veil['pointer-events']).toBe('none');
    // existing transition preserved
    expect(veil['transition-property']).toContain('opacity');
    expect(veil['transition-duration']).toContain('0.65s');
    // central card unchanged: translucent white, 22px blur, 26px radius, readable dark text
    const card = await style(page, '#welcome', ['background-color', 'backdrop-filter', 'border-radius', 'transition-duration']);
    expect(card['background-color']).toBe('rgba(248, 251, 252, 0.66)');
    expect(blurPx(card['backdrop-filter'])).toBe(22);
    expect(card['border-radius']).toBe('26px');
    expect(card['transition-duration']).toContain('0.65s');
    expect((await style(page, '#welcome h1', ['color'])).color).toBe('rgb(32, 50, 58)');
  });

  test('the moving corridor is clearly more visible behind the overlay than with the old veil values', async ({ page }) => {
    await boot(page, { start: false });
    await page.evaluate(() => { window.__myWorld.controller.autoSpeed = 0; window.__myWorld.rig.jumpTo(-10.5); });
    await frames(page, 3); await page.waitForTimeout(400);
    const grab = async () => PNG.sync.read(await page.screenshot());
    const withNew = sharpness(await grab());
    await page.addStyleTag({ content: '.welcome-veil{background:rgba(233,238,240,.22)!important;backdrop-filter:blur(9px)!important}' });
    await page.waitForTimeout(300);
    const withOld = sharpness(await grab());
    await page.addStyleTag({ content: '.welcome-veil{display:none!important}' });
    await page.waitForTimeout(300);
    const none = sharpness(await grab());
    test.info().annotations.push({ type: 'corridor detail kept behind the veil', description: `none=${none.toFixed(2)} old=${(withOld / none * 100).toFixed(0)}% new=${(withNew / none * 100).toFixed(0)}%` });
    expect(withNew).toBeGreaterThan(withOld * 1.25); // clearly more detail than before
    expect(withNew / none).toBeGreaterThan(0.55); // and most of the unveiled detail is kept
  });

  test('Start still fades the veil, card and logo out (transition behaviour preserved)', async ({ page }) => {
    await boot(page, { start: false });
    await page.click('#start-button');
    await page.waitForFunction(() => ['welcome-veil', 'welcome'].every((id) => getComputedStyle(document.getElementById(id)).visibility === 'hidden'));
    for (const id of ['welcome-veil', 'welcome']) expect((await style(page, `#${id}`, ['opacity'])).opacity).toBe('0');
    expect(await page.evaluate(() => document.getElementById('app').dataset.phase)).toBe('explore');
  });
});

test.describe('2. corridor design', () => {
  test('white/silver with cyan accents, no purple or dark areas; draw calls stay low', async ({ page }) => {
    await boot(page);
    await setTravel(page, -10.5); await page.waitForTimeout(500);
    const png = PNG.sync.read(await page.screenshot({ clip: { x: 0, y: 70, width: 1280, height: 560 } }));
    let cyan = 0; let purple = 0; let dark = 0; const n = png.width * png.height;
    for (let i = 0; i < png.data.length; i += 4) {
      const [r, g, b] = [png.data[i], png.data[i + 1], png.data[i + 2]];
      if (g > r + 14 && b > r + 14 && Math.abs(g - b) < 28) cyan++;
      if (r > g + 14 && b > g + 14) purple++;
      if (0.2126 * r + 0.7152 * g + 0.0722 * b < 70) dark++;
    }
    test.info().annotations.push({ type: 'pixels', description: `cyan=${cyan} purple=${purple} dark=${(dark / n * 100).toFixed(2)}%` });
    expect(cyan, 'cyan accents visible').toBeGreaterThan(400);
    expect(purple, 'no purple').toBeLessThan(n * 0.0005);
    expect(dark / n, 'no dark areas').toBeLessThan(0.01);
    const calls = await page.evaluate(() => window.__myWorld.renderer.info.render.calls);
    expect(calls).toBeLessThanOrEqual(70);
    await page.screenshot({ path: 'test-results/corridor-design.png' });
  });
});

test.describe('3. + 4. poster composition (front-on), Auto active', () => {
  test('first click: camera moves in, faces the poster front-on, poster centred, no big zoom', async ({ page }) => {
    await boot(page, { autoOff: false });
    expect(await mode(page)).toBe('auto');
    const slot = await nearestSlot(page);
    const p = await screenPx(page, slot);
    await page.mouse.click(p.x, p.y);
    await settle(page);
    expect(await phase(page)).toBe('focus');
    const f = await poster(page, slot);
    expect(Math.abs(f.yaw), 'facing the wall').toBeCloseTo(Math.PI / 2, 6);
    expect(Math.sign(f.yaw)).toBe(-f.side);
    expect(f.zoom, 'no zoom on first select').toBe(1);
    expect(Math.abs(f.centre.x), 'centred horizontally').toBeLessThan(0.01);
    expect(Math.abs(f.centre.y), 'near the vertical middle').toBeLessThan(0.15);
    expect(f.leftEdge / f.rightEdge, 'no keystone: poster is seen square-on').toBeCloseTo(1, 4);
    expect(f.travel).toBeCloseTo(slot * f.spacing, 4); // camera level with the poster
    expect(Math.max(...f.xs)).toBeLessThan(1); expect(Math.min(...f.xs)).toBeGreaterThan(-1);
    expect(Math.max(...f.ys)).toBeLessThan(1); expect(Math.min(...f.ys)).toBeGreaterThan(-1);
    await expect(label(page)).toHaveText('PAUSED');
    await page.screenshot({ path: 'test-results/first-click.png' });
  });

  test('second click: poster LEFT and front-on, info panel RIGHT, both readable, nothing overlapping', async ({ page }) => {
    await boot(page, { autoOff: false });
    const slot = await nearestSlot(page);
    let p = await screenPx(page, slot); await page.mouse.click(p.x, p.y); await settle(page);
    const before = await poster(page, slot);
    p = await screenPx(page, slot); await page.mouse.click(p.x, p.y); await settle(page);
    await page.waitForFunction(() => document.getElementById('project-panel').classList.contains('panel-visible'));
    await page.waitForTimeout(700);
    const f = await poster(page, slot);
    const panel = await page.evaluate(() => { const r = document.getElementById('project-panel').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    expect(await phase(page)).toBe('detail');
    expect(Math.abs(f.yaw)).toBeCloseTo(Math.PI / 2, 6);
    expect(f.leftEdge / f.rightEdge).toBeCloseTo(1, 4);
    expect(f.centre.x, 'poster on the left').toBeCloseTo(-0.5, 2);
    expect(f.zoom / before.zoom, 'slight zoom').toBeGreaterThan(1.05); expect(f.zoom / before.zoom).toBeLessThan(1.4);
    const posterRightPx = ((Math.max(...f.xs) + 1) / 2) * f.vw; const posterLeftPx = ((Math.min(...f.xs) + 1) / 2) * f.vw;
    expect(posterLeftPx, 'poster fully on canvas').toBeGreaterThan(0);
    expect(posterRightPx + 20, 'clear gap before the panel').toBeLessThan(panel.x);
    expect(posterRightPx - posterLeftPx, 'poster is comfortably large (px)').toBeGreaterThan(380);
    expect(panel.x + panel.w, 'panel on canvas, on the right').toBeLessThanOrEqual(f.vw);
    expect(panel.x).toBeGreaterThan(f.vw / 2);
    expect(await page.locator('#project-title').innerText()).not.toBe('');
    await page.screenshot({ path: 'test-results/second-click.png' });
    // closing behaviour is unchanged
    await page.mouse.click(60, 650);
    await page.waitForFunction(() => window.__myWorld.controller.phase === 'browse');
    expect((await page.evaluate(() => document.getElementById('project-panel').classList.contains('panel-visible')))).toBe(false);
  });
});

test.describe('5. YAML scroll_direction', () => {
  for (const [value, forward] of [['true', 1], ['false', -1], [null, 1]]) {
    test(`scroll_direction: ${value ?? '(missing)'} -> wheel down = ${forward > 0 ? 'forward' : 'backward'}, wheel up = ${forward > 0 ? 'backward' : 'forward'}`, async ({ page }) => {
      await withYaml(page, yamlWith(value === null ? { auto_movement: 'true' } : { scroll_direction: value }));
      await boot(page);
      await page.mouse.move(640, 360);
      const t0 = await travel(page);
      await page.mouse.wheel(0, 300); await page.waitForTimeout(1000);
      const t1 = await travel(page);
      expect(Math.sign(t1 - t0), 'wheel down').toBe(forward); expect(Math.abs(t1 - t0)).toBeGreaterThan(1);
      await page.mouse.wheel(0, -300); await page.waitForTimeout(1000);
      expect(Math.sign((await travel(page)) - t1), 'wheel up').toBe(-forward);
      // keyboard is independent of the option: ArrowDown is always forward
      const t2 = await travel(page);
      await page.keyboard.press('ArrowDown'); await page.waitForTimeout(800);
      expect(await travel(page)).toBeGreaterThan(t2);
    });
  }

  test('an invalid value falls back to the default (true) without breaking the app', async ({ page }) => {
    await withYaml(page, yamlWith({ scroll_direction: '"sideways"' }));
    const errors = await boot(page);
    await page.mouse.move(640, 360);
    const t0 = await travel(page); await page.mouse.wheel(0, 300); await page.waitForTimeout(1000);
    expect(await travel(page)).toBeGreaterThan(t0 + 1);
    expect(errors).toEqual([]);
  });
});

test.describe('6. Auto <-> Manual (wall-clock, 2 s idle)', () => {
  test('Auto -> Manual on wheel; returns after 2 s of silence; every input restarts the timer', async ({ page }) => {
    await boot(page, { autoOff: false });
    expect(await mode(page)).toBe('auto');
    await expect(label(page)).toHaveText('AUTO');
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 200); const t1 = await now(page);
    await expect(label(page)).toHaveText('MANUAL');
    expect(await mode(page)).toBe('manual');
    // while manual the auto drift is off: the target does not creep
    const target = await page.evaluate(() => window.__myWorld.rig.targetTravel);
    await page.waitForTimeout(900);
    expect(await page.evaluate(() => window.__myWorld.rig.targetTravel)).toBeCloseTo(target, 6);
    // a second input ~1.2 s after the first restarts the timer
    await page.waitForTimeout(300); await page.mouse.wheel(0, 100); const t2 = await now(page);
    await page.waitForTimeout(1500);
    expect(await mode(page), '1.5 s after the 2nd input: still manual').toBe('manual');
    await page.waitForFunction(() => window.__myWorld.controller.mode === 'auto', null, { timeout: 15000 });
    const t3 = await now(page);
    expect(t3 - t2, 'back to auto >= ~2 s after the LAST input').toBeGreaterThanOrEqual(1900);
    expect(t3 - t1, 'later than 2 s after the first input (timer was reset)').toBeGreaterThanOrEqual(3000);
    await expect(label(page)).toHaveText('AUTO');
    const a = await travel(page);
    await page.waitForFunction((a) => window.__myWorld.rig.travel > a + 0.15, a, { timeout: 15000 }); // moving by itself again
  });

  test('does not resume while details are open; closing restores Auto', async ({ page }) => {
    await boot(page, { autoOff: false });
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 150); // manual burst in progress...
    await page.waitForTimeout(250);
    const slot = await nearestSlot(page); // ...and the user opens a project within the 2 s window
    let p = await screenPx(page, slot); await page.mouse.click(p.x, p.y); await settle(page);
    p = await screenPx(page, slot); await page.mouse.click(p.x, p.y); await settle(page);
    await page.waitForFunction(() => document.getElementById('project-panel').classList.contains('panel-visible'));
    const held = await travel(page);
    await page.waitForTimeout(3500); // well past 2 s
    expect(await travel(page), 'camera not moved by any timer').toBeCloseTo(held, 5);
    expect(await mode(page)).toBe('paused');
    await expect(label(page)).toHaveText('PAUSED');
    expect(await phase(page)).toBe('detail');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__myWorld.controller.phase === 'browse');
    expect(await mode(page)).toBe('auto'); // previous state restored
    const a = await travel(page);
    await page.waitForFunction((a) => window.__myWorld.rig.travel > a + 0.15, a, { timeout: 15000 });
  });

  test('does not interrupt a poster that is being focused', async ({ page }) => {
    await boot(page, { autoOff: false });
    await page.mouse.move(640, 360); await page.mouse.wheel(0, 100);
    const slot = await nearestSlot(page);
    const p = await screenPx(page, slot); await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(2300); // the 2 s manual timer would have fired in the middle of / right after the move
    await settle(page);
    expect(await phase(page)).toBe('focus');
    const f = await poster(page, slot);
    expect(Math.abs(f.centre.x)).toBeLessThan(0.01); // still dead-centre: nothing dragged it away
    expect(await mode(page)).toBe('paused');
  });

  test('toggle off => manual input never returns to Auto by itself', async ({ page }) => {
    await boot(page, { autoOff: false });
    await page.click('#auto-toggle');
    await expect(page.locator('#auto-toggle')).toHaveText('Auto: Off');
    await page.mouse.move(640, 360); await page.mouse.wheel(0, 200);
    await page.waitForTimeout(3000);
    expect(await mode(page)).toBe('manual'); await expect(label(page)).toHaveText('MANUAL');
  });
});

test.describe('6b. touch swipe uses the same Manual -> Auto cycle', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  test('swipe -> Manual, back to Auto only after 2 s without input', async ({ page }) => {
    await boot(page, { autoOff: false });
    expect(await mode(page)).toBe('auto');
    // Record, inside the page, when the controller switches back to auto. (Timing measured from the test runner would
    // include CDP/frame latency of the slow software renderer; the controller's own clock is the reliable reference.)
    await page.evaluate(() => { const c = window.__myWorld.controller; const orig = c.onChange; c.onChange = (s) => { if (s.mode === 'auto') window.__autoAt = performance.now(); orig?.(s); }; });
    const cdp = await page.context().newCDPSession(page);
    const pt = (y) => [{ x: 200, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(600) });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(600 - i * 20) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await mode(page)).toBe('manual');
    await page.waitForFunction(() => window.__autoAt !== undefined, null, { timeout: 20000 });
    const gap = await page.evaluate(() => window.__autoAt - window.__myWorld.controller._lastInput);
    expect(gap, 'auto resumed >= 2000 ms after the last swipe movement').toBeGreaterThanOrEqual(2000);
    expect(gap, '...and not much later than that').toBeLessThan(4000);
  });
});

test.describe('reduced motion (Manual/Auto)', () => {
  test.use({ reducedMotion: 'reduce' });
  test('Auto stays OFF by default, manual input never switches it back on', async ({ page }) => {
    await boot(page, { start: false });
    await page.click('#start-button');
    await page.waitForFunction(() => window.__myWorld.controller.phase === 'browse');
    expect(await mode(page)).toBe('manual');
    await expect(page.locator('#auto-toggle')).toHaveText('Auto: Off');
    await page.mouse.move(640, 360); await page.mouse.wheel(0, 200); await page.waitForTimeout(3000);
    expect(await mode(page)).toBe('manual');
    const t = await page.evaluate(() => window.__myWorld.rig.targetTravel);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => window.__myWorld.rig.targetTravel)).toBeCloseTo(t, 6); // nothing drifts
  });
});

test.describe('images from projects.yml', () => {
  const png = (w, h, rgb) => { const p = new PNG({ width: w, height: h }); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.data.set([...rgb(x, y), 255], (w * y + x) * 4); return PNG.sync.write(p); };
  const yaml = ['website:', '  logo_image: "/assets/logo.png"', 'projects:', '  - {id: p0, title: Project 0, image: "/assets/projects/p0.png"}', '  - {id: p1, title: Project 1, image: "/assets/projects/missing.png"}', '  - {id: p2, title: Project 2}'].join('\n');
  const serve = async (page, { logo = true } = {}) => {
    await withYaml(page, yaml);
    // 200x100, left half red / right half green: proves the image is used, uncropped in the right direction, not mirrored.
    await page.route('**/assets/projects/p0.png', (r) => r.fulfill({ contentType: 'image/png', body: png(200, 100, (x) => (x < 100 ? [220, 30, 30] : [30, 160, 60])) }));
    await page.route('**/assets/projects/missing.png', (r) => r.fulfill({ status: 404, body: 'nope' }));
    await page.route('**/assets/logo.png', (r) => (logo ? r.fulfill({ contentType: 'image/png', body: png(64, 64, () => [20, 120, 200]) }) : r.fulfill({ status: 404, body: 'nope' })));
  };
  const canvasPixel = (page, index, x, y) => page.evaluate(([i, x, y]) => Array.from(window.__myWorld.corridor.textures[i].image.getContext('2d').getImageData(x, y, 1, 1).data), [index, x, y]);

  test('a project image replaces the placeholder (cover-fit, not mirrored); projects without one keep the look', async ({ page }) => {
    await serve(page);
    const warnings = []; page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()));
    await boot(page);
    await page.waitForFunction(() => window.__myWorld.corridor.textures[0].userData.imageLoaded === true);
    const [l, r] = [await canvasPixel(page, 0, 200, 320), await canvasPixel(page, 0, 700, 320)];
    expect(l[0], 'left half is red').toBeGreaterThan(200); expect(l[1]).toBeLessThan(60);
    expect(r[1], 'right half is green').toBeGreaterThan(140); expect(r[0]).toBeLessThan(60);
    const info = await page.evaluate(() => window.__myWorld.corridor.textures.map((t) => [t.colorSpace, !!t.userData.imageLoaded]));
    expect(info[0]).toEqual(['srgb', true]); // photo: decoded as sRGB
    expect(info[1][1]).toBe(false); expect(info[2]).toEqual(['', false]); // missing file / no image: original placeholder look
    expect((await canvasPixel(page, 2, 5, 5))[0], 'placeholder gradient untouched').toBeGreaterThan(180);
    expect(warnings.some((w) => w.includes('Could not load image for "Project 1"') && w.includes('missing.png'))).toBe(true);
  });

  test('the image is really shown on the poster in the corridor', async ({ page }) => {
    await serve(page);
    await boot(page);
    await page.waitForFunction(() => window.__myWorld.corridor.textures[0].userData.imageLoaded === true);
    await setTravel(page, -10.5);
    const p = await screenPx(page, 0); // slot 0, right wall = project 0 (the red/green image)
    await page.mouse.click(p.x, p.y); await settle(page); // front-on, centred
    await page.waitForTimeout(400);
    const shot = PNG.sync.read(await page.screenshot());
    const px = (x, y) => { const i = (shot.width * Math.round(y) + Math.round(x)) * 4; return [shot.data[i], shot.data[i + 1], shot.data[i + 2]]; };
    const [left, right] = [px(640 - 110, 360), px(640 + 110, 360)];
    expect(left[0] - left[1], 'red on the left of the poster').toBeGreaterThan(50);
    expect(right[1] - right[0], 'green on the right of the poster').toBeGreaterThan(30);
    await page.screenshot({ path: 'test-results/poster-image.png' });
  });

  test('logo_image replaces the text logo once loaded; a broken logo keeps the text', async ({ page }) => {
    await serve(page);
    await boot(page, { start: false });
    await page.waitForSelector('#brand-mark img');
    expect(await page.evaluate(() => { const i = document.querySelector('#brand-mark img'); return [i.naturalWidth, i.alt]; })).toEqual([64, 'My World']);
    expect((await page.locator('#brand-mark').boundingBox()).x).toBeLessThan(60); // still top-left
    const warnings = []; page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()));
    await serve(page, { logo: false }); // (routes registered later take precedence)
    await page.reload(); await page.waitForFunction(() => window.__myWorld && window.__myWorld.frames > 2);
    await page.waitForTimeout(500);
    expect(await page.locator('#brand-mark img').count()).toBe(0);
    await expect(page.locator('#brand-mark')).toHaveText('R');
    expect(warnings.some((w) => w.includes('Could not load logo_image'))).toBe(true);
  });
});
