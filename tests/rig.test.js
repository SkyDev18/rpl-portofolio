import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FRONT_YAW, SCREEN, screenLateral } from '../src/core/framing.js';
import { CameraRig } from '../src/gallery/CameraRig.js';

const make = (over = {}) => {
  const camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.1, 105);
  const rig = new CameraRig(camera, { spacing: 12, projectCount: 3, looping: true, startTravel: -10.5, ...over });
  rig.setViewport(1000, 562.5);
  return { camera, rig };
};

describe('CameraRig', () => {
  it('keeps the camera on the corridor axis, always', () => {
    const { camera, rig } = make();
    rig.goTo({ travel: 40, pose: { yaw: -0.5, shiftX: -0.5, shiftY: 0.4 }, duration: 0 });
    rig.nudge(10); for (let i = 0; i < 60; i++) rig.advance(0.016, 1.15);
    expect(camera.position.x).toBe(0);
    expect(camera.position.z).toBe(0);
  });

  it('REGRESSION: while a framing tween runs, scroll smoothing/auto must not fight it', () => {
    const { rig } = make();
    rig.goTo({ travel: 50, pose: { yaw: 0, shiftX: 0, shiftY: 0 }, duration: 1 });
    rig._timeline.progress(0.5);
    const mid = rig.travel;
    for (let i = 0; i < 30; i++) rig.advance(0.016, 5); // would drag travel if two writers existed
    expect(rig.travel).toBe(mid);
    rig._timeline.progress(1);
    expect(rig.travel).toBeCloseTo(50, 9);
    expect(rig.targetTravel).toBeCloseTo(50, 9); // scroll target re-synced: no snap-back afterwards
    rig.advance(0.5, 0);
    expect(rig.travel).toBeCloseTo(50, 9);
  });

  it('smooths manual travel and applies auto drift', () => {
    const { rig } = make();
    rig.nudge(5);
    rig.advance(0.016, 0);
    expect(rig.travel).toBeGreaterThan(-10.5);
    expect(rig.travel).toBeLessThan(-5.5);
    for (let i = 0; i < 400; i++) rig.advance(0.016, 0);
    expect(rig.travel).toBeCloseTo(-5.5, 2);
    const before = rig.targetTravel;
    rig.advance(1, 2);
    expect(rig.targetTravel).toBeCloseTo(before + 2, 9);
  });

  it('is frame-rate independent', () => {
    const a = make().rig; const b = make().rig;
    a.nudge(8); b.nudge(8);
    for (let i = 0; i < 60; i++) a.advance(1 / 60, 0);
    for (let i = 0; i < 30; i++) b.advance(1 / 30, 0);
    expect(a.travel).toBeCloseTo(b.travel, 6);
  });

  it('travel is unbounded in both directions when looping, clamped when not', () => {
    const a = make().rig; a.jumpTo(1e6); expect(a.travel).toBe(1e6); a.jumpTo(-1e6); expect(a.travel).toBe(-1e6);
    const b = make({ looping: false }).rig; b.jumpTo(1e6); expect(b.travel).toBe(2 * 12 + 10.5); b.jumpTo(-1e6); expect(b.travel).toBe(-10.5);
  });

  it('view shift: positive shiftX moves content LEFT; zero clears the offset', () => {
    const { camera, rig } = make();
    rig.goTo({ pose: { yaw: 0, shiftX: -0.5, shiftY: 0.4 }, duration: 0 });
    expect(camera.view?.enabled).toBe(true);
    camera.updateMatrixWorld(true); // the renderer does this every frame
    const p = new THREE.Vector3(0, 2.35, -20).project(camera); // a point straight ahead
    expect(p.x).toBeCloseTo(-0.5, 6);
    expect(p.y).toBeCloseTo(0.4, 6);
    rig.goTo({ pose: { yaw: 0, shiftX: 0, shiftY: 0 }, duration: 0 });
    expect(camera.view === null || camera.view.enabled === false).toBe(true);
  });

  it('re-applies the view shift after a viewport resize', () => {
    const { camera, rig } = make();
    rig.goTo({ pose: { yaw: 0, shiftX: -0.5, shiftY: 0 }, duration: 0 });
    camera.aspect = 9 / 19.5; rig.setViewport(390, 844);
    camera.updateMatrixWorld(true);
    expect(new THREE.Vector3(0, 2.35, -20).project(camera).x).toBeCloseTo(-0.5, 6);
  });

  it('poseTo leaves scrolling live (no travel lock)', () => {
    const { rig } = make();
    rig.goTo({ pose: { yaw: 0.3, shiftX: 0, shiftY: 0 }, duration: 0 });
    rig.poseTo({ yaw: 0, shiftX: 0, shiftY: 0 }, 1);
    expect(rig.tweening).toBe(false);
    rig.nudge(4); rig.advance(0.1, 0);
    expect(rig.travel).toBeGreaterThan(-10.5);
  });

  it('applies zoom from the pose (and resets it)', () => {
    const { camera, rig } = make();
    rig.goTo({ pose: { yaw: 0, shiftX: 0, shiftY: 0, zoom: 1.15 }, duration: 0 });
    expect(camera.zoom).toBeCloseTo(1.15, 12);
    rig.goTo({ pose: { yaw: 0, shiftX: 0, shiftY: 0 }, duration: 0 }); // zoom omitted => 1
    expect(camera.zoom).toBe(1);
  });

  it('track: the poster stays centred through the fly-in and the turn ends exactly front-on', () => {
    const lateral = screenLateral(12);
    for (const side of [-1, 1]) {
      const { camera, rig } = make({ startTravel: 0 });
      const slotTravel = 25;
      rig.goTo({ travel: slotTravel, pose: { yaw: -side * FRONT_YAW, shiftX: 0, shiftY: 0, zoom: 1 }, track: { side, lateral, slotTravel }, duration: 1 });
      const ndcX = () => { camera.updateMatrixWorld(true); return new THREE.Vector3(side * lateral, SCREEN.y, -(slotTravel - rig.travel)).project(camera).x; };
      let worst = 0;
      for (const p of [0.02, 0.1, 0.25, 0.4, 0.5, 0.65, 0.8, 0.95]) {
        rig._timeline.progress(p);
        if (p >= 0.4) worst = Math.max(worst, Math.abs(ndcX())); // after the initial blend-in the poster is dead-centre
      }
      expect(worst).toBeLessThan(0.02);
      rig._timeline.progress(1);
      expect(rig.pose.yaw).toBeCloseTo(-side * FRONT_YAW, 12);
      expect(camera.rotation.y).toBeCloseTo(-side * FRONT_YAW, 12);
      expect(rig.tweening).toBe(false);
    }
  });

  it('track: the yaw is continuous at the start (no jump from the current view)', () => {
    const { rig } = make({ startTravel: 0 });
    rig.goTo({ travel: 25, pose: { yaw: -FRONT_YAW, shiftX: 0, shiftY: 0, zoom: 1 }, track: { side: 1, lateral: 5.79, slotTravel: 25 }, duration: 1 });
    rig._timeline.progress(0.0001);
    expect(Math.abs(rig.pose.yaw)).toBeLessThan(0.01);
  });
});

