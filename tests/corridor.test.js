import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EYE_Y, FRONT_YAW, SCREEN, screenLateral } from '../src/core/framing.js';
import { START_LEAD, computeRing, firstSlot, projectIndexForSlot, slotZ } from '../src/core/loop.js';
import { Corridor, PALETTE } from '../src/gallery/Corridor.js';
import { coverRect } from '../src/gallery/screenTexture.js';
import { FOG_FAR } from './constants.js';

const WIDTH = 12;
const HEIGHT = 7;

function makeCorridor({ n = 3, spacing = 12, looping = true } = {}) {
  const projects = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, title: `Project ${i}` }));
  const ring = computeRing({ spacing, fogFar: FOG_FAR, halfWidth: WIDTH / 2 });
  const corridor = new Corridor({
    projects, ring, width: WIDTH, height: HEIGHT, looping,
    colors: { floor: '#dce3e6', wall: '#e7ecee' },
    textureFactory: () => new THREE.Texture(), // no DOM canvas in Node
  });
  return { corridor, ring, projects, spacing };
}

/** A camera on the axis exactly like the rig sets it up (yaw + optional off-axis shift). */
function makeCamera({ aspect = 16 / 9, fov = 66, yaw = 0, shiftX = 0, shiftY = 0 } = {}) {
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, FOG_FAR + 5);
  cam.position.set(0, EYE_Y, 0);
  cam.rotation.y = yaw;
  const W = 1000;
  const H = W / aspect;
  if (shiftX || shiftY) cam.setViewOffset(W, H, (-shiftX * W) / 2, (shiftY * H) / 2, W, H);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

const frustumOf = (cam) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));

/** Could any part of this world-space box be visible (not clipped, not 100% fogged)? Fog is RADIAL (src/core/fog.js). */
function mayBeVisible(box, cam, frustum) {
  if (!frustum.intersectsBox(box)) return false;
  return box.distanceToPoint(cam.position) < FOG_FAR; // fog is 100% opaque (== background colour) at FOG_FAR
}

/** Analytic boxes for the things that recycle (strip, frame/screen) of an ideal infinite corridor. */
function idealBoxes(slot, spacing, travel) {
  const z = slotZ(slot, spacing, travel);
  const frameAt = (side) => { const fx = side * (WIDTH / 2 - SCREEN.frameInset); return new THREE.Box3(new THREE.Vector3(fx - 0.09, SCREEN.y - 1.85, z - 2.5), new THREE.Vector3(fx + 0.09, SCREEN.y + 1.85, z + 2.5)); };
  const fin = (sd) => new THREE.Box3(new THREE.Vector3(sd * (WIDTH / 2 - 0.15) - 0.15, 0.2, z - spacing / 2 - 0.35), new THREE.Vector3(sd * (WIDTH / 2 - 0.15) + 0.15, HEIGHT - 0.2, z - spacing / 2 + 0.35));
  return {
    finL: fin(-1),
    finR: fin(1),
    frameL: frameAt(-1),
    frameR: frameAt(1),
    strip: new THREE.Box3(new THREE.Vector3(-0.065, HEIGHT - 0.05 - 0.02, z - spacing / 3 - (spacing * 7) / 24), new THREE.Vector3(0.065, HEIGHT - 0.05 + 0.02, z - spacing / 3 + (spacing * 7) / 24)),
  };
}

const POSES = [];
for (const aspect of [16 / 9, 21 / 9, 1, 9 / 19.5]) {
  for (const yaw of [-FRONT_YAW, -1.2, -0.6, 0, 0.6, 1.2, FRONT_YAW]) { // up to facing a wall front-on
    for (const shiftX of [0, -0.6]) POSES.push({ aspect, fov: aspect < 1 ? 74 : 66, yaw, shiftX, shiftY: shiftX ? 0.4 : 0 });
  }
}

describe('Corridor: seamless recycling (completeness invariant)', () => {
  /**
   * For every travel value in a dense sweep (forward AND backward, many laps) and every camera pose:
   * if ANY part of an ideal slot could be visible, that slot must already be bound to a pool
   * segment, positioned correctly, with the right project and side. If this holds there can be
   * no gap and no pop-in, because nothing that could be seen is ever missing or late.
   */
  for (const cfg of [{ n: 3, spacing: 12 }, { n: 1, spacing: 12 }, { n: 4, spacing: 8 }, { n: 5, spacing: 17.5 }]) {
    it(`n=${cfg.n} spacing=${cfg.spacing}: nothing visible is ever missing`, () => {
      const { corridor, ring, spacing } = makeCorridor(cfg);
      const cams = POSES.map((p) => { const cam = makeCamera(p); return { cam, frustum: frustumOf(cam) }; });
      const step = spacing / 9.7; // deliberately not a divisor of the spacing
      const laps = 4 * Math.max(cfg.n, 2) * spacing; // several full project cycles
      const sweeps = [
        { from: -START_LEAD, to: -START_LEAD + laps, dir: 1 },
        { from: -START_LEAD, to: -START_LEAD - laps, dir: -1 },
      ];
      let checked = 0;
      for (const { from, to, dir } of sweeps) {
        for (let T = from; dir * (to - T) > 0; T += dir * step) {
          corridor.update(T);
          const lo = firstSlot(ring, T) - 2;
          const hi = firstSlot(ring, T) + ring.count + 2;
          for (let slot = lo; slot <= hi; slot++) {
            const boxes = idealBoxes(slot, spacing, T);
            const needed = cams.some(({ cam, frustum }) => [boxes.frameL, boxes.frameR, boxes.strip, boxes.finL, boxes.finR].some((bx) => mayBeVisible(bx, cam, frustum)));
            if (!needed) continue;
            const seg = corridor.segmentForSlot(slot);
            expect(seg, `slot ${slot} missing at travel ${T.toFixed(2)}`).toBeDefined();
            expect(seg.group.position.z).toBeCloseTo(slotZ(slot, spacing, T), 9);
            for (const side of [-1, 1]) { // a poster on BOTH walls, with the cyclic layout
              const sc = seg.screens[side === -1 ? 0 : 1];
              expect(sc.userData.projectIndex).toBe(projectIndexForSlot(slot, cfg.n, true, side));
              expect(sc.userData.side).toBe(side);
            }
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(1000); // guard against a vacuous pass
    });
  }

  it('a pool segment keeps the same slot while that slot is visible (no flicker/rebind mid-view)', () => {
    const { corridor, ring } = makeCorridor();
    let prev = new Map();
    for (let T = -START_LEAD; T < 500; T += 0.31) {
      corridor.update(T);
      const now = new Map(corridor.pool.map((s) => [s.slot, s]));
      for (const [slot, seg] of now) if (prev.has(slot)) expect(prev.get(slot)).toBe(seg);
      expect(now.size).toBe(ring.count); // all slots distinct
      prev = now;
    }
  });

  it('every rebind happens to a slot that is at the far (fogged) end or far behind the camera', () => {
    const { corridor, ring } = makeCorridor();
    const events = [];
    const orig = corridor._bind.bind(corridor);
    corridor._bind = (seg, slot) => { events.push({ slot, T: corridor.__T }); orig(seg, slot); };
    const cams = POSES.map((p) => { const cam = makeCamera(p); return { cam, frustum: frustumOf(cam) }; });
    for (const dir of [1, -1]) {
      // Re-home at T=0 first: a discontinuous jump between sweeps would legitimately rebind everything
      // near the camera. Real travel is always continuous, so only continuous motion is evaluated.
      corridor.__T = 0; corridor.update(0); events.length = 0;
      for (let i = 1; i < 6000; i++) {
        const T = dir * i * 0.23;
        corridor.__T = T;
        corridor.update(T);
      }
      expect(events.length, `direction ${dir}`).toBeGreaterThan(100);
      for (const { slot, T } of events) {
        const boxes = idealBoxes(slot, 12, T);
        for (const { cam, frustum } of cams) {
          expect(mayBeVisible(boxes.frameL, cam, frustum) || mayBeVisible(boxes.frameR, cam, frustum), `dir ${dir}: slot ${slot} bound while potentially visible at T=${T}`).toBe(false);
          expect(mayBeVisible(boxes.strip, cam, frustum), `dir ${dir}: strip of slot ${slot} at T=${T}`).toBe(false);
          expect(mayBeVisible(boxes.finL, cam, frustum) || mayBeVisible(boxes.finR, cam, frustum), `dir ${dir}: fin of slot ${slot} at T=${T}`).toBe(false);
        }
      }
    }
    expect(ring.count).toBeGreaterThan(0);
  });

  it('shows the same projects on the same walls one full cycle (N positions) later (periodic content)', () => {
    const { corridor, projects } = makeCorridor({ n: 3 });
    const period = projects.length; // each project once per wall per cycle of N positions
    const snapshot = (T) => { corridor.update(T); return corridor.pool.filter((s) => s.screen.visible).flatMap((s) => s.screens.map((sc) => [+s.group.position.z.toFixed(6), sc.userData.projectIndex, sc.userData.side])).sort((a, b) => b[0] - a[0] || a[2] - b[2]).sort((a, b) => b[0] - a[0]); };
    const a = snapshot(-START_LEAD);
    expect(snapshot(-START_LEAD + period * 12)).toEqual(a);
    expect(snapshot(-START_LEAD - period * 12)).toEqual(a);
    expect(snapshot(-START_LEAD + period * 12 * 1000)).toEqual(a);
  });
});

describe('Corridor: content, picking, lifecycle', () => {
  it('shares geometry/materials: pool size is constant and independent of project count', () => {
    const a = makeCorridor({ n: 2 });
    const b = makeCorridor({ n: 40 });
    expect(a.corridor.pool.length).toBe(b.corridor.pool.length);
    expect(b.corridor.textures.length).toBe(40);
    expect(new Set(b.corridor.pool.map((sg) => sg.group.children[0].geometry)).size).toBe(1); // decor geometry is shared // one texture per project, never per slot
    expect(new Set(b.corridor.pool.map((s) => s.screen.geometry)).size).toBe(1);
  });

  it('slot 0 is 10.5 ahead (as in the original) and has a poster on BOTH walls', () => {
    const { corridor } = makeCorridor();
    corridor.update(-START_LEAD);
    const seg = corridor.segmentForSlot(0);
    expect(seg.group.position.z).toBeCloseTo(-10.5, 9);
    const [left, right] = seg.screens;
    expect(left.position.x).toBeCloseTo(-(WIDTH / 2 - 0.1) + 0.11, 9);
    expect(right.position.x).toBeCloseTo(WIDTH / 2 - 0.1 - 0.11, 9);
    expect([left.userData.projectIndex, right.userData.projectIndex]).toEqual([1, 0]); // 3 projects, position 1: left = #2, right = #1
    expect(left.visible && right.visible).toBe(true);
  });

  it('pick() returns the screen under the pointer and ignores empty space / hidden screens', () => {
    const { corridor } = makeCorridor();
    corridor.update(-START_LEAD);
    const cam = makeCamera();
    const centre = new THREE.Vector3(-screenLateral(WIDTH), SCREEN.y, -START_LEAD * -1 * -1).setZ(slotZ(0, 12, -START_LEAD));
    const ndc = centre.clone().project(cam);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
    const hit = corridor.pick(ray);
    expect(hit?.slot).toBe(0);
    expect(hit.side).toBe(-1);
    expect(hit.project.id).toBe('p1'); // left wall, position 1 of 3: project 2
    ray.setFromCamera(new THREE.Vector2(0.9, -0.9), cam); // floor, right side
    expect(corridor.pick(ray)).toBeNull();
  });

  it('looping:false leaves slots outside the project range empty and unpickable', () => {
    const { corridor } = makeCorridor({ n: 2, looping: false });
    corridor.update(-START_LEAD);
    const visibleSlots = corridor.pool.filter((s) => s.screen.visible).map((s) => s.slot).sort((a, b) => a - b);
    expect(visibleSlots).toEqual([0, 1]);
  });

  it('dispose() releases GPU resources', () => {
    const { corridor } = makeCorridor();
    let disposed = 0;
    corridor.textures[0].addEventListener('dispose', () => disposed++);
    corridor.dispose();
    expect(disposed).toBe(1);
  });
});

describe('Corridor: architectural design', () => {
  const { corridor } = makeCorridor();
  const meshes = [];
  corridor.group.traverse((o) => o.isMesh && meshes.push(o));
  const hue = (hex) => { const c = new THREE.Color(hex); const o = {}; c.getHSL(o, THREE.SRGBColorSpace); return { h: o.h * 360, s: o.s, l: o.l }; };

  it('stays symmetrical: every decor part is mirrored about the corridor axis', () => {
    const decor = [...corridor.pool[0].group.children.slice(0, 3), ...corridor.group.children.filter((m) => m.isMesh && m.geometry.type === 'BufferGeometry')];
    expect(decor.length).toBeGreaterThanOrEqual(6);
    for (const m of decor) {
      m.geometry.computeBoundingBox();
      const { min, max } = m.geometry.boundingBox;
      expect(min.x + max.x, 'bounding box centred on x=0').toBeCloseTo(0, 6);
    }
  });

  it('palette is white / silver with cyan accents only: no purple, no dark blue', () => {
    for (const key of ['cyan', 'cyanGlow', 'cyanStrip']) {
      const { h, l } = hue(PALETTE[key]);
      expect(h, key).toBeGreaterThan(175); expect(h, key).toBeLessThan(200);
      expect(l, `${key} is light`).toBeGreaterThan(0.6);
    }
    for (const key of ['white', 'silver', 'frame', 'ceiling', 'runway']) {
      const { l } = hue(PALETTE[key]);
      const rgb = {}; new THREE.Color(PALETTE[key]).getRGB(rgb, THREE.SRGBColorSpace);
      const spread = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b); // HSL saturation misleads near white
      expect(spread, `${key} is near-neutral (white/silver, no tint)`).toBeLessThan(0.08);
      expect(l, `${key} is light`).toBeGreaterThan(0.7);
    }
  });

  it('has real architectural variation: shaded surfaces, fins, niches, trim, cove lines', () => {
    const floor = corridor.group.children[0]; const wall = corridor.group.children[2];
    for (const m of [floor, wall]) {
      const c = m.geometry.attributes.color;
      expect(c, 'vertex shading present').toBeDefined();
      let lo = 1, hi = 0; for (let i = 0; i < c.count; i++) { lo = Math.min(lo, c.getX(i)); hi = Math.max(hi, c.getX(i)); }
      expect(hi - lo).toBeGreaterThan(0.05);
    }
    const materials = new Set(meshes.map((m) => m.material.type + (m.material.metalness ?? '') + (m.material.roughness ?? '')));
    expect(materials.size).toBeGreaterThanOrEqual(5); // matte white, polished floor, silver, emissive cyan, frame...
  });

  it('keeps the draw-call budget small for mobile GPUs (<= 7 per segment + a handful for the shell)', () => {
    for (const n of [1, 3, 40]) {
      const c = makeCorridor({ n }).corridor;
      const all = []; c.group.traverse((o) => o.isMesh && all.push(o));
      expect(all.length).toBeLessThanOrEqual(c.pool.length * 7 + 8);
    }
  });
});

describe('poster images: coverRect (fill the poster, keep aspect ratio, centred)', () => {
  it('wide image is cropped left/right, tall image top/bottom, matching ratio fits exactly', () => {
    const wide = coverRect(2000, 500, 900, 640); expect(wide.dh).toBeCloseTo(640); expect(wide.dw).toBeGreaterThan(900); expect(wide.dx).toBeCloseTo((900 - wide.dw) / 2); expect(wide.dy).toBeCloseTo(0);
    const tall = coverRect(500, 2000, 900, 640); expect(tall.dw).toBeCloseTo(900); expect(tall.dh).toBeGreaterThan(640); expect(tall.dy).toBeCloseTo((640 - tall.dh) / 2);
    expect(coverRect(900, 640, 900, 640)).toEqual({ dx: 0, dy: 0, dw: 900, dh: 640 });
  });
  it('always covers the whole canvas and never distorts', () => {
    for (const [iw, ih] of [[1, 1], [4000, 3000], [300, 1000], [1920, 1080], [9, 16]]) {
      const r = coverRect(iw, ih, 900, 640);
      expect(r.dx).toBeLessThanOrEqual(1e-9); expect(r.dy).toBeLessThanOrEqual(1e-9);
      expect(r.dx + r.dw).toBeGreaterThanOrEqual(900 - 1e-9); expect(r.dy + r.dh).toBeGreaterThanOrEqual(640 - 1e-9);
      expect(r.dw / r.dh).toBeCloseTo(iw / ih, 9);
    }
  });
});
