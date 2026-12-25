/**
 * Places in the smoke that a click can claim, for a holiday that hides things
 * there. The holiday says where they are; the page remembers which have been
 * claimed and when, for as long as it is open, so one that is claimed stays
 * claimed whatever else the fire does. Pure, so it can be tested without a
 * browser.
 */

/** A place, in cells, and how near a click must land to claim it. */
export type Spot = { x: number; y: number; r: number };

/** The most spots a holiday may have. */
export const SPOTS = 8;

/** The unclaimed spot nearest a click at (x, y), of those it reaches, or -1. `taken[i]` is when spot i was claimed. */
export function claim(spots: readonly Spot[], taken: readonly (number | undefined)[], x: number, y: number): number {
  let best = -1, least = Infinity;
  spots.slice(0, SPOTS).forEach((s, i) => {
    const d = Math.hypot(s.x - x, s.y - y);
    if (taken[i] === undefined && d <= s.r && d < least) { best = i; least = d; }
  });
  return best;
}

/**
 * What the shader is handed: for each of eight spots, (x, y, when it was claimed or -1, 1 if it is
 * there). `still`: time is held under reduced motion, so one that is claimed was claimed long ago, at 0.
 */
export function spotUniform(spots: readonly Spot[], taken: readonly (number | undefined)[], still = false): Float32Array {
  const out = new Float32Array(SPOTS * 4);
  spots.slice(0, SPOTS).forEach((s, i) => {
    const at = taken[i];
    out.set([s.x, s.y, at === undefined ? -1 : still ? 0 : at, 1], i * 4);
  });
  return out;
}
