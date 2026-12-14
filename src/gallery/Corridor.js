import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SCREEN } from '../core/framing.js';
import { mod } from '../core/math.js';
import { firstSlot, poolIndex, projectIndexForSlot, slotZ } from '../core/loop.js';
import { screenAlpha } from '../core/visibility.js';
import { createPlaceholderTexture } from './screenTexture.js';

/** White / silver surfaces with subtle cyan light. No purple, no dark blue. */
export const PALETTE = Object.freeze({
  white: '#f2f5f6',
  silver: '#c4ced3',
  frame: '#bdcbd0',
  ceiling: '#f5f7f8',
  cyan: '#8fe3ee', // light slits, cove and runway lines
  cyanGlow: '#d3f7fb', // pale glow behind the wall niches
  cyanStrip: '#e4fbff', // ceiling light strips
  runway: '#f4f8f9',
});

const box = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
const paint = (geo, hex) => {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
};
/** Multiply the material colour per vertex (cheap lighting depth / ambient-occlusion look). */
const shade = (geo, fn) => {
  const p = geo.attributes.position;
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const m = fn(p.getX(i), p.getY(i));
    a.set([m, m, m], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
};

/**
 * The corridor, in parts with different lifetimes:
 *
 *  1. A static SHELL: floor, ceiling, two walls (with soft vertex shading) plus continuous trim that is uniform
 *     along z (skirting, cornice, cyan cove lines, floor runway). Uniform along z means it can stay put relative
 *     to the camera without ever showing a seam. A handful of draw calls, zero updates.
 *
 *  2. A POOL of `ring.count` slot segments. Each frame every segment is repositioned to
 *     z = -(slot * spacing - travel). A segment is re-bound to a new slot only when that slot is outside the
 *     visible window (see core/loop.js). Per segment: wall fins and recessed, back-lit niches on BOTH walls
 *     (the corridor stays symmetrical), a ceiling light strip, and a project frame + screen on BOTH walls (every position has a poster on each wall).
 *     The decor is identical for every slot and merged into 3 shared geometries (white, silver, cyan), so a
 *     segment costs 7 draw calls.
 *
 * No allocation happens in update(); geometries and materials are shared.
 */
export class Corridor {
  /**
   * @param {object} o
   * @param {Array}  o.projects
   * @param {object} o.ring               from computeRing()
   * @param {number} o.width              corridor width
   * @param {number} o.height             corridor height
   * @param {boolean} o.looping
   * @param {{floor:string, wall:string}} o.colors   from the YAML appearance block
   * @param {(project:object, index:number)=>THREE.Texture} [o.textureFactory]
   * @param {number} [o.anisotropy]
   * @param {number} [o.screenRange]  screens farther ahead than this are hidden (default: no limit)
   * @param {number} [o.fadeStart]    screens start fading out here
   */
  constructor({ projects, ring, width, height, looping, colors, textureFactory = createPlaceholderTexture, anisotropy = 1, screenRange = Infinity, fadeStart = Infinity }) {
    this.fade = { screenRange, fadeStart };
    this.projects = projects;
    this.ring = ring;
    this.width = width;
    this.height = height;
    this.looping = looping;
    this.group = new THREE.Group();
    this.group.name = 'corridor';
    this._ownedGeometries = [];
    this._ownedMaterials = [];
    this._textures = [];

    this._buildShell(colors);
    this._buildPool(textureFactory, anisotropy);
    this.update(0);
  }

  _geometry(g) {
    this._ownedGeometries.push(g);
    return g;
  }
  _material(m) {
    this._ownedMaterials.push(m);
    return m;
  }
  _merged(parts) {
    const merged = mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    return this._geometry(merged);
  }

  _buildShell({ floor, wall }) {
    const { ahead, behind, spacing } = this.ring;
    const length = ahead + behind + spacing * 2;
    const zc = (behind - ahead) / 2; // centred on the middle of the window (+z is behind the camera)
    const w = this.width;
    const h = this.height;
    const hw = w / 2;

    // --- main surfaces, with gentle shading: floor brighter at the centre, walls brighter at eye level.
    const floorGeo = shade(new THREE.PlaneGeometry(w, length, 4, 1), (x) => 0.9 + 0.1 * (1 - Math.abs(x) / hw));
    const floorMesh = new THREE.Mesh(this._geometry(floorGeo), this._material(new THREE.MeshStandardMaterial({ color: floor, roughness: 0.42, metalness: 0.08, vertexColors: true })));
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(0, 0, zc);

    const ceilGeo = shade(new THREE.PlaneGeometry(w, length, 4, 1), (x) => 0.93 + 0.07 * (1 - Math.abs(x) / hw));
    const ceiling = new THREE.Mesh(this._geometry(ceilGeo), this._material(new THREE.MeshStandardMaterial({ color: PALETTE.ceiling, roughness: 0.8, vertexColors: true })));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, h, zc);

    const wallMat = this._material(new THREE.MeshStandardMaterial({ color: wall, roughness: 0.68, vertexColors: true }));
    const wallGeo = this._geometry(
      shade(new THREE.PlaneGeometry(length, h, 1, 6), (_x, y) => {
        const t = (y + h / 2) / h;
        return t < 0.45 ? 0.88 + 0.12 * (t / 0.45) : 1 - 0.07 * ((t - 0.45) / 0.55);
      }),
    );
    this.group.add(floorMesh, ceiling);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(wallGeo, wallMat);
      m.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      m.position.set(side * hw, h / 2, zc);
      this.group.add(m);
    }

    // --- continuous trim (uniform along z, so it never needs recycling). Boxes keep a small thickness so they
    // sit clearly in front of the planes they touch (no z-fighting at distance).
    const silver = [];
    const white = [];
    const cyan = [];
    for (const side of [-1, 1]) {
      silver.push(box(0.14, 0.24, length, side * (hw - 0.07), 0.12, zc)); // skirting
      white.push(box(0.2, 0.2, length, side * (hw - 0.1), h - 0.1, zc)); // cornice
      cyan.push(paint(box(0.05, 0.04, length, side * (hw - 0.2), h - 0.2, zc), PALETTE.cyan)); // cove light line
      cyan.push(paint(box(0.04, 0.02, length, side * 1.25, 0.012, zc), PALETTE.cyan)); // floor runway edge
    }
    white.push(box(2.4, 0.012, length, 0, 0.006, zc)); // floor runway inlay
    const shellSilver = new THREE.Mesh(this._merged(silver), this._material(new THREE.MeshStandardMaterial({ color: PALETTE.silver, metalness: 0.35, roughness: 0.32 })));
    const shellWhite = new THREE.Mesh(this._merged(white), this._material(new THREE.MeshStandardMaterial({ color: PALETTE.runway, roughness: 0.6 })));
    const shellCyan = new THREE.Mesh(this._merged(cyan), this._material(new THREE.MeshBasicMaterial({ vertexColors: true })));
    this.group.add(shellSilver, shellWhite, shellCyan);
  }

  _buildPool(textureFactory, anisotropy) {
    const { spacing, count } = this.ring;
    const w = this.width;
    const h = this.height;
    const hw = w / 2;

    // One texture per PROJECT. Each pool segment owns its two (cheap) materials so it can fade independently.
    this.textures = this.projects.map((project, i) => {
      const map = textureFactory(project, i);
      map.anisotropy = anisotropy;
      this._textures.push(map);
      return map;
    });

    // ---- shared per-slot decor, identical on both walls (symmetry) ----
    const white = [];
    const silver = [];
    const cyan = [];
    const nicheH = 4.6;
    for (const side of [-1, 1]) {
      white.push(box(0.3, h - 0.4, 0.7, side * (hw - 0.15), h / 2, -spacing / 2)); // wall fin at the slot boundary
      cyan.push(paint(box(0.02, h * 0.55, 0.07, side * (hw - 0.31), h / 2, -spacing / 2), PALETTE.cyan)); // light slit on the fin
      for (const dy of [-nicheH / 2 - 0.1, nicheH / 2 + 0.1]) silver.push(box(0.14, 0.07, 6.2, side * (hw - 0.07), SCREEN.y + dy, 0)); // niche trim
      const glow = new THREE.PlaneGeometry(6, nicheH).rotateY(side === -1 ? Math.PI / 2 : -Math.PI / 2).translate(side * (hw - 0.012), SCREEN.y, 0);
      cyan.push(paint(glow, PALETTE.cyanGlow)); // back-lit recess around the frame
    }
    cyan.push(paint(box(0.13, 0.035, (spacing * 7) / 12, 0, h - 0.05, -spacing / 3), PALETTE.cyanStrip)); // ceiling strip
    const decorWhite = this._merged(white);
    const decorSilver = this._merged(silver);
    const decorCyan = this._merged(cyan);
    const whiteMat = this._material(new THREE.MeshStandardMaterial({ color: PALETTE.white, roughness: 0.8 }));
    const silverMat = this._material(new THREE.MeshStandardMaterial({ color: PALETTE.silver, metalness: 0.35, roughness: 0.32 }));
    const cyanMat = this._material(new THREE.MeshBasicMaterial({ vertexColors: true }));

    const frameGeo = this._geometry(new THREE.BoxGeometry(0.18, 3.7, 5));
    const screenGeo = this._geometry(new THREE.PlaneGeometry(SCREEN.width, SCREEN.height));

    this.pool = [];
    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      // A poster on BOTH walls at every position. transparent:true with opacity 1 renders identically to opaque;
      // it lets distant posters fade out. [0] = left wall, [1] = right wall (positions are fixed per wall).
      const frames = [];
      const screens = [];
      for (const side of [-1, 1]) {
        const frame = new THREE.Mesh(frameGeo, this._material(new THREE.MeshStandardMaterial({ color: PALETTE.frame, metalness: 0.3, roughness: 0.5, transparent: true })));
        const screen = new THREE.Mesh(screenGeo, this._material(new THREE.MeshBasicMaterial({ map: this.textures[0], transparent: true })));
        const x = side * (w / 2 - SCREEN.frameInset);
        frame.position.set(x, SCREEN.y, 0);
        screen.position.set(x - side * SCREEN.planeInset, SCREEN.y, 0);
        screen.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        frames.push(frame);
        screens.push(screen);
      }
      group.add(new THREE.Mesh(decorWhite, whiteMat), new THREE.Mesh(decorSilver, silverMat), new THREE.Mesh(decorCyan, cyanMat), ...frames, ...screens);
      this.group.add(group);
      // `frame` / `screen` alias the right-wall poster for wall-agnostic checks (visibility and fade are shared by both walls).
      this.pool.push({ group, frames, screens, frame: frames[1], screen: screens[1], slot: Number.NaN, hasScreen: false, alpha: -1 });
    }
  }

  /** Attach slot content to a pool entry. Only ever called for slots outside the visible window. */
  _bind(seg, slot) {
    seg.slot = slot;
    seg.hasScreen = projectIndexForSlot(slot, this.projects.length, this.looping) >= 0;
    if (!seg.hasScreen) return; // visibility is decided in update() from hasScreen + distance
    for (const side of [-1, 1]) {
      const projectIndex = projectIndexForSlot(slot, this.projects.length, this.looping, side);
      const screen = seg.screens[side === -1 ? 0 : 1];
      screen.material.map = this.textures[projectIndex];
      screen.userData = { slot, projectIndex, side, project: this.projects[projectIndex] };
    }
  }

  /** Reposition the conveyor for the given travel. Allocation-free. */
  update(travel) {
    const { ring } = this;
    const first = firstSlot(ring, travel);
    for (let k = 0; k < ring.count; k++) {
      const slot = first + k;
      const seg = this.pool[poolIndex(slot, ring.count)];
      if (seg.slot !== slot) this._bind(seg, slot);
      seg.group.position.z = slotZ(slot, ring.spacing, travel);
      this._fade(seg, seg.hasScreen ? screenAlpha(slot * ring.spacing - travel, this.fade) : 0);
    }
  }

  _fade(seg, alpha) {
    if (seg.alpha === alpha) return;
    seg.alpha = alpha;
    const visible = alpha > 0;
    for (let i = 0; i < 2; i++) {
      seg.screens[i].visible = visible;
      seg.frames[i].visible = visible;
      if (visible) {
        seg.screens[i].material.opacity = alpha;
        seg.frames[i].material.opacity = alpha;
      }
    }
  }

  /** Nearest clickable poster (either wall) hit by the raycaster, or null. */
  pick(raycaster) {
    this.group.updateMatrixWorld(true);
    const targets = [];
    for (const seg of this.pool) if (seg.screen.visible && seg.alpha > 0.5) targets.push(...seg.screens); // faded-out posters are not clickable
    const hits = raycaster.intersectObjects(targets, false);
    if (!hits.length) return null;
    const { slot, projectIndex, side, project } = hits[0].object.userData;
    return { slot, projectIndex, side, project, point: hits[0].point };
  }

  /** The segment currently bound to `slot` (or undefined). */
  segmentForSlot(slot) {
    const seg = this.pool[mod(slot, this.ring.count)];
    return seg.slot === slot ? seg : undefined;
  }

  dispose() {
    this._ownedGeometries.forEach((g) => g.dispose());
    this._ownedMaterials.forEach((m) => m.dispose());
    this._textures.forEach((t) => t.dispose());
    this.group.removeFromParent();
  }
}
