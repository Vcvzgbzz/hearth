/**
 * Eggs on the map: the same cards have the same few eggs every time, each goes
 * with its card, and none lies on another card or on a title.
 */
import assert from "node:assert/strict";

import { clear, DAY_MORE, EGG_H, EGG_W, footOf, hide, hunt, WEEK_MOST, type Egg, type Ground } from "../src/console/seasons/eggs.js";
import type { Box, Rect } from "../src/console/seasons/mapView.js";

const card = (key: string, x: number, y: number, h = 56, w = 200): Rect => ({ key, x, y, w, h, busy: false });
const title = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
/** A map of `n` backends, each in a frame with its title, beside the node, its router and a peer. */
const map = (n: number, name = "b"): Ground => ({
  rects: [
    card("self", 290, 296), card("router", 290, 416), card("peer:friend", 0, 416),
    ...Array.from({ length: n }, (_, i) => card(`backend:${name}${i}`, 634, 74 + i * 126)),
  ],
  covers: Array.from({ length: n }, (_, i) => title(621, 41 + i * 126, 226, 24)),
});
/** What an operator sees: the callers in bays over the routers, the hub below them, and all of the hardware. */
const operator = (name = "b"): Ground => ({
  rects: [
    card("join", 290, 416), card("router", 290, -120), card("router:guests", 15, -120), card("peer:friend", 0, 416),
    ...[237, 393].flatMap((x) => [-274, -238, -202].map((y) => card(`caller:${name}${x}${y}`, x, y, 30, 150))),
    card(`backend:${name}0`, 634, 74), card(`backend:${name}1`, 634, 150), card(`backend:${name}2`, 634, 276, 66),
    card(`backend:${name}3`, 634, 402, 66), card(`backend:${name}4`, 634, 592),
    card(`service:${name}0`, 290, 626), card(`service:${name}1`, 78, 626),
  ],
  covers: [
    title(2, -353, 564, 44), title(228, -297, 324, 21), title(16, -297, 198, 21), title(607, 1, 254, 28), title(621, 41, 226, 24),
    title(621, 243, 226, 24), title(621, 369, 226, 25), title(607, 519, 254, 28), title(621, 559, 226, 25), title(51, 553, 466, 28), title(65, 593, 438, 24),
  ],
});
/** The same with the backends stacked as chips in one frame, each a line high. */
const chips = (name = "b"): Ground => {
  const { rects, covers } = operator(name);
  return {
    rects: [...rects.filter((r) => !r.key.startsWith("backend:")), ...Array.from({ length: 8 }, (_, i) => card(`resource:/gpu0/${name}${i}`, 634, 74 + i * 36, 32))],
    covers: covers.filter((c) => c.x < 600 || c.y < 100),
  };
};
const cardOf = (e: Egg, { rects }: Ground) => rects.find((r) => r.key === e.key)!;
const box = (e: Egg, r: Rect): Box => { const f = footOf(e, r); return { x: f.x - EGG_W / 2, y: f.y - EGG_H, w: EGG_W, h: EGG_H }; };
const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// --- the same cards, in any order, have the same eggs ---------------------------------
{
  const m = map(8);
  assert.deepEqual(hide(m, false), hide({ ...m, rects: [...m.rects].reverse() }, false));
  assert.notDeepEqual(hide(m, false).map((e) => e.key), hide(map(8, "other"), false).map((e) => e.key), "other cards, other eggs");
}

// --- up to six in the week however large the map, and up to a few more on the day -----
{
  for (const m of [map(0), map(1), map(4), map(8), map(40), map(300), operator(), chips()]) {
    const week = hide(m, false), day = hide(m, true), n = m.rects.length;
    assert.ok(week.length >= 1 && week.length <= WEEK_MOST, `${n} cards: ${week.length}`);
    assert.ok(day.length >= week.length && day.length <= WEEK_MOST + DAY_MORE);
    assert.deepEqual(day.slice(0, week.length), week, "the week's eggs stay where they are on the day");
    assert.equal(new Set(day.map((e) => e.key)).size, day.length, "at most one to a card");
  }
  assert.equal(hide(map(300), true).length, WEEK_MOST + DAY_MORE);
  assert.equal(hide(operator(), false).length, 4, "a map with room has all it may");
  assert.deepEqual(hide({ rects: [], covers: [] }, true), [], "no cards, no eggs");
  assert.deepEqual(hide({ rects: [card("caller:a", 0, 0, 30)], covers: [] }, true), [], "a chip in a stack has no room for one");
}

// --- each of the three places is used, and no egg is on a card, a title or another egg --
{
  const places = new Set<string>(), hubs = new Set<string>();
  for (let i = 0; i < 100; i++) for (const m of [map(8, `m${i}-`), operator(`m${i}-`), chips(`m${i}-`)]) {
    const eggs = hide(m, true);
    for (const e of eggs) {
      places.add(e.place);
      if (e.key === "join") hubs.add(e.place);
      const own = cardOf(e, m), b = box(e, own);
      for (const r of m.rects) if (r !== own) assert.ok(!meet(b, r), `${e.place} by ${e.key} is off ${r.key}`);
      for (const c of m.covers) assert.ok(!meet(b, c), `${e.place} by ${e.key} is off the titles`);
      if (e.place !== "peek") assert.ok(!meet(b, own), "it is not over its own card");
      for (const o of eggs) if (o !== e) assert.ok(!meet(b, box(o, cardOf(o, m))), "and off the other eggs");
      assert.ok(clear(e, own, m), "what is chosen is drawn");
    }
  }
  assert.deepEqual([...places].sort(), ["edge", "grass", "peek"]);
  assert.ok(hubs.size > 0, "the hub of an operator's map can have one as any card can");
}

// --- an egg goes with its card, and is not drawn while a card or a title is over it ----
{
  const m = map(8), e = hide(m, false)[0]!;
  const at = cardOf(e, m), moved = { ...at, x: at.x + 70, y: at.y - 30 }, f = footOf(e, at);
  assert.deepEqual(footOf(e, moved), { x: f.x + 70, y: f.y - 30 });
  assert.equal(clear(e, at, m), true);
  assert.equal(clear(e, at, { ...m, rects: [...m.rects, card("backend:dropped", f.x - 100, f.y - 28)] }), false);
  assert.equal(clear(e, at, { ...m, covers: [...m.covers, title(f.x - 100, f.y - 20, 200, 12)] }), false);
}

// --- a title says more or less as the node works, and the eggs are the same ones all the while --
{
  const say = ({ rects, covers }: Ground, w: number): Ground => ({ rects, covers: covers.map((c) => ({ x: c.x + 13, y: c.y + 8, w, h: 16 })) });
  for (let i = 0; i < 100; i++) for (const m of [map(8, `w${i}-`), operator(`w${i}-`)]) {
    const eggs = hide(say(m, 70), true);
    assert.deepEqual(eggs, hide(say(m, 190), true));
    for (const e of eggs) assert.ok(clear(e, cardOf(e, m), say(m, 190)), `${e.place} by ${e.key} stays when the title grows`);
  }
}

// --- they are chosen once the cards are in their places, and then kept -------------------
{
  const corner = ({ rects, covers }: Ground): Ground => ({ rects: rects.map((r) => ({ ...r, x: 0, y: 0 })), covers });
  const dragged = ({ rects, covers }: Ground): Ground => ({ rects: rects.map((r) => (r.key === "backend:b0" ? { ...r, x: r.x - 300 } : r)), covers });
  const m = map(8), want = hide(m, true), find = hunt();
  let measured = 0, t = 100;
  const see = (g: Ground, day = true, still = false) => { measured++; t += 0.2; return find({ ...g, measured, t, still, day }); };
  assert.deepEqual(see(corner(m)), [], "not while the map is still opening");
  assert.deepEqual(see(m), []);
  assert.deepEqual(find({ ...m, measured, t, still: false, day: true }), [], "a frame between two measurings tells nothing");
  assert.deepEqual(see(m), want);
  assert.deepEqual(see(dragged(m)), want, "a drag moves no egg to another card");
  assert.deepEqual(see(dragged(m)), want);
  see(m);
  assert.deepEqual(see(m, false), hide(m, false), "the week's when the day is over");
  const more = map(9);
  see(more);
  assert.deepEqual(see(more), hide(more, true), "and anew when a card comes");
}

// --- with reduced motion there may be one frame only, and it has them --------------------
{
  const corner = ({ rects, covers }: Ground): Ground => ({ rects: rects.map((r) => ({ ...r, x: 0, y: 0 })), covers });
  const m = map(8), still = true, day = true, want = hide(m, true);
  assert.deepEqual(hunt()({ ...m, measured: 1, t: 50, still, day }), want);
  const find = hunt();
  find({ ...corner(m), measured: 1, t: 50, still, day });
  assert.deepEqual(find({ ...m, measured: 1, t: 50.1, still, day }), want, "the cards put in their places before the next measuring");
  // Another card is dropped on the first egg, where a new choice would be another.
  const f = footOf(want[0]!, cardOf(want[0]!, m)), other = m.rects.find((r) => !want.some((e) => e.key === r.key))!;
  const away = { ...m, rects: m.rects.map((r) => (r === other ? { ...r, x: f.x - 100, y: f.y - 28 } : r)) };
  assert.notDeepEqual(hide(away, day), want);
  assert.deepEqual(find({ ...away, measured: 90, t: 70, still, day }), want, "a later drag moves no egg to another card");
  assert.deepEqual(find({ ...m, measured: 90, t: 71, still, day: false }), hide(m, false), "and the day's end is seen at once");
}

console.log("eggs: ok");
