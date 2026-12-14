import { PNG } from 'pngjs';

export const URL = '/?debug';

export async function boot(page, { start = true, autoOff = true } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console.error: ${m.text()}`));
  await page.goto(URL);
  await page.waitForSelector('#start-button');
  await page.waitForFunction(() => window.__myWorld && window.__myWorld.frames > 2);
  if (start) {
    await page.click('#start-button');
    await page.waitForFunction(() => window.__myWorld.controller.phase === 'browse');
    // Wait for the welcome card + veil + hint transitions (0.4-0.65s) to finish so frames are comparable.
    await page.waitForFunction(() => {
      const hidden = (id) => getComputedStyle(document.getElementById(id)).visibility === 'hidden';
      return hidden('welcome') && hidden('welcome-veil') && getComputedStyle(document.getElementById('navigation-hint')).opacity === '1';
    });
    if (autoOff) await page.evaluate(() => window.__myWorld.controller.setAuto(false));
    // The mode label and other UI fade via CSS transitions; a screenshot taken mid-transition differs by a few pixels.
    await page.waitForFunction(() => document.getAnimations().length === 0);
  }
  return errors;
}

export const frames = (page, n = 3) =>
  page.evaluate((n) => new Promise((resolve) => {
    const start = window.__myWorld.frames;
    const tick = () => (window.__myWorld.frames >= start + n ? resolve() : requestAnimationFrame(tick));
    tick();
  }), n);

/** Jump to a travel value with no animation and wait until it has been rendered. */
export async function setTravel(page, T) {
  await page.evaluate((T) => window.__myWorld.rig.jumpTo(T), T);
  await frames(page, 3);
}

export const settle = (page) => page.waitForFunction(() => !window.__myWorld.rig.tweening && !window.__myWorld.rig._timeline, null, { timeout: 15000 });

/** Pixel position (and NDC) of a slot's screen centre. */
export const screenPx = (page, slot, side = 1) => // side: +1 right wall (default), -1 left wall
  page.evaluate(([slot, side]) => {
    const { THREE, camera, corridor } = window.__myWorld;
    const seg = corridor.segmentForSlot(slot);
    if (!seg) return null;
    camera.updateMatrixWorld(true);
    const v = seg.screens[side === -1 ? 0 : 1].getWorldPosition(new THREE.Vector3()).project(camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight, ndcX: v.x, ndcY: v.y };
  }, [slot, side]);

export const phase = (page) => page.evaluate(() => window.__myWorld.controller.phase);
export const travel = (page) => page.evaluate(() => window.__myWorld.rig.travel);

export async function shot(page) {
  return PNG.sync.read(await page.screenshot());
}

/** { mean: mean abs channel diff (0-255), frac: fraction of pixels differing by >8 } */
export function diff(a, b) {
  if (a.width !== b.width || a.height !== b.height) throw new Error('size mismatch');
  let sum = 0;
  let bad = 0;
  const n = a.width * a.height;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    sum += d / 3;
    if (d > 24) bad++;
  }
  return { mean: sum / n, frac: bad / n };
}
