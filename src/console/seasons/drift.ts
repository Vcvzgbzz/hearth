/**
 * Snow over the map: flakes that fall through the view, settle as a low uneven
 * cap on the top edge of whatever stands in their way, melt off what is busy,
 * and are shed by what moves. All in the map's own units, so the picture can
 * be panned and zoomed under it. Pure: the caller supplies the time and the
 * chance, so it can be tested without a browser.
 */

import { CELL_H, CELL_W, type Box, type Rect, type View } from "./mapView.js";

export { CELL_H, CELL_W, type Rect, type View } from "./mapView.js";

/** The most a cap's column, one cell wide, holds. */
export const CAP_MAX = 3;

/** `v` is its fall in units a second, `sway` where it is in its waver, `small` a far-off one; `from` is the rect it was shed by. */
export type Flake = { x: number; y: number; v: number; sway: number; small: boolean; from?: string };
/** `caps` is each rect's columns, `at` where each rect was last taken to stand. */
export type Field = { flakes: Flake[]; caps: Map<string, number[]>; at: Map<string, { x: number; y: number }>; seeded: boolean };

const CEILING = 260;
/** The chance that a flake meeting a top edge stays there; the rest fall on behind, to what is below. */
const SETTLE = 0.3;
/** How far past the ceiling shed snow may take the count. */
const SPILL = 100;
const SWAY = 5;
/** How far above its card's edge a cap reaches, in units. */
const CAP_TALL = 5;
/** Steps a busy card's column loses each second, on average. */
const MELT = 1;

export function emptyField(): Field {
  return { flakes: [], caps: new Map(), at: new Map(), seeded: false };
}

/** How many flakes a view carries: by its area, never past a ceiling. */
export function wanted(w: number, h: number): number {
  const n = Math.floor((w * h) / 7000);
  return Number.isFinite(n) && w > 0 && h > 0 ? Math.min(CEILING, n) : 0;
}

/** Where a flake is across the view at `t`: it wavers about its own line. */
export function xOf(f: Flake, t: number): number {
  return f.x + Math.sin(t * 0.8 + f.sway) * SWAY;
}

const columns = (r: Rect) => Math.max(0, Math.floor(r.w / CELL_W));

/** One flake onto column `col`, sliding to a lower neighbour first. False when there is no room for it. */
function land(cap: number[], col: number, rand: () => number): boolean {
  let c = col;
  for (let i = 0; i < cap.length; i++) {
    const here = cap[c]!, left = cap[c - 1] ?? here, right = cap[c + 1] ?? here;
    if (here <= left && here <= right) break;
    c += left < here && right < here ? (rand() < 0.5 ? -1 : 1) : left < here ? -1 : 1;
  }
  if (cap[c]! >= CAP_MAX) return false;
  cap[c]!++;
  return true;
}

const inside = (x: number, y: number, r: Box) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

function fresh(rand: () => number): Pick<Flake, "v" | "sway" | "small"> {
  return { v: 22 + 26 * rand(), sway: rand() * 6.283, small: rand() < 0.5 };
}

/**
 * One step of `dt` seconds, held to a tenth. A flake that meets an idle rect's top edge may settle there;
 * the rest fall on behind it. A rect that has moved, or changed its columns, sheds its cap as flakes that
 * do not settle on it again; a busy one melts its own. The view is then topped up with flakes.
 */
export function step(field: Field, rects: readonly Rect[], view: View, dt: number, t: number, rand: () => number): void {
  const d = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
  const live = new Set<string>();
  for (const r of rects) {
    live.add(r.key);
    const was = field.at.get(r.key), cap = field.caps.get(r.key);
    const shed = was && (Math.abs(was.x - r.x) > 0.5 || Math.abs(was.y - r.y) > 0.5 || (cap && cap.length !== columns(r)));
    if (shed && cap) {
      cap.forEach((n, col) => {
        for (let k = 0; k < n && field.flakes.length < CEILING + SPILL; k++) {
          field.flakes.push({ x: was.x + (col + 0.5) * CELL_W, y: was.y - CELL_H / 2 - k * 3, ...fresh(rand), sway: 0, from: r.key });
        }
      });
      field.caps.delete(r.key);
    }
    // Only then is its place taken anew, so that a slow drag adds up to a move.
    if (!was || shed) field.at.set(r.key, { x: r.x, y: r.y });
    const now = field.caps.get(r.key);
    if (r.busy && now) for (let c = 0; c < now.length; c++) if (now[c]! > 0 && rand() < d * MELT) now[c]!--;
  }
  for (const key of field.at.keys()) if (!live.has(key)) { field.at.delete(key); field.caps.delete(key); }

  const bottom = view.y + view.h;
  let fromTop = 0;
  const kept: Flake[] = [];
  for (const f of field.flakes) {
    const y0 = f.y, y1 = y0 + f.v * d, x = xOf(f, t);
    let settled = false;
    for (const r of rects) {
      if (x < r.x || x >= r.x + r.w || !(y0 < r.y && y1 >= r.y)) continue;
      const n = columns(r);
      if (r.busy || n === 0 || f.from === r.key || rand() >= SETTLE) continue;
      let cap = field.caps.get(r.key);
      if (!cap) { cap = new Array<number>(n).fill(0); field.caps.set(r.key, cap); }
      if (land(cap, Math.min(n - 1, Math.floor((x - r.x) / CELL_W)), rand)) { settled = true; break; }
    }
    if (settled) { fromTop++; continue; }
    // Only a flake that fell out of the view comes back at its top; one the view moved away from is replaced anywhere.
    if (y1 > bottom) { if (y0 <= bottom) fromTop++; continue; }
    if (x < view.x - 40 || x > view.x + view.w + 40 || y1 < view.y - 60) continue;
    f.y = y1;
    kept.push(f);
  }
  field.flakes = kept;

  const want = wanted(view.w, view.h);
  while (field.flakes.length < want) {
    let x = view.x + rand() * view.w, y = view.y - rand() * CELL_H;
    if (!field.seeded || fromTop <= 0) {
      // Anywhere in the view that is not on a card; failing that, the top edge.
      for (let tries = 0; tries < 4; tries++) {
        const px = view.x + rand() * view.w, py = view.y + rand() * view.h;
        if (!rects.some((r) => inside(px, py, r))) { x = px; y = py; break; }
      }
    } else fromTop--;
    field.flakes.push({ x, y, ...fresh(rand) });
  }
  field.seeded = true;
}

/** Whether a flake is behind one of `boxes` at `t`, and so not to be drawn. */
export function hidden(f: Flake, t: number, boxes: readonly Box[]): boolean {
  const x = xOf(f, t);
  return boxes.some((r) => inside(x, f.y, r));
}

/** Where a column of a cap has its middle: the columns stand in the middle of the rect's width. */
export function columnAt(r: Box, n: number, col: number): number {
  return r.x + (r.w - n * CELL_W) / 2 + (col + 0.5) * CELL_W;
}

/** Which of a rect's `n` columns stand clear: a card that lies across its top edge is in front of the cap there. */
export function bareColumns(r: Box, n: number, boxes: readonly Box[]): boolean[] {
  const over = boxes.filter((b) => b.y < r.y && b.y + b.h > r.y - CAP_TALL && b.x < r.x + r.w && b.x + b.w > r.x);
  return Array.from({ length: n }, (_, col) => {
    const x = columnAt(r, n, col);
    return !over.some((b) => b.x < x + CELL_W / 2 && b.x + b.w > x - CELL_W / 2);
  });
}

/** A cap for a rect while nothing falls: low, uneven, and the same every time for the same key. */
export function stillCap(key: string, w: number): number[] {
  const n = Math.max(0, Math.floor(w / CELL_W));
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
  const out: number[] = [];
  let level = 1;
  for (let i = 0; i < n; i++) {
    h = (h ^ (h << 13)) >>> 0; h = (h ^ (h >>> 17)) >>> 0; h = (h ^ (h << 5)) >>> 0;
    out.push(level);
    level = Math.max(0, Math.min(CAP_MAX - 1, level + (h % 3) - 1));
  }
  return out;
}
