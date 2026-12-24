/**
 * The smoke's cells: one is a whole number of the screen's pixels, so at most
 * zoom levels it is not quite its nominal size, and a click is counted in cells
 * as they are drawn.
 */
import assert from "node:assert/strict";

import { CELL_H, CELL_W, cellAt, cellSize } from "../src/console/grid.js";

// --- a click in the middle of a drawn cell is in that cell, at any pixel ratio -------
for (const ratio of [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 3]) {
  const size = cellSize(ratio);
  assert.ok(Number.isInteger(size.cw) && Number.isInteger(size.ch), `whole pixels at ${ratio}`);
  assert.ok(size.dpr <= 2, "drawn at no more than twice the page's pixels");
  for (const [col, row] of [[0, 0], [7, 3], [149, 70]] as const) {
    // Where the cell is on the page: its pixels on the canvas, at the ratio the canvas is drawn at.
    const x = ((col + 0.5) * size.cw) / size.dpr, y = ((row + 0.5) * size.ch) / size.dpr;
    const [c, r] = cellAt(x, y, size);
    assert.ok(Math.abs(c - (col + 0.5)) < 1e-9 && Math.abs(r - (row + 0.5)) < 1e-9, `${col},${row} at ${ratio}: got ${c},${r}`);
  }
}

// --- the nominal size at a whole ratio, not at a fractional one ------------------------
{
  assert.deepEqual(cellAt(CELL_W * 10, CELL_H * 10, cellSize(1)), [10, 10]);
  assert.ok(cellAt(1200, 0, cellSize(0.8))[0] > 1200 / CELL_W + 5, "at 80% a cell is drawn narrower, so a page holds more of them");
}

console.log("grid: ok");
