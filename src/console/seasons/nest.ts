/**
 * Where Easter hides its eggs in the smoke: three to five of them low by the
 * coals, on the day only, each in its own share of the width. The node's seed
 * decides, and egg i is the same egg whatever the smoke's size; a smoke too
 * narrow for all of them has the first few. Pure, so it can be tested without
 * a browser.
 */
import { lotOf } from "./lot.js";
import type { Spot } from "./spots.js";

/** An egg's picture, in cells. */
export const NEST_W = 5, NEST_H = 4;
/** An egg and the space beside it. */
const ROOM = 7;
/** Rows kept free at the bottom, where a hint floats over the sidebar's smoke. */
const FLOOR = 3;
/** From the middle of an egg to its corners, so a click anywhere on it lands; and short of any egg a column or more away. */
const REACH = 3.3;

/** The eggs of a smoke of `cols` by `rows` cells, each by its middle. The middle less half its size is a whole cell. */
export function nest(seed: readonly number[], cols: number, rows: number, day: boolean): Spot[] {
  const low = rows - FLOOR - NEST_H;
  if (!day || cols < NEST_W || low < Math.ceil(rows / 2)) return [];
  const lot = (i: number, what: string) => lotOf(`${what}${i}:${seed.join()}`);
  const count = Math.min(3 + Math.floor(lot(0, "count") * 3), Math.max(1, Math.floor(cols / ROOM)));
  const share = cols / count, to = Math.min(low, Math.floor(rows * 0.88));
  // A short smoke still leaves them a few rows to differ by.
  const from = Math.max(Math.ceil(rows / 2), Math.min(to - 4, Math.floor(rows * 0.79)));
  const out: Spot[] = [];
  let before = { left: -NEST_W - 1, top: -Infinity };
  for (let i = 0; i < count; i++) {
    // At least a free column between two, so that no click on one reaches the other.
    const left = Math.max(before.left + NEST_W + 1, Math.floor(share * i + lot(i, "x") * (share - NEST_W)));
    let top = from + Math.floor(lot(i, "y") * (to - from + 1));
    // Two close together do not lie in a row, where there is height for it.
    if (left - before.left < 2 * ROOM && Math.abs(top - before.top) < 2) top = before.top + 3 <= to ? before.top + 3 : Math.max(from, before.top - 3);
    before = { left, top };
    out.push({ x: left + NEST_W / 2, y: top + NEST_H / 2, r: REACH });
  }
  return out;
}
