import { clamp } from './math.js';

/*
 * Duplicate-free visibility for a looping gallery.
 *
 * With N projects the same project repeats every N * spacing units. If the visible stretch of
 * corridor is longer than that, two copies are on screen at once. We prevent that with three
 * coordinated adjustments (infinite movement and the YAML project list are untouched):
 *
 *  1. SPACING   - raised (never lowered) when there are few projects, so the repeat period is long.
 *  2. VISIBILITY- screens are only shown within [-BEHIND, screenRange] of the camera along the
 *                 corridor, fading out smoothly at both ends (over the last FADE_FRACTION ahead). screenRange + BEHIND < N * spacing,
 *                 so at most N screens (all different projects on a given wall) can be visible at the same time.
 *  3. FOG       - pulled in to just past screenRange, so the empty far corridor fades out naturally
 *                 and the recycling window (core/loop.js) gets smaller.
 */
export const VIS = Object.freeze({
  FOG_FAR_MAX: 100, // original look
  FOG_FAR_MIN: 50,
  FOG_NEAR_RATIO: 0.25, // original: near 25 / far 100
  TARGET_RANGE: 60, // how far ahead we would like screens to be visible
  MAX_SPACING: 30, // spacing is never auto-raised above this (a larger YAML value is respected)
  BEHIND: 9, // screens are fully faded out this far behind the camera...
  BEHIND_FADE_START: 4, // ...starting to fade here (continuous, so nothing can pop even when facing a wall)
  FADE_FRACTION: 0.35,
});

export function planVisibility({ projectCount, spacing, looping }) {
  if (!looping) {
    // A finite gallery never repeats anything: keep the original look.
    return { spacing, fogNear: 25, fogFar: VIS.FOG_FAR_MAX, screenRange: Infinity, fadeStart: Infinity };
  }
  let s = spacing;
  const needed = Math.ceil((VIS.TARGET_RANGE + VIS.BEHIND + 0.5) / projectCount);
  if (needed > s) s = Math.min(needed, Math.max(VIS.MAX_SPACING, spacing));
  const screenRange = Math.min(VIS.FOG_FAR_MAX, projectCount * s - VIS.BEHIND - 0.5);
  const fogFar = clamp(screenRange + 15, VIS.FOG_FAR_MIN, VIS.FOG_FAR_MAX);
  return {
    spacing: s,
    fogNear: fogFar * VIS.FOG_NEAR_RATIO,
    fogFar,
    screenRange,
    fadeStart: screenRange * (1 - VIS.FADE_FRACTION),
  };
}

/** Opacity of a screen whose centre is `rel` units ahead of the camera (negative = behind). */
export function screenAlpha(rel, { fadeStart, screenRange }) {
  if (rel <= -VIS.BEHIND) return 0;
  if (rel < -VIS.BEHIND_FADE_START) return (rel + VIS.BEHIND) / (VIS.BEHIND - VIS.BEHIND_FADE_START);
  if (rel <= fadeStart) return 1;
  if (rel >= screenRange) return 0;
  return 1 - (rel - fadeStart) / (screenRange - fadeStart);
}
