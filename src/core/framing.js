import { clamp } from './math.js';

/*
 * Camera-to-screen framing: FRONT-ON.
 *
 * The camera stays on the corridor axis. To face a wall screen head-on it travels until the screen is
 * exactly beside it (distance 0 along the corridor) and turns 90 degrees toward that wall, so the view
 * direction is perpendicular to the poster: no keystone, no inward-angled look. The corridor is 12 wide, so
 * the poster is ~5.8 units away - that distance cannot change without leaving the axis, so the size on screen
 * is tuned with `camera.zoom` (about 1.0 on first select, a slight 1.15 for details, smaller on portrait
 * phones so the whole poster fits). An off-axis view shift then places it exactly: centred on first select,
 * LEFT of centre next to the right-hand panel in details, or in the upper half above a bottom panel when stacked.
 *
 * Conventions
 *   side  : -1 = left wall, +1 = right wall
 *   yaw   : three.js camera.rotation.y (positive turns LEFT, toward -x)
 *   shift : how far the image content is translated, in NDC units (x: +right, y: +up)
 */

export const FRONT_YAW = Math.PI / 2;
/** Largest yaw the rig ever uses (kept as a name for tests / docs). */
export const MAX_YAW = FRONT_YAW;
export const EYE_Y = 2.35;

// Screen geometry shared with gallery/Corridor.js so framing always matches what is drawn.
export const SCREEN = Object.freeze({ width: 4.5, height: 3.15, y: 2.6, frameInset: 0.1, planeInset: 0.11 });

/** Lateral (x) distance from the corridor axis to the display plane. */
export const screenLateral = (corridorWidth) => corridorWidth / 2 - SCREEN.frameInset - SCREEN.planeInset;

const FIT_FULL = { minX: -0.92, maxX: 0.92, minY: -0.92, maxY: 0.92 };
const PRESETS = {
  // First selection: poster centred, no real zoom.
  select: {
    wide: { zoom: 1, target: { x: 0, y: null }, fit: FIT_FULL },
    stacked: { zoom: 1, target: { x: 0, y: null }, fit: { ...FIT_FULL, minX: -0.95, maxX: 0.95 } },
  },
  // Second selection: slight zoom; poster LEFT (panel on the right) or UPPER half (panel below when stacked).
  detail: {
    wide: { zoom: 1.15, target: { x: -0.5, y: null }, fit: { minX: -0.97, maxX: -0.06, minY: -0.92, maxY: 0.92 } },
    stacked: { zoom: 1, target: { x: 0, y: 0.45 }, fit: { minX: -0.95, maxX: 0.95, minY: 0.04, maxY: 0.96 } },
  },
};

const rad = (deg) => (deg * Math.PI) / 180;

/** Project a corridor point for a camera on the axis with the given yaw (no view shift). `tanV` already includes zoom. */
export function projectPoint({ x, y, forward, yaw, eyeY = EYE_Y, tanV, aspect }) {
  const z = -forward;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const xv = x * c - z * s;
  const zv = x * s + z * c;
  const depth = -zv;
  return { x: xv / depth / (tanV * aspect), y: (y - eyeY) / depth / tanV, depth };
}

/** Yaw that points the camera at a poster `rel` units ahead (used to keep it centred while flying in). */
export const trackYaw = (side, lateral, rel) => -side * Math.atan2(lateral, Math.max(rel, 0));

/**
 * @param {object} p
 * @param {'select'|'detail'} p.mode
 * @param {-1|1} p.side
 * @param {number} p.aspect   viewport width / height
 * @param {number} p.vfov     vertical field of view in degrees (zoom 1)
 * @param {boolean} p.stacked true on phones / portrait (panel below instead of right)
 * @param {number} p.lateral  screenLateral(corridorWidth)
 * @returns {{distance:number, yaw:number, shiftX:number, shiftY:number, zoom:number, fits:boolean}}
 */
export function solveFraming({ mode, side, aspect, vfov, stacked, lateral }) {
  const preset = PRESETS[mode][stacked ? 'stacked' : 'wide'];
  const tanBase = Math.tan(rad(vfov) / 2);
  const yaw = -side * FRONT_YAW;
  const x = side * lateral;
  let zoom = preset.zoom;
  let result;

  // Narrow viewports: zoom OUT in small steps until the whole poster fits its allotted region.
  for (let i = 0; i < 24; i++) {
    const tanV = tanBase / zoom;
    const centre = projectPoint({ x, y: SCREEN.y, forward: 0, yaw, tanV, aspect });
    const shiftX = preset.target.x - centre.x;
    const shiftY = preset.target.y === null ? 0 : preset.target.y - centre.y;
    const f = preset.fit;
    let fits = true;
    for (const dz of [-SCREEN.width / 2, SCREEN.width / 2]) {
      for (const dy of [-SCREEN.height / 2, SCREEN.height / 2]) {
        const c = projectPoint({ x, y: SCREEN.y + dy, forward: dz, yaw, tanV, aspect });
        fits = fits && c.x + shiftX >= f.minX && c.x + shiftX <= f.maxX && c.y + shiftY >= f.minY && c.y + shiftY <= f.maxY;
      }
    }
    result = { distance: 0, yaw, shiftX, shiftY, zoom, fits };
    if (fits) break;
    zoom = Math.max(0.5, zoom - 0.05);
  }
  result.yaw = clamp(result.yaw, -FRONT_YAW, FRONT_YAW);
  return result;
}

export const NEUTRAL_POSE = Object.freeze({ yaw: 0, shiftX: 0, shiftY: 0, zoom: 1 });
