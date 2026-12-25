/**
 * Where things are on the Topology map, in the map's own units: what a holiday
 * can land things on, what it only keeps clear of, and the part of the map on
 * screen. Pure, so it can be tested without a browser.
 */
export { CELL_H, CELL_W } from "../grid.js";

export type Box = { x: number; y: number; w: number; h: number };
/** Something a thing can land on: a card or a chip. `key` is its own for as long as it is drawn. */
export type Rect = Box & { key: string; busy: boolean };
/** The part of the map on screen. */
export type View = Box;
/** How the map is panned, in the page's pixels, and zoomed. */
export type Lens = { x: number; y: number; zoom: number };

/** A box with `by` units more on every side: what is drawn by its middle keeps clear of a box by half its own size. */
export function around({ x, y, w, h }: Box, by: number): Box {
  return { x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by };
}

/** What is marked on the map: which node it is in, and where in it. `busy` is null for text that nothing lands on. */
export type Mark = { node: string; key: string; part: Box; busy: boolean | null };

/** What of the map shows in a pane of `w` by `h` of the page's pixels. */
export function viewOf({ x, y, zoom }: Lens, w: number, h: number): View {
  return { x: -x / zoom || 0, y: -y / zoom || 0, w: w / zoom, h: h / zoom };
}

type OnScreen = { left: number; top: number; width: number; height: number };

/** The box around the parts of a title that show, none of it past `room`; null when nothing does. */
export function drawnIn(parts: readonly OnScreen[], room: OnScreen): OnScreen | null {
  const seen = parts.filter((p) => p.width > 0 && p.height > 0);
  const left = Math.max(room.left, Math.min(...seen.map((p) => p.left))), top = Math.max(room.top, Math.min(...seen.map((p) => p.top)));
  const right = Math.min(room.left + room.width, Math.max(...seen.map((p) => p.left + p.width)));
  const bottom = Math.min(room.top + room.height, Math.max(...seen.map((p) => p.top + p.height)));
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

/**
 * Where an element is in its node, from both as they are on screen. To a hundredth of a unit: zoomed
 * out and back a width is a hair off, and a card must stay the same number of columns wide.
 */
export function within(el: OnScreen, node: OnScreen, zoom: number): Box {
  const units = (px: number) => Math.round((px / zoom) * 100) / 100 || 0;
  return { x: units(el.left - node.left), y: units(el.top - node.top), w: units(el.width), h: units(el.height) };
}

/** Where everything marked stands, given where each node does now; what is in a node that is gone is left out. */
export function placed(marks: readonly Mark[], at: (node: string) => { x: number; y: number } | undefined): { rects: Rect[]; covers: Box[] } {
  const rects: Rect[] = [], covers: Box[] = [];
  for (const { node, key, part, busy } of marks) {
    const o = at(node);
    if (!o) continue;
    const box = { x: o.x + part.x, y: o.y + part.y, w: part.w, h: part.h };
    if (busy === null) covers.push(box); else rects.push({ key, ...box, busy });
  }
  return { rects, covers };
}
