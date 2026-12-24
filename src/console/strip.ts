/**
 * The strip of recent requests in the header: where each bar stands. A bar is placed by when its
 * request ended, against a fixed moment, so it stays where it is from one update to the next and
 * the strip is slid as a whole; placing each against the present moves every bar on every update.
 */

export const WINDOW_MS = 10 * 60_000;

export type Bar = { key: string; x: number; h: number; ok: boolean };

/**
 * The bars for the calls that ended in the window before `now`, in a strip `W` wide and `H` high.
 * A bar's `x` is against `base`; `slide` is where the window's left edge is, to take off as one shift.
 */
export function strip(calls: readonly { t: number; ms: number; ok: boolean }[], now: number, base: number, W: number, H: number): { slide: number; bars: Bar[]; failed: number } {
  const x = (t: number) => ((t - base) / WINDOW_MS) * W;
  const recent = calls.filter((c) => c.t > now - WINDOW_MS);
  const longest = Math.max(1000, ...recent.map((c) => c.ms));
  // Calls that ended in the same millisecond are told apart by their order.
  const met = new Map<number, number>();
  const bars = recent.map((c) => {
    const nth = met.get(c.t) ?? 0;
    met.set(c.t, nth + 1);
    return { key: `${c.t}:${nth}`, x: x(c.t), h: 4 + Math.sqrt(c.ms / longest) * (H - 8), ok: c.ok };
  });
  return { slide: x(now - WINDOW_MS), bars, failed: recent.filter((c) => !c.ok).length };
}
