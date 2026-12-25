/**
 * Leaves on the map: one that meets an idle card may rest on it, a pile stays
 * small and off a title above it, a busy card burns its own and takes no more,
 * a card that moves sheds them, and what a falling leaf does is settled when it
 * lets go.
 */
import assert from "node:assert/strict";

import { APART, behind, BURN, layers, noLeaves, room, stepLeaves, stillPile, wantedLeaves, whereIs, type Leaf, type Leaves, type Rest } from "../src/console/seasons/leaves.js";
import type { Box, Rect } from "../src/console/seasons/mapView.js";
import { LEAF, LEAF_PAIRS } from "../src/console/seasons/thanksgivingSmoke.js";

// A view with no area is never topped up, so only the leaves a test puts in are there.
const view = { x: 0, y: 0, w: 400, h: 0 };
const card = (over: Partial<Rect> = {}): Rect => ({ key: "a", x: 100, y: -40, w: 150, h: 40, busy: false, ...over });
const leaf = (x: number, y: number): Leaf => ({ x, y, fall: 20, pace: 1, phase: 0, tone: 0, age: 0 });
const rest = (dx: number, over: Partial<Rest> = {}): Rest => ({ dx, up: 0, lie: 0, tone: 0, burn: 0, ...over });
const always = () => 0, never = () => 0.999;
const lcg = () => { let n = 7; return () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648); };
/** A field that has already met `rects` where they stand. */
const met = (rects: Rect[], pile: Rest[] = []): Leaves => {
  const s = noLeaves();
  stepLeaves(s, rects, [], view, 0, never);
  if (pile.length) s.piles.set("a", pile);
  return s;
};
const wide = { x: 0, y: 0, w: 1200, h: 800 };
const pileOf = (s: Leaves, key = "a") => s.piles.get(key) ?? [];

// --- one that meets the top edge may rest where it came down ----------------------------
{
  const s = met([card()]);
  s.falling.push(leaf(170, -45));
  stepLeaves(s, [card()], [], view, 0.1, always);
  assert.equal(s.falling.length, 0);
  assert.equal(pileOf(s).length, 1);
  assert.ok(Math.abs(pileOf(s)[0]!.dx - 72) < 0.1, "where it was, by the card's own edge");
}

// --- by chance it falls on behind instead, and a busy card never takes one --------------
for (const [rects, rand] of [[[card()], never], [[card({ busy: true })], always]] as const) {
  const s = met([...rects]);
  s.falling.push(leaf(170, -45));
  stepLeaves(s, [...rects], [], view, 0.1, rand);
  assert.equal(pileOf(s).length, 0);
  assert.equal(s.falling.length, 1);
}

// --- a pile is a few leaves, at most two high, whatever falls on it ---------------------
{
  const s = met([card()]), rand = lcg();
  for (let i = 0; i < 3000; i++) {
    s.falling = [leaf(100 + rand() * 150, -45)];
    stepLeaves(s, [card()], [], view, 0.1, rand);
  }
  const pile = pileOf(s);
  assert.ok(pile.length >= 3 && pile.length <= room(150), `${pile.length} leaves`);
  for (const q of pile) if (q.up === 1) assert.ok(pile.some((o) => o.up === 0 && Math.abs(o.dx - q.dx) < APART), "one on top has one under it");
  for (const p of pile) for (const q of pile) if (p !== q && p.up === q.up) assert.ok(Math.abs(p.dx - q.dx) >= APART, "none in the same place");
  assert.ok(pile.every((q) => q.dx > 0 && q.dx < 150));
}

// --- a title above a card leaves room for two leaves, for one, or for none --------------
/** A title over the card, its box ending `gap` above the card's edge. */
const title = (gap: number, over: Partial<Box> = {}): Box => ({ x: 90, y: -40 - gap - 20, w: 170, h: 20, ...over });
{
  assert.equal(layers(card(), []), 2);
  for (const [gap, deep] of [[40, 2], [15, 2], [13, 1], [8, 1], [6, 0], [2, 0], [-5, 0]] as const) assert.equal(layers(card(), [title(gap)]), deep, `a title ${gap} above`);
  assert.equal(layers(card(), [title(2, { x: 260 })]), 2, "one beside the card is not above it");
  assert.equal(layers(card(), [title(2, { y: -30 })]), 2, "nor is one below its edge");
  assert.equal(layers(card(), [title(40), title(8), title(20)]), 1, "the nearest counts");
}
for (const [gap, deep] of [[8, 1], [2, 0]] as const) {
  const s = met([card()]), rand = lcg(), over = [title(gap)];
  for (let i = 0; i < 3000; i++) {
    s.falling = [leaf(100 + rand() * 150, -45)];
    stepLeaves(s, [card()], over, view, 0.1, rand);
  }
  assert.ok(deep ? pileOf(s).length >= 3 && pileOf(s).every((q) => q.up === 0) : pileOf(s).length === 0, `${pileOf(s).length} under a title ${gap} above`);
  for (let i = 0; i < 50; i++) assert.ok(stillPile(`node/${i}`, 150, deep).every((q) => q.up < deep));
}

// --- a title that comes nearer takes the leaves that are in its way ---------------------
{
  const s = met([card()], [rest(40), rest(48, { up: 1 })]);
  stepLeaves(s, [card()], [title(8)], view, 0, never);
  assert.deepEqual(pileOf(s).map((q) => q.dx), [40]);
  assert.equal(s.falling.length, 1, "the one on top is falling");
  stepLeaves(s, [card()], [title(2)], view, 0, never);
  assert.equal(pileOf(s).length, 0);
}

// --- a card across another's top edge is in front of the leaves there -------------------
{
  const low = card(), across = card({ key: "b", x: 200, y: -60, w: 40 });
  assert.deepEqual([30, 90, 120, 170].map((dx) => behind(low, dx, [low, across])), [false, true, true, false]);
  assert.equal(behind(low, 120, [low, card({ key: "b", y: -88 })]), false, "one that stands clear above it is not");
}

// --- a busy card burns its pile away, some with a spark -------------------
{
  const busy = card({ busy: true }), s = met([busy], [rest(30), rest(60), rest(90)]), rand = lcg();
  let sparks = 0, caught = 0;
  for (let i = 0; i < 300; i++) {
    stepLeaves(s, [busy], [], view, 1 / 30, rand);
    sparks = Math.max(sparks, s.sparks.length);
    caught = Math.max(caught, pileOf(s).filter((q) => q.burn > 0).length);
  }
  assert.ok(caught > 0, "they are seen to burn");
  assert.equal(pileOf(s).length, 0);
  assert.ok(sparks > 0 && sparks <= 3, `${sparks} sparks`);
  assert.equal(s.sparks.length, 0, "and every spark goes out");
}

// --- they catch at a pace of their own, whatever the frame rate --------------------------
for (const fps of [10, 30, 60]) {
  const row = Array.from({ length: 400 }, (_, i) => card({ key: `c${i}`, x: i * 200, busy: true })), s = met(row), rand = lcg();
  for (const r of row) s.piles.set(r.key, [rest(30), rest(60), rest(90)]);
  for (let i = 0; i < fps; i++) stepLeaves(s, row, [], view, 1 / fps, rand);
  const lit = [...s.piles.values()].flat().filter((q) => q.burn > 0).length / 1200;
  assert.ok(lit > 0.5 && lit < 0.7, `over half are alight after a second at ${fps} frames, got ${lit}`);
}

// --- one that has caught burns out though the card falls idle; the rest stay ------------
{
  const s = met([card()], [rest(30, { burn: 0.5 }), rest(90)]);
  for (let i = 0; i < 60; i++) stepLeaves(s, [card()], [], view, 0.05, never);
  assert.deepEqual(pileOf(s).map((q) => q.dx), [90]);
}

// --- one on top comes down when what held it is gone ------------------------------------
{
  const s = met([card()], [rest(40, { burn: BURN - 0.01 }), rest(48, { up: 1 })]);
  stepLeaves(s, [card()], [], view, 0.1, never);
  assert.deepEqual(pileOf(s).map((q) => q.up), [0]);
}

// --- a card that moves sheds its leaves, and they do not rest on it again ---------------
{
  const s = met([card()], [rest(30), rest(90, { up: 1, tone: 1 })]);
  const moved = card({ x: 110, y: -30 });
  stepLeaves(s, [moved], [], view, 0, always);
  assert.equal(pileOf(s).length, 0);
  assert.deepEqual(s.falling.map((f) => [f.x, f.y, f.tone]), [[130, -44, 0], [190, -51, 1]], "each from where it lay, in its own colour");
  s.falling.forEach((f) => { f.y = -60; });
  const shed = [...s.falling];
  for (let i = 0; i < 40; i++) stepLeaves(s, [moved], [], { ...view, h: 1 }, 0.1, always);
  assert.ok(shed.every((f) => whereIs(f).y > moved.y), "they have come down past its edge");
  assert.equal(pileOf(s).length, 0);
}

// --- a little at a time adds up to a move; a tremble does not ---------------------------
{
  const slow = met([card()], [rest(30)]), still = met([card()], [rest(30)]);
  for (let i = 1; i <= 6; i++) stepLeaves(slow, [card({ x: 100 + i * 0.3 })], [], view, 0, never);
  for (let i = 1; i <= 50; i++) stepLeaves(still, [card({ x: 100 + (i % 2) * 0.3 })], [], view, 0, never);
  assert.equal(pileOf(slow).length, 0);
  assert.equal(pileOf(still).length, 1);
}

// --- one that has caught goes with a card that moves, and burns out there ---------------
{
  const s = met([card()], [rest(30, { burn: 0.5 }), rest(90)]), moved = card({ x: 130 });
  stepLeaves(s, [moved], [], view, 0.02, never);
  assert.deepEqual(pileOf(s).map((q) => q.dx), [30]);
  assert.equal(s.falling.length, 1);
  for (let i = 0; i < 30; i++) stepLeaves(s, [moved], [], view, 0.05, never);
  assert.equal(pileOf(s).length, 0);
}

// --- one past the end of a card that is drawn in is gone --------------------------------
{
  const s = met([card()], [rest(30), rest(120)]);
  stepLeaves(s, [card({ w: 100 })], [], view, 0, never);
  assert.deepEqual(pileOf(s).map((q) => q.dx), [30]);
}

// --- none rests over the end of a card --------------------------------------------------
{
  const s = met([card()]);
  for (const x of [104, 246]) {
    s.falling = [leaf(x - 2, -45)];
    stepLeaves(s, [card()], [], view, 0.1, always);
    assert.equal(pileOf(s).length, 0);
  }
}

// --- a card that is gone is forgotten ---------------------------------------------------
{
  const s = met([card()], [rest(30)]);
  stepLeaves(s, [], [], view, 0.1, never);
  assert.equal(s.piles.size + s.at.size, 0);
}

// --- a leaf always comes down, in small steps, and only its age changes -----------------
{
  const big = { x: 0, y: 0, w: 1200, h: 800 }, s = noLeaves(), rand = lcg();
  stepLeaves(s, [], [], big, 0, rand);
  const f = s.falling[0]!, { age: _, ...settled } = { ...f };
  let last = whereIs(f);
  for (let i = 0; i < 300 && s.falling.includes(f); i++) {
    stepLeaves(s, [], [], big, 1 / 30, rand);
    const now = whereIs(f);
    assert.ok(now.y > last.y, "it never climbs");
    assert.ok(Math.hypot(now.x - last.x, now.y - last.y) < 3, "nor leaps");
    last = now;
    const { age: __, ...still } = { ...f };
    assert.deepEqual(still, settled);
  }
}

// --- the count follows the view, up to a ceiling, however much is shed ------------------
{
  assert.equal(wantedLeaves(0, 100), 0);
  assert.equal(wantedLeaves(Number.NaN, 100), 0);
  assert.equal(wantedLeaves(1e6, 1e6), wantedLeaves(1e5, 1e5));
  const huge = { x: 0, y: 0, w: 40000, h: 20000 }, s = noLeaves(), rand = lcg();
  const row = (dy: number) => Array.from({ length: 200 }, (_, i) => card({ key: `c${i}`, x: i * 190, y: 500 + dy }));
  stepLeaves(s, row(0), [], huge, 0, rand);
  for (let i = 0; i < 200; i++) s.piles.set(`c${i}`, [rest(30), rest(60), rest(90)]);
  stepLeaves(s, row(50), [], huge, 0.03, rand);
  assert.ok(s.falling.length <= wantedLeaves(1e6, 1e6) + 30, `${s.falling.length} falling`);
}

// --- a long gap moves a leaf no further than a tenth of a second would ------------------
{
  const s = met([]);
  s.falling = [leaf(100, -45)];
  stepLeaves(s, [], [], view, 60, never);
  assert.equal(s.falling[0]!.age, 0.1);
}

// --- a leaf below the view is dropped, and so is one beside or above it ------------------
{
  const s = met([]);
  s.falling = [leaf(100, 13.9), leaf(-90, -20), leaf(490, -20), leaf(100, -90), leaf(100, -20)];
  stepLeaves(s, [], [], view, 0.1, never);
  assert.deepEqual(s.falling.map((f) => [f.x, f.y]), [[100, -20]]);
}

// --- a view starts full, all the way down, and stays topped up ---------------------------
{
  const s = noLeaves(), rand = lcg(), want = wantedLeaves(wide.w, wide.h);
  stepLeaves(s, [], [], wide, 0, rand);
  assert.equal(s.falling.length, want);
  assert.ok(s.falling.some((f) => f.y > 400));
  for (let i = 0; i < 3000; i++) { stepLeaves(s, [], [], wide, 1 / 30, rand); assert.equal(s.falling.length, want); }
}

// --- a view that jumps is refilled all over, not from a line at its top ------------------
{
  const s = noLeaves(), rand = lcg(), up = { ...wide, y: -2000 };
  stepLeaves(s, [], [], wide, 1 / 30, rand);
  stepLeaves(s, [], [], up, 1 / 30, rand);
  assert.equal(s.falling.length, wantedLeaves(wide.w, wide.h));
  assert.ok(s.falling.filter((f) => f.y < up.y + 30).length < s.falling.length / 3);
}

// --- one that came to rest or fell out below comes back at the top, not in mid-air --------
{
  const r = card({ x: 100, y: 400, w: 600 }), s = noLeaves(), rand = lcg();
  stepLeaves(s, [r], [], wide, 0, rand);
  const n = s.falling.length;
  s.falling = [leaf(300, 395), leaf(1000, 813.9), ...s.falling.slice(2).map((f) => ({ ...f, y: 200, age: 0 }))];
  let asked = 0;
  stepLeaves(s, [r], [], wide, 0.1, () => (asked++ === 0 ? 0 : rand()));
  assert.equal(pileOf(s).length, 1);
  assert.equal(s.falling.length, n);
  for (const f of s.falling.slice(-2)) assert.ok(f.y <= wide.y, `one came back at ${f.y}`);
}

// --- none starts in front of a card -----------------------------------------------------
{
  const r = card({ x: 0, y: 200, w: 1200, h: 400 }), rand = lcg();
  for (let i = 0; i < 20; i++) {
    const s = noLeaves();
    stepLeaves(s, [r], [], wide, 0, rand);
    assert.ok(s.falling.every((f) => f.y < 200 || f.y >= 600));
  }
}

// --- every idle card in a stack gets leaves, also under a busy one ------------------------
{
  const stack = [0, 1, 2, 3].map((i) => card({ key: `s${i}`, x: 400, y: 150 + i * 120, w: 300, h: 60, busy: i === 0 }));
  const s = noLeaves(), rand = lcg(), had = new Set<string>();
  for (let i = 0; i < 30 * 600; i++) {
    stepLeaves(s, stack, [], wide, 1 / 30, rand);
    for (const [key, pile] of s.piles) if (pile.length) had.add(key);
  }
  assert.deepEqual([...had].sort(), ["s1", "s2", "s3"]);
}

// --- with nothing falling, a card's leaves are the same every time ----------------------
{
  assert.deepEqual(stillPile("node/a", 150), stillPile("node/a", 150));
  assert.ok(stillPile("node/a", 150).length > 0);
  assert.equal(stillPile("node/a", 10).length, 0);
}

// --- where no font has its triangles a leaf is as wide, as solid, and leans the same way ----
{
  const without = (leaf: string) => [...leaf].map((c) => LEAF_PAIRS[c] ?? c).join("");
  assert.deepEqual([" ◢◤'", "~◄► ", " ◥◣~"].map(without), [" ▄▀'", "~▄▄ ", " ▀▄~"]);
  for (const leaf of [...LEAF.turn, ...LEAF.lying]) assert.match(without(leaf), /^[ ~'][▄▀]{2}[ ~']$/, leaf);
}

console.log("leaves: ok");
