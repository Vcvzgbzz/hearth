// The requests strip: a bar keeps its key and its place from one update to the next, and the strip slides as one.
import assert from "node:assert/strict";
import { strip, WINDOW_MS } from "../src/console/strip.js";

const W = 1000, H = 48;
const calls = [
  { t: 100_000, ms: 500, ok: true },
  { t: 100_000, ms: 500, ok: true },
  { t: 160_000, ms: 4000, ok: false },
  { t: 400_000, ms: 1000, ok: true },
];
const base = 0;
const a = strip(calls, 500_000, base, W, H);

// what is in the window, and where: a bar's place on the page is its own x less the slide
assert.equal(a.bars.length, 4);
assert.equal(a.failed, 1);
const page = (s: typeof a, i: number) => s.bars[i]!.x - s.slide;
assert.ok(Math.abs(page(a, 3) - ((400_000 - (500_000 - WINDOW_MS)) / WINDOW_MS) * W) < 1e-6);
// the longest call is the tallest bar, and none is shorter than 4
assert.equal(a.bars[2]!.h, H - 4);
assert.ok(a.bars.every((b) => b.h >= 4 && b.h <= H - 4));
// two calls that ended in the same millisecond are two bars
assert.equal(new Set(a.bars.map((b) => b.key)).size, 4);

// a second later, with one more call: every bar that was there is the same bar in the same place, and only the slide differs
const later = strip([...calls, { t: 500_500, ms: 800, ok: true }], 501_000, base, W, H);
for (const b of a.bars) assert.deepEqual(later.bars.find((x) => x.key === b.key), b);
assert.equal(later.bars.length, 5);
assert.ok(later.slide > a.slide);
assert.ok(Math.abs((later.slide - a.slide) - (1000 / WINDOW_MS) * W) < 1e-6);

// a call that has left the window is gone, and the others are still where they were
const gone = strip(calls, 100_000 + WINDOW_MS + 1, base, W, H);
assert.deepEqual(gone.bars.map((b) => b.key), a.bars.slice(2).map((b) => b.key));
assert.deepEqual(gone.bars[1], a.bars[3]);

// a longer call than any before makes the others shorter: the heights are against the longest in the window
const tall = strip([...calls, { t: 450_000, ms: 16_000, ok: true }], 500_000, base, W, H);
assert.ok(tall.bars[2]!.h < a.bars[2]!.h);

// nothing yet
assert.deepEqual(strip([], 500_000, base, W, H), { slide: a.slide, bars: [], failed: 0 });

console.log("strip: ok");
