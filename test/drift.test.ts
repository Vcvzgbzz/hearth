/**
 * Snow on the map: a flake that meets the top edge of a card settles there, a
 * cap stays low and uneven, a busy card melts its own, and nothing is kept for
 * a card that has moved or gone.
 */
import assert from "node:assert/strict";

import { bareColumns, CAP_MAX, emptyField, hidden, step, stillCap, wanted, xOf, type Field, type Flake } from "../src/console/seasons/drift.js";
import { CELL_H, CELL_W, type Rect } from "../src/console/seasons/mapView.js";

// A view too small to be topped up, so only the flakes a test puts in are there.
const view = { x: 0, y: 0, w: 80, h: 80 };
const card = (over: Partial<Rect> = {}): Rect => ({ key: "a", x: 16, y: 40, w: 40, h: 20, busy: false, ...over });
const flake = (x: number, y: number, v = 20): Flake => ({ x, y, v, sway: 0, small: false });
// A chance that repeats, so a long run is the same every time.
const lcg = () => { let n = 7; return () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648); };
const never = () => 0.999;
const always = () => 0;
/** A field that has already met `rects` where they stand. */
const fieldWith = (rects: Rect[], flakes: Flake[] = []): Field => {
  const f = emptyField();
  step(f, rects, view, 0, 0, never);
  f.flakes.push(...flakes);
  return f;
};
const cap = (f: Field, key = "a") => f.caps.get(key) ?? [];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// --- a flake that meets a card's top edge may settle in its column -------------------
{
  const f = fieldWith([card()], [flake(16 + CELL_W * 2 + 1, 39)]);
  step(f, [card()], view, 0.1, 0, always);
  assert.deepEqual(cap(f), [0, 0, 1, 0, 0], "it is on the third column");
  assert.equal(f.flakes.length, 0, "and no longer falling");
}

// --- one that does not settle falls on behind the card, unseen, and can settle below --
{
  const upper = card(), lower = card({ key: "b", y: 64, h: 10 });
  const f = fieldWith([upper, lower], [flake(33, 39)]);
  step(f, [upper, lower], view, 0.1, 0, never);
  assert.equal(sum(cap(f)), 0, "it did not settle on the first");
  assert.equal(f.flakes.length, 1, "it is still falling");
  assert.equal(hidden(f.flakes[0]!, 0, [upper, lower]), true, "behind the card, so not drawn");
  assert.equal(hidden(flake(8, 45), 0, [upper, lower]), false, "one beside the card is drawn");
  for (let i = 0; i < 12; i++) step(f, [upper, lower], view, 0.1, 0, always);
  assert.equal(sum(cap(f, "b")), 1, "the card below caught it");
}

// --- a flake beside the card falls past it -------------------------------------------
{
  const f = fieldWith([card()], [flake(8, 39)]);
  step(f, [card()], view, 0.1, 0, always);
  assert.equal(sum(cap(f)), 0);
  assert.equal(f.flakes.length, 1);
}

// --- a cap never stands higher than CAP_MAX ------------------------------------------
{
  const f = fieldWith([card()]);
  for (let i = 0; i < 200; i++) {
    f.flakes.push(flake(16 + (i % 5) * CELL_W + 1, 39));
    step(f, [card()], view, 0.1, 0, always);
  }
  assert.deepEqual(cap(f), [CAP_MAX, CAP_MAX, CAP_MAX, CAP_MAX, CAP_MAX]);
}

// --- a column stands at most one above its lower neighbour: the flake slides down ----
{
  const f = fieldWith([card()]);
  for (let i = 0; i < 4; i++) {
    f.flakes.push(flake(16 + CELL_W * 2 + 1, 39));
    step(f, [card()], view, 0.1, 0, always);
  }
  const c = cap(f);
  assert.equal(sum(c), 4, "all four settled");
  for (let i = 1; i < c.length; i++) assert.ok(Math.abs(c[i]! - c[i - 1]!) <= 1, `a step of more than one at ${i}: ${c}`);
}

// --- a busy card takes no snow and melts what it has ---------------------------------
{
  const f = fieldWith([card()], [flake(17, 39), flake(25, 39)]);
  step(f, [card()], view, 0.1, 0, always);
  assert.equal(sum(cap(f)), 2);
  const busy = card({ busy: true });
  f.flakes.push(flake(33, 39));
  for (let i = 0; i < CAP_MAX + 1; i++) step(f, [busy], view, 0.1, 0, always);
  assert.equal(sum(cap(f)), 0, "melted, and the flake that reached it did not settle");
  assert.equal(f.flakes.length, 1, "it fell on behind");
}

// --- it melts at a pace of its own, whatever the frame rate ---------------------------
for (const fps of [10, 30, 60]) {
  const long = card({ w: CELL_W * 3000, busy: true }), f = fieldWith([long]);
  f.caps.set("a", new Array<number>(3000).fill(1));
  const rand = lcg();
  for (let i = 0; i < fps; i++) step(f, [long], view, 1 / fps, 0, rand);
  const left = sum(cap(f)) / 3000;
  assert.ok(left > 0.3 && left < 0.43, `about a third of the columns are left after a second at ${fps} frames, got ${left}`);
}

// --- a card that moves sheds its snow, and the snow does not land back on it ---------
{
  const f = fieldWith([card()], [flake(17, 39), flake(25, 39)]);
  step(f, [card()], view, 0.1, 0, always);
  const nudged = card({ x: 22 });
  step(f, [nudged], view, 0, 0, always);
  assert.equal(sum(cap(f)), 0, "the cap is off");
  assert.deepEqual(f.flakes.map((x) => [x.x, x.y, x.sway]), [[20, 40 - CELL_H / 2, 0], [28, 40 - CELL_H / 2, 0]], "and falling from where it was");
  for (let i = 0; i < 10; i++) step(f, [nudged], view, 0.1, 0, always);
  assert.equal(sum(cap(f)), 0, "a nudge does not put it straight back");
}

// --- however it moves: up or down, a little at a time, or its edge drawn in ------------
for (const [how, moves] of [
  ["straight down", [card({ y: 46 })]],
  ["straight up", [card({ y: 34 })]],
  ["a little each frame", Array.from({ length: 6 }, (_, i) => card({ x: 16 + (i + 1) * 0.3 }))],
  ["wider by a column", [card({ w: 48 })]],
  ["narrower by a column", [card({ w: 32 })]],
] as const) {
  const f = fieldWith([card()], [flake(17, 39), flake(25, 39)]);
  step(f, [card()], view, 0.1, 0, always);
  assert.equal(sum(cap(f)), 2);
  for (const r of moves) step(f, [r], view, 0, 0, always);
  assert.equal(sum(cap(f)), 0, `${how}: the cap is off`);
  assert.equal(f.flakes.length, 2, `${how}: and falling, none of it lost`);
}
{
  const f = fieldWith([card()], [flake(17, 39)]);
  step(f, [card()], view, 0.1, 0, always);
  for (let i = 0; i < 50; i++) step(f, [card({ x: 16 + (i % 2) * 0.2, w: 40.3 })], view, 0, 0, always);
  assert.equal(sum(cap(f)), 1, "a card that only trembles keeps it");
}

// --- a flake lands, and is hidden, where it is drawn, not on the line it wavers about ----
{
  const right: Flake = { ...flake(13, 39), sway: Math.PI / 2 }, past: Flake = { ...flake(53, 39), sway: Math.PI / 2 };
  assert.ok(xOf(right, 0) > 16 && xOf(past, 0) > 56, "one wavers onto the card, one off it");
  const f = fieldWith([card()], [{ ...right }, { ...past }]);
  step(f, [card()], view, 0.1, 0, always);
  assert.deepEqual(cap(f), [1, 0, 0, 0, 0], "the one drawn over the card landed");
  assert.equal(f.flakes.length, 1, "the one drawn beside it fell past");
  assert.equal(hidden({ ...right, y: 45 }, 0, [card()]), true);
  assert.equal(hidden({ ...past, y: 45 }, 0, [card()]), false);
}

// --- text that nothing lands on hides a flake all the same ---------------------------------
{
  const title = { x: 0, y: 10, w: 80, h: 12 };
  assert.equal(hidden(flake(30, 15), 0, [title]), true);
  const f = fieldWith([], [flake(30, 9)]);
  step(f, [], view, 0.1, 0, always);
  assert.equal(f.flakes.length, 1, "and it falls on through");
}

// --- a cap is not drawn over a card that lies across its edge ---------------------------------
{
  const low = card(), across = card({ key: "b", x: 24, y: 20, w: 18, h: 30 });
  const all = (r: Rect, boxes: Rect[]) => bareColumns(r, 5, boxes);
  assert.deepEqual(all(low, [low]), [true, true, true, true, true], "its own box does not count");
  assert.deepEqual(all(low, [low, across]), [true, false, false, false, true], "the columns the other card reaches into");
  assert.deepEqual(all(low, [low, card({ key: "b", y: 14 })]), [true, true, true, true, true], "nor does one that stands clear above it");
  assert.deepEqual(all(low, [low, card({ key: "b", y: 45 })]), [true, true, true, true, true], "or that starts below its edge");
}

// --- nothing is kept for a card that has gone ----------------------------------------
{
  const f = fieldWith([card()], [flake(17, 39)]);
  step(f, [card()], view, 0.1, 0, always);
  step(f, [], view, 0.1, 0, always);
  assert.equal(f.caps.has("a"), false);
  assert.equal(f.at.has("a"), false);
}

// --- a flake below the view is dropped -----------------------------------------------
{
  const f = fieldWith([card()], [flake(70, 79.9)]);
  step(f, [card()], view, 0.1, 0, never);
  assert.equal(f.flakes.length, 0);
}

// --- a long gap moves a flake no further than a tenth of a second would --------------
{
  const f = fieldWith([], [flake(8, 10, 20)]);
  step(f, [], view, 60, 0, never);
  assert.equal(f.flakes[0]!.y, 12);
}

// --- a card with no width, or none at all, collects nothing --------------------------
{
  const f = fieldWith([card({ w: 0 })], [flake(16, 39)]);
  step(f, [card({ w: 0 })], view, 0.1, 0, never);
  assert.equal(sum(cap(f)), 0);
}

// --- the fall is as thick as the view is large, and never past a ceiling -------------
{
  assert.equal(wanted(0, 0), 0);
  assert.equal(wanted(Number.NaN, 500), 0);
  assert.equal(wanted(-100, 500), 0);
  assert.ok(wanted(1000, 800) > 40 && wanted(1000, 800) < 200, `a screenful, got ${wanted(1000, 800)}`);
  assert.equal(wanted(1e6, 1e6), 260);
  const big = { x: 0, y: 0, w: 1000, h: 800 };
  const f = emptyField();
  let n = 0;
  const rand = () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);
  step(f, [], big, 0.03, 0, rand);
  assert.equal(f.flakes.length, wanted(1000, 800), "a fresh view starts full");
  assert.ok(f.flakes.some((x) => x.y > 400), "all the way down, not a curtain at the top");
  for (let i = 0; i < 2000; i++) step(f, [], big, 0.033, i * 0.033, rand);
  assert.equal(f.flakes.length, wanted(1000, 800), "and stays topped up");
}

// --- with nothing falling, a card's cap is the same every time -----------------------
{
  const a = stillCap("backend:big", 200);
  assert.deepEqual(stillCap("backend:big", 200), a);
  assert.equal(a.length, Math.floor(200 / CELL_W));
  assert.ok(a.every((h) => h >= 0 && h <= CAP_MAX));
  assert.ok(sum(a) > 0, "there is some snow on it");
  assert.notDeepEqual(stillCap("backend:small", 200), a, "another card has its own");
  assert.deepEqual(stillCap("x", 0), []);
}

const wide = { x: 0, y: 0, w: 1200, h: 800 };

// --- every idle card in a stack gets snow, also under a busy one ---------------------
{
  const stack = (topBusy: boolean): Rect[] => [0, 1, 2, 3].map((i) => ({ key: `s${i}`, x: 400, y: 150 + i * 120, w: 200, h: 60, busy: topBusy && i === 0 }));
  for (const topBusy of [false, true]) {
    const f = emptyField(), rand = lcg(), rects = stack(topBusy);
    for (let i = 0; i < 30 * 240; i++) step(f, rects, wide, 1 / 30, i / 30, rand);
    const got = rects.map((r) => sum(f.caps.get(r.key) ?? []));
    for (let i = topBusy ? 1 : 0; i < rects.length; i++) assert.ok(got[i]! >= 6, `card ${i} of the stack is nearly bare after four minutes (${got}), top busy: ${topBusy}`);
    if (topBusy) assert.equal(got[0], 0, "the busy one is bare");
  }
}

// --- many cards moving at once do not bury the view ----------------------------------
{
  const row = (dx: number): Rect[] => Array.from({ length: 40 }, (_, i) => ({ key: `r${i}`, x: 20 + (i % 10) * 110 + dx, y: 100 + Math.floor(i / 10) * 150, w: 100, h: 40, busy: false }));
  const f = emptyField(), rand = lcg();
  step(f, row(0), wide, 0, 0, rand);
  for (const r of row(0)) f.caps.set(r.key, new Array<number>(Math.floor(r.w / CELL_W)).fill(CAP_MAX));
  step(f, row(30), wide, 1 / 30, 0, rand);
  assert.ok(f.flakes.length <= wanted(1e6, 1e6) + 100, `shed snow went past the ceiling: ${f.flakes.length}`);
  assert.ok(row(30).every((r) => sum(f.caps.get(r.key) ?? []) === 0), "every cap is off all the same");
}

// --- a view that jumps is refilled all over, not from a line at its top --------------
{
  const f = emptyField(), rand = lcg();
  step(f, [], wide, 1 / 30, 0, rand);
  const up = { ...wide, y: wide.y - 500 };
  step(f, [], up, 1 / 30, 0, rand);
  const band = f.flakes.filter((x) => x.y < up.y + 30).length;
  assert.equal(f.flakes.length, wanted(wide.w, wide.h));
  assert.ok(band < f.flakes.length * 0.2, `${band} of ${f.flakes.length} flakes are bunched at the top edge`);
}

// --- a flake that settled or fell out below comes back at the top, not in mid-air ---------
{
  const r = card({ x: 100, y: 400, w: 600 });
  const f = emptyField(), rand = lcg();
  step(f, [r], wide, 1 / 30, 0, rand);
  const n = f.flakes.length;
  // One about to settle (its chance is the first asked for), one about to fall out of the view.
  f.flakes = [flake(300, 399.9), flake(1000, 799.9), ...f.flakes.slice(2).map((x) => ({ ...x, y: 200, v: 0 }))];
  let asked = 0;
  step(f, [r], wide, 0.1, 0, () => (asked++ === 0 ? 0 : rand()));
  assert.equal(sum(f.caps.get("a") ?? []), 1);
  assert.equal(f.flakes.length, n);
  for (const x of f.flakes.slice(-2)) assert.ok(x.y <= wide.y && x.y >= wide.y - CELL_H, `one came back at ${x.y}`);
}

// --- none starts in front of a card --------------------------------------------------------
{
  const r = card({ x: 0, y: 200, w: 1200, h: 400 }), f = emptyField(), rand = lcg();
  step(f, [r], wide, 0, 0, rand);
  assert.equal(f.flakes.length, wanted(wide.w, wide.h));
  assert.ok(f.flakes.every((x) => x.y < 200 || x.y >= 600), "the half of the view that is a card has none");
}

// --- those left beside or above a view that has moved are let go -----------------------------
{
  const gone = [flake(wide.x - 60, 100), flake(wide.x + wide.w + 60, 100), flake(100, wide.y - 90)];
  const f = emptyField();
  step(f, [], wide, 0, 0, lcg());
  f.flakes.push(...gone);
  step(f, [], wide, 1 / 30, 0, lcg());
  assert.ok(!gone.some((g) => f.flakes.includes(g)));
}

// --- the cap that stands still is low and uneven, like the ones that fall ---------------------
for (const key of ["a", "backend:big", "resource:gpu0/chat"]) {
  const c = stillCap(key, 800);
  assert.ok(c.every((h, i) => i === 0 || Math.abs(h - c[i - 1]!) <= 1), `${key}: a step of more than one`);
  assert.ok(Math.max(...c) < CAP_MAX && new Set(c).size > 1, `${key}: ${c}`);
}

console.log("drift: ok");
