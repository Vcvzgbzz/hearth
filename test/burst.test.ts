/**
 * Fireworks on the map: when they go up, a burst that opens clear of the cards
 * and the text or not at all, a shell that ends where it opens, and sparks that
 * move without a jump and go out.
 */
import assert from "node:assert/strict";

import { clear, climb, emptySky, RING, RISE, slant, spot, tend, unmarked, UP, WILLOW, type Moment } from "../src/console/seasons/burst.js";
import type { Box } from "../src/console/seasons/mapView.js";

const view = { x: -100, y: 50, w: 1000, h: 800 };
const card = (x: number, y: number, w = 160, h = 44): Box => ({ x, y, w, h });
/** A chance that is the same every run. */
const lots = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// --- a glyph keeps half its own size from a box, and no more ----------------------------
{
  const one = [card(0, 0)];
  assert.ok(clear(80, 20, one) < 0, "on the card");
  for (const [x, y] of [[80, -5], [80, 49], [-5, 20], [165, 20]] as const) assert.ok(clear(x, y, one) <= 0, "it would touch the card");
  for (const [x, y] of [[80, -10], [80, 54], [-10, 20], [170, 20]] as const) assert.ok(clear(x, y, one) > 0, "it stands beside it");
  assert.equal(clear(0, 0, []), Infinity);
}

// --- a burst opens in the view, in its upper part, with room for all of it -----------
{
  const cards = [card(0, 150), card(300, 300), card(600, 200)];
  for (let seed = 1; seed <= 200; seed++) {
    const at = spot(view, cards, 45, lots(seed));
    assert.ok(at, "there is room");
    assert.ok(clear(at.x, at.y, cards) >= 45);
    assert.ok(at.x - 45 > view.x && at.x + 45 < view.x + view.w && at.y - 45 > view.y && at.y < view.y + view.h * 0.65);
  }
}

// --- with no room, or no view to speak of, there is none -------------------------------
{
  const wall = [card(view.x, view.y, view.w, view.h)];
  assert.equal(spot(view, wall, 45, lots(1)), null);
  assert.equal(spot({ x: 0, y: 0, w: 60, h: 60 }, [], 45, lots(1)), null);
  assert.equal(spot({ x: 0, y: 0, w: 0, h: 0 }, [], 45, lots(1)), null);
}

// --- with room for a part of it only, it opens at the roomiest place that was tried -----
{
  // Cards 130 apart: no place has 70 clear on every side, and the middle of a gap has 58.
  const rows = [0, 1, 2, 3, 4, 5].map((i) => card(view.x, view.y - 100 + i * 174, view.w));
  for (let seed = 1; seed <= 100; seed++) {
    const at = spot(view, rows, 70, lots(seed))!;
    assert.ok(at, "half the burst has room");
    const rand = lots(seed);
    let most = -Infinity;
    for (let i = 0; i < 60; i++) most = Math.max(most, clear(view.x + 84 + rand() * (view.w - 168), view.y + 84 + rand() * (view.h * 0.65 - 84), rows));
    assert.ok(most < 70 && most > 35);
    assert.equal(clear(at.x, at.y, rows), most, "the roomiest of them");
  }
}

// --- the shell only climbs, and ends where the burst opens ----------------------------
{
  assert.equal(climb(900, 200, 0), 900);
  assert.equal(climb(900, 200, RISE), 200);
  for (let a = 0.05; a <= RISE; a += 0.05) assert.ok(climb(900, 200, a) < climb(900, 200, a - 0.05));
}

// --- the ring opens from its centre, stays within its reach but for its sinking, and goes out --
{
  const rand = lots(7), own = Array.from({ length: RING.draws }, rand);
  assert.ok(RING.sparks(own, 0, 45).every((s) => Math.hypot(s.x, s.y) < 1e-9));
  for (let s = 0; s < RING.life; s += 1 / 30) {
    for (const p of RING.sparks(own, s, 45)) {
      assert.ok(Math.abs(p.x) <= 45 && p.y >= -45 && p.y <= 45 + 3.5 * s * s);
      assert.ok(p.bright >= 0 && p.bright <= 1);
    }
  }
  assert.ok(RING.sparks(own, RING.life - 0.01, 45).every((p) => p.bright < 0.01), "nothing is cut off while it still shows");
  assert.equal(RING.sparks(own, RING.life, 45).length, 0);
}

// --- the willow opens upward, then sinks; what it sheds stays put, and it goes out --------
{
  const rand = lots(11), own = Array.from({ length: WILLOW.draws }, rand);
  const heads = (s: number) => WILLOW.sparks(own, s, 45).filter((p) => p.tone === 1);
  assert.ok(WILLOW.sparks(own, 0, 45).every((s) => Math.hypot(s.x, s.y) < 1e-9));
  assert.equal(heads(1).length, WILLOW.draws);
  assert.ok(Math.min(...heads(0.6).map((p) => p.y)) < -15, "it opens upward");
  assert.ok(heads(2.5).every((p, i) => p.y > heads(1.5)[i]!.y && p.glyph === "|"), "and hangs");
  let seen = new Set<string>(), was = heads(0);
  for (let f = 1; f / 30 < WILLOW.life; f++) {
    const all = WILLOW.sparks(own, f / 30, 45), now = heads(f / 30);
    for (const p of all) assert.ok(Math.abs(p.x) <= 45 && p.y >= -45 && p.y <= 45 * 2.5 && p.bright >= 0 && p.bright <= 1);
    if (now.length === was.length) now.forEach((p, i) => assert.ok(Math.hypot(p.x - was[i]!.x, p.y - was[i]!.y) < 4, "no streak jumps"));
    was = now;
    // A speck is where it was a frame ago, or has just been shed by a streak that was there.
    const specks = all.filter((p) => p.tone === 0).map((p) => `${p.x.toFixed(6)},${p.y.toFixed(6)}`);
    assert.ok(specks.filter((k) => !seen.has(k)).length <= WILLOW.draws, "a streak sheds one at a time");
    seen = new Set(specks);
  }
  assert.ok(WILLOW.sparks(own, WILLOW.life - 0.01, 45).every((p) => p.bright < 0.01), "nothing is cut off while it still shows");
  assert.equal(WILLOW.sparks(own, WILLOW.life, 45).length, 0);
}

// --- a form's sparks ask nothing of the form they came from ------------------------------
for (const { sparks, draws } of [RING, WILLOW]) {
  assert.ok(sparks(Array.from({ length: draws }, () => 0.5), 1, 45).length > 0);
}

// --- when they go up ----------------------------------------------------------------------
const pace = { first: 60, week: 150, day: 75, volley: [1, 2, 3, 5] };
const LONG_AGO = -1e6;
/** One page: what it remembers, and a map on it that can be opened anew. Times are the shells' own, as they leave. */
function page(show = pace, over: Partial<Moment> = {}) {
  const marked = unmarked(), rand = lots(5);
  let sky = emptySky();
  const left: number[] = [];
  let most = 0;
  const at = (t: number, more: Partial<Moment> = {}) => {
    const up = tend(show, marked, sky, { t, today: true, began: LONG_AGO, previewed: LONG_AGO, still: false, view, boxes: [], forms: [RING], ...over, ...more }, rand);
    for (const r of up) if (r.at === t) left.push(t);
    most = Math.max(most, up.length);
    return up;
  };
  const run = (from: number, to: number, more: Partial<Moment> = {}) => {
    left.length = 0;
    for (let i = Math.round(from * 10); i < to * 10; i++) at(i / 10, more);
    return [...left];
  };
  return { at, run, reopen: () => { sky = emptySky(); }, most: () => most };
}

// The week: the first a minute or more after the map opens, each time it does, then at the week's pace.
{
  const p = page(), t = p.run(100, 1100, { today: false });
  assert.ok(t[0]! >= 160 && t[0]! <= 180.1, `the first at ${t[0]}`);
  p.reopen();
  const again = p.run(2000, 2081, { today: false });
  assert.ok(again.length === 1 && again[0]! >= 2060);
  assert.ok(t.length >= 5);
  t.slice(1).forEach((x, i) => assert.ok(x - t[i]! >= 105 && x - t[i]! <= 195.2));
}

// The volley goes up once for each load of the page, though the map is closed and opened again.
{
  const p = page();
  assert.deepEqual(p.run(100, 110), [101, 102, 103, 105], "the first time the map is open on the day");
  p.reopen();
  assert.deepEqual(p.run(130, 189.9), [], "not again for coming back");
  const next = p.run(190, 500);
  assert.ok(next[0]! <= 210.1, "the odd one goes on");
  next.slice(1).forEach((x, i) => assert.ok(x - next[i]! >= 52.5 && x - next[i]! <= 97.6, "at the day's pace"));
}

// A day that begins with the page open is marked, once, when the map next sees it, also after an earlier volley.
{
  const p = page();
  p.run(100, 110);
  p.run(110, 111, { today: false });
  assert.deepEqual(p.run(500, 510, { began: 400 }), [501, 502, 503, 505]);
  p.reopen();
  assert.deepEqual(p.run(511, 530, { began: 400 }), []);
}

// A preview of the day picked again straight after the week's is a new one, however soon.
{
  const p = page();
  assert.deepEqual(p.run(100, 102.5, { began: 99.9 }), [101, 102]);
  p.run(102.5, 103, { today: false });
  assert.deepEqual(p.run(103, 109, { began: 102.9 }), [104, 105, 106, 108]);
}

// A preview's moment is put later once the smoke is up for it: that is still the same day.
{
  const p = page();
  const early = p.run(100, 101.5, { began: 99.9 });
  assert.deepEqual([...early, ...p.run(101.5, 119, { began: 101.4 })], [101, 102, 103, 105]);
}

// A preview shows its first soon, whether it was picked with the map open or held when the map opened, then keeps
// the shipping pace; the smoke coming up for it a little later only moves that along.
for (const today of [false, true]) {
  const show = { ...pace, volley: [] };
  const p = page(show, { today });
  const soon = (t: number[], from: number) => {
    assert.ok(t[0]! >= from + 10 && t[0]! <= from + 20.1, `soon after ${from}: ${t[0]}`);
    const every = today ? pace.day : pace.week;
    t.slice(1).forEach((x, i) => assert.ok(x - t[i]! >= every * 0.7 - 0.1 && x - t[i]! <= every * 1.3 + 0.2));
  };
  soon(p.run(100, 600, { previewed: 50 }), 100);
  assert.deepEqual(p.run(600, 602, { previewed: 599.9 }), []);
  soon(p.run(602, 1000, { previewed: 601.9 }), 602);
  p.reopen();
  soon(p.run(1000, 1300, { previewed: 601.9 }), 1000);
}

// A day preview's volley is its first sighting: the odd one waits for the day's pace after it.
{
  const p = page();
  const t = [...p.run(100, 101.5, { began: 99.9, previewed: 99.9 }), ...p.run(101.5, 300, { began: 101.4, previewed: 101.4 })];
  assert.deepEqual(t.slice(0, 4), [101, 102, 103, 105]);
  assert.ok(t[4]! >= 105 + 52.5 && t[4]! <= 105 + 97.6, `then ${t[4]}`);
}

// A day without a volley takes up its own pace when it begins on an open map, and not before the first when the map opens on it.
{
  const show = { first: 60, week: 1000, day: 20, volley: [] };
  const open = page(show);
  assert.equal(open.run(100, 200, { today: false }).length, 1);
  const t = open.run(200, 260, { began: 200 });
  assert.ok(t[0]! >= 214 && t[0]! <= 226.1, `the day's pace from ${t[0]}`);
  assert.ok(page(show).run(100, 200)[0]! >= 160, "the map opened on the day");
}

// What fell due while the tab was hidden does not go up late.
{
  const p = page();
  assert.deepEqual(p.run(100, 101.5), [101]);
  assert.deepEqual(p.run(104.5, 110), [105]);
}

// A day that ends takes the rest of its volley with it.
{
  const p = page();
  p.run(100, 101.5);
  assert.deepEqual(p.run(101.5, 110, { today: false }), []);
}

// Never more than five at once, and one that has gone out makes room.
{
  const p = page({ ...pace, volley: [1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 7] });
  assert.deepEqual(p.run(100, 109), [101, 101.2, 101.4, 101.6, 101.8, 107]);
  assert.equal(p.most(), UP);
  assert.equal(UP, 5);
}

// Two that are up at once do not open over each other, and none opens on a box.
{
  const boxes = [card(0, 150, 300), card(400, 100, 200, 200)];
  const p = page({ ...pace, volley: [1, 1.1, 1.2] }, { boxes });
  p.run(100, 101.5);
  const up = p.at(101.5);
  assert.equal(up.length, 3);
  for (const r of up) {
    assert.ok(clear(r.x, r.y, boxes) >= r.reach);
    for (const o of up) if (o !== r) assert.ok(Math.max(Math.abs(o.x - r.x), Math.abs(o.y - r.y)) >= r.reach + o.reach);
  }
}

// Reduced motion: none, ever.
{
  const p = page(pace, { still: true });
  assert.deepEqual(p.run(100, 400), []);
  assert.equal(p.most(), 0);
}

// --- a streak leans the way it flies ----------------------------------------------------
{
  assert.deepEqual([0, 1, 2, 3, 4, 7, -1].map((k) => slant((k * Math.PI) / 4)), ["-", "\\", "|", "/", "-", "/", "/"]);
}

console.log("burst: ok");
