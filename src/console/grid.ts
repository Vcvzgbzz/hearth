/**
 * The character grid the smoke is drawn in, and what a holiday lays over the
 * Topology map with it. Pure, so it can be tested without a browser.
 */

/** A cell on the page, in its pixels, as near as the screen allows. */
export const CELL_W = 8, CELL_H = 14;

/** `dpr` is the canvas's pixels to one of the page's, `cw` and `ch` a cell's size in the canvas's. */
export type CellSize = { dpr: number; cw: number; ch: number };

/** A cell for a screen's pixel ratio: whole pixels, so its size on the page is `cw / dpr` by `ch / dpr`, not quite CELL_W by CELL_H. */
export function cellSize(ratio: number): CellSize {
  const dpr = Math.min(ratio || 1, 2);
  return { dpr, cw: Math.max(1, Math.round(CELL_W * dpr)), ch: Math.max(1, Math.round(CELL_H * dpr)) };
}

/** Where a point is in cells as they are drawn, from its place in the page's pixels off the grid's corner. */
export function cellAt(x: number, y: number, { dpr, cw, ch }: CellSize): [number, number] {
  return [(x * dpr) / cw, (y * dpr) / ch];
}
