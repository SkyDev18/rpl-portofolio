import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EYE_Y, FRONT_YAW, SCREEN, projectPoint, screenLateral, solveFraming, trackYaw } from '../src/core/framing.js';
import { FOG_FAR } from './constants.js';

const lateral = screenLateral(12);
const VIEWPORTS = [
  { name: 'desktop 16:9', aspect: 16 / 9, vfov: 66, stacked: false },
  { name: 'laptop 16:10', aspect: 1.6, vfov: 66, stacked: false },
  { name: 'ultrawide 21:9', aspect: 21 / 9, vfov: 66, stacked: false },
  { name: 'tablet landscape 4:3', aspect: 4 / 3, vfov: 66, stacked: false },
  { name: 'tablet portrait', aspect: 3 / 4, vfov: 66, stacked: true },
  { name: 'phone portrait', aspect: 390 / 844, vfov: 74, stacked: true },
  { name: 'phone landscape (>=768 wide => side by side)', aspect: 844 / 390, vfov: 66, stacked: false },
];
const W = 1000;

/** Build a real three.js camera from a solved framing, exactly as CameraRig applies it. */
function cameraFor(f, { aspect, vfov }) {
  const cam = new THREE.PerspectiveCamera(vfov, aspect, 0.1, FOG_FAR + 5);
  cam.position.set(0, EYE_Y, 0);
  cam.rotation.y = f.yaw;
  cam.zoom = f.zoom;
  const H = W / aspect;
  cam.setViewOffset(W, H, (-f.shiftX * W) / 2, (f.shiftY * H) / 2, W, H);
  cam.updateMatrixWorld(true);
  return cam;
}
/** Screen-plane corner / centre in world space (camera is on the axis, the screen is beside it at forward 0). */
const world = (side, dForward = 0, dy = 0) => new THREE.Vector3(side * lateral, SCREEN.y + dy, -dForward);

describe('projectPoint agrees with a real three.js camera (incl. zoom)', () => {
  it('matches for random points, yaws, zooms and aspects', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) {
      const aspect = 0.45 + rnd() * 2;
      const vfov = 60 + rnd() * 20;
      const zoom = 0.6 + rnd() * 0.8;
      const yaw = (rnd() * 2 - 1) * FRONT_YAW;
      const cam = new THREE.PerspectiveCamera(vfov, aspect, 0.1, 500);
      cam.position.set(0, EYE_Y, 0);
      cam.rotation.y = yaw;
      cam.zoom = zoom;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      const x = (rnd() * 2 - 1) * 6;
      const y = rnd() * 6;
      const forward = 3 + rnd() * 80;
      const mine = projectPoint({ x, y, forward, yaw, tanV: Math.tan((vfov * Math.PI) / 360) / zoom, aspect });
      const theirs = new THREE.Vector3(x, y, -forward).project(cam);
      if (mine.depth <= 0) continue; // behind the camera
      expect(mine.x).toBeCloseTo(theirs.x, 6);
      expect(mine.y).toBeCloseTo(theirs.y, 6);
    }
  });
});

describe('solveFraming: front-on composition', () => {
  for (const vp of VIEWPORTS) {
    for (const side of [-1, 1]) {
      it(`${vp.name}, ${side < 0 ? 'left' : 'right'} wall`, () => {
        const sel = solveFraming({ mode: 'select', side, lateral, ...vp });
        const det = solveFraming({ mode: 'detail', side, lateral, ...vp });
        const camS = cameraFor(sel, vp);
        const camD = cameraFor(det, vp);

        // ---- FRONT-ON: the camera looks straight along the wall normal, i.e. perpendicular to the poster.
        for (const [f, cam] of [[sel, camS], [det, camD]]) {
          expect(Math.abs(f.yaw)).toBeCloseTo(FRONT_YAW, 9);
          expect(Math.sign(f.yaw)).toBe(-side); // turns TOWARD its wall
          const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
          const normal = new THREE.Vector3(-side, 0, 0); // display plane faces into the corridor
          expect(-forward.dot(normal), 'looking straight AT the poster: view direction is exactly opposite its normal').toBeCloseTo(1, 9);
          // no keystone: left and right edges of the poster have identical projected height
          const h = (dz) => { const a = world(side, dz, SCREEN.height / 2).project(cam); const b = world(side, dz, -SCREEN.height / 2).project(cam); return a.y - b.y; };
          expect(h(-SCREEN.width / 2)).toBeCloseTo(h(SCREEN.width / 2), 9);
          expect(f.distance, 'camera ends level with the poster').toBe(0);
        }

        // ---- FIRST SELECTION: poster centred (horizontally), vertically near the middle, no real zoom, fully visible
        const cs = world(side).project(camS);
        expect(cs.x).toBeCloseTo(0, 6);
        expect(Math.abs(cs.y)).toBeLessThan(0.2);
        expect(sel.zoom).toBeGreaterThanOrEqual(0.7);
        expect(sel.zoom).toBeLessThanOrEqual(1.0001);
        expect(sel.fits).toBe(true);

        // ---- SECOND SELECTION: poster LEFT / UPPER half, panel region clear, every corner on canvas
        const cd = world(side).project(camD);
        if (vp.stacked) { expect(cd.x).toBeCloseTo(0, 6); expect(cd.y).toBeCloseTo(0.45, 6); }
        else expect(cd.x).toBeCloseTo(-0.5, 6);
        expect(det.fits).toBe(true);
        for (const dz of [-SCREEN.width / 2, SCREEN.width / 2]) for (const dy of [-SCREEN.height / 2, SCREEN.height / 2]) {
          const c = world(side, dz, dy).project(camD);
          expect(Math.abs(c.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(c.y)).toBeLessThanOrEqual(1);
          if (vp.stacked) expect(c.y, 'above the bottom panel').toBeGreaterThan(0);
          else expect(c.x, 'left of the right-hand panel (panel starts at ~+0.02 NDC)').toBeLessThan(-0.05);
        }
      });
    }
  }

  it('detail zoom is "slight" on landscape screens: 1.05x - 1.4x of the first-select zoom', () => {
    const vp = VIEWPORTS[0];
    const s = solveFraming({ mode: 'select', side: -1, lateral, ...vp });
    const d = solveFraming({ mode: 'detail', side: -1, lateral, ...vp });
    expect(d.zoom / s.zoom).toBeGreaterThan(1.05);
    expect(d.zoom / s.zoom).toBeLessThan(1.4);
  });

  it('portrait phones zoom OUT (never in) so the whole poster fits', () => {
    const f = solveFraming({ mode: 'select', side: 1, lateral, ...VIEWPORTS[5] });
    expect(f.zoom).toBeLessThan(1);
    expect(f.zoom).toBeGreaterThanOrEqual(0.5);
  });

  it('the poster occupies a comfortable share of the viewport (readable, not huge)', () => {
    const vp = VIEWPORTS[0];
    const f = solveFraming({ mode: 'select', side: -1, lateral, ...vp });
    const cam = cameraFor(f, vp);
    const top = world(-1, 0, SCREEN.height / 2).project(cam).y; const bottom = world(-1, 0, -SCREEN.height / 2).project(cam).y;
    const share = (top - bottom) / 2; // fraction of viewport height
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThan(0.6);
  });
});

describe('trackYaw (camera follows the poster while flying in)', () => {
  it('is 0 far away, grows as the poster gets closer, and is exactly 90deg when level with it', () => {
    expect(Math.abs(trackYaw(-1, 5.79, 1e6))).toBeLessThan(1e-4);
    let prev = 0;
    for (const rel of [60, 30, 15, 8, 4, 2, 1, 0.1, 0]) { const y = Math.abs(trackYaw(1, 5.79, rel)); expect(y).toBeGreaterThanOrEqual(prev); prev = y; }
    expect(Math.abs(trackYaw(1, 5.79, 0))).toBeCloseTo(Math.PI / 2, 12);
    expect(Math.abs(trackYaw(1, 5.79, -3))).toBeCloseTo(Math.PI / 2, 12); // behind: clamped, never flips past the wall
  });

  it('keeps the poster centred at every point of the approach', () => {
    const aspect = 16 / 9; const tanV = Math.tan((66 * Math.PI) / 360);
    for (const side of [-1, 1]) for (const rel of [60, 30, 15, 8, 4, 2, 0.5, 0]) {
      const yaw = trackYaw(side, lateral, rel);
      const p = projectPoint({ x: side * lateral, y: SCREEN.y, forward: rel, yaw, tanV, aspect });
      expect(p.x).toBeCloseTo(0, 9);
    }
  });
});
