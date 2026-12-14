// Media queries shared between JS and CSS. Keep STACKED_QUERY identical to the
// stacked-layout @media rule in styles.css (approved decision #5).

export const STACKED_QUERY = '(max-width: 767px), (orientation: portrait)';
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
export const COARSE_POINTER_QUERY = '(pointer: coarse)';

const mq = (q) => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(q) : null);

export const isStacked = () => !!mq(STACKED_QUERY)?.matches;
export const prefersReducedMotion = () => !!mq(REDUCED_MOTION_QUERY)?.matches;
export const hasCoarsePointer = () => !!mq(COARSE_POINTER_QUERY)?.matches;

/** Subscribe to a media query; returns an unsubscribe function. */
export function watchQuery(query, callback) {
  const m = mq(query);
  if (!m) return () => {};
  const handler = () => callback(m.matches);
  m.addEventListener?.('change', handler);
  return () => m.removeEventListener?.('change', handler);
}
