/**
 * The strip of recent requests over the Topology map, as counts: the window is cut into columns whose
 * edges are whole multiples of a column's length, so a request stays in its column as the strip slides.
 */
import type { Call } from "../observe/uidata.js";

export const WINDOW_MS = 10 * 60_000;

export interface Columns {
  /** One column's length in ms, and the moment the last one ends. */
  each: number;
  end: number;
  /** By column: requests that finished in it, how many of those failed, how many were running through it on average, and how many were waiting. */
  done: number[];
  failed: number[];
  running: number[];
  waiting: number[];
}

/** The last `span` ms before `now` as `cols` columns. `depth` is readings of the queue, oldest first; each holds until the next. */
export function columns(calls: readonly Pick<Call, "t" | "ms" | "ok">[], depth: readonly { t: number; queued: number }[], now: number, span: number, cols: number): Columns {
  const each = span / cols, last = Math.ceil(now / each), start = (last - cols) * each;
  const zero = () => new Array<number>(cols).fill(0);
  const done = zero(), failed = zero(), running = zero(), waiting = zero();
  for (const c of calls) {
    const at = Math.floor((c.t - start) / each);
    if (at >= 0 && at < cols) { done[at]!++; if (!c.ok) failed[at]!++; }
    for (let i = Math.max(0, Math.floor((c.t - c.ms - start) / each)); i <= Math.min(cols - 1, at); i++) {
      running[i]! += Math.max(0, Math.min(c.t - start, (i + 1) * each) - Math.max(c.t - c.ms - start, i * each)) / each;
    }
  }
  let s = 0;
  for (let i = 0; i < cols; i++) {
    const until = start + (i + 1) * each;
    while (s + 1 < depth.length && depth[s + 1]!.t <= until) s++;
    if (depth[s] && depth[s]!.t <= until) waiting[i] = depth[s]!.queued;
  }
  return { each, end: last * each, done, failed, running, waiting };
}

/** What happened in one stretch of the strip, for its readout: the most waiting at any moment, and the slowest request that finished. */
export function moment<C extends Pick<Call, "t" | "ms" | "ok">>(calls: readonly C[], depth: readonly { t: number; queued: number }[], [from, to]: [number, number]): { done: number; failed: number; waiting: number; slowest: C | null } {
  const seen = calls.filter((c) => c.t >= from && c.t < to);
  const before = depth.filter((h) => h.t < from).at(-1)?.queued ?? 0;
  return {
    done: seen.length,
    failed: seen.filter((c) => !c.ok).length,
    waiting: Math.max(before, ...depth.filter((h) => h.t >= from && h.t < to).map((h) => h.queued)),
    slowest: seen.reduce<C | null>((a, c) => (a && a.ms >= c.ms ? a : c), null),
  };
}
