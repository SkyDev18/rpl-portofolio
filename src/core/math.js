// Small, dependency-free math helpers shared by the corridor, rig and tests.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;

/** Positive modulo: mod(-1, 5) === 4. Needed for slots that go negative. */
export const mod = (n, m) => ((n % m) + m) % m;

/** Frame-rate independent exponential smoothing (replaces `dt * 4` style lerps). */
export const damp = (current, target, lambda, dt) =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));

/** 0 below edge0, 1 above edge1, smooth in between. */
export const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
