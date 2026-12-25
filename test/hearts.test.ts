/**
 * Hearts on the map: a card that goes from busy to idle may let one go, never
 * more than the pace allows, only where there is room above it, and it is gone
 * once something stands in its way.
 */
import assert from "node:assert/strict";

import { climb, DAY, HEART_H, HEART_W, LIFE, noHearts, poseOf, step, SWAY, WEEK, type Hearts } from "../src/console/seasons/hearts.js";
import type { Box, Rect } from "../src/console/seasons/mapView.js";

const view = { x: 0, y: 0, w: 2000, h: 1000 };
const card = (over: Partial<Rect> = {}): Rect => ({ key: "a", x: 100, y: 500, w: 200, h: 50, busy: false, ...over });
const half = () => 0.5;
const go = (f: Hearts, rects: Rect[], t: number, over: { pace?: typeof WEEK; covers?: Box[]; rand?: () => number } = {}) =>
  step(f, rects, over.covers ?? [], view, t, over.pace ?? WEEK, over.rand ?? half);
/** The card works, then stops at `t`. */
const finish = (f: Hearts, r: Rect, t: number, over: Parameters<typeof go>[3] = {}) => { go(f, [{ ...r, busy: true }], t - 0.03, over); go(f, [r], t, over); };

// --- only going from busy to idle sends one ------------------------------------------
{
  const f = noHearts();
  go(f, [card()], 1);
  assert.equal(f.up.length, 0, "a card first seen idle has finished nothing");
  go(f, [card({ busy: true })], 2.5);
  assert.equal(f.up.length, 0, "starting work sends nothing");
  go(f, [card()], 3);
  assert.equal(f.up.length, 1, "finishing does");
  go(f, [card()], 3.1);
  assert.equal(f.up.length, 1, "once");
}

// --- it leaves from above the card, and stays off it and out of what is over it ------
{
  const over = card({ key: "b", y: 380 });
  for (let n = 0; n < 50; n++) {
    const f = noHearts(), lot = () => (n * 0.61803) % 1;
    go(f, [card({ busy: true }), over], 1.97);
    go(f, [card(), over], 2, { rand: lot });
    const h = f.up[0]!;
    for (let t = 2; t <= 2 + LIFE; t += 0.05) {
      const at = poseOf(h, t);
      assert.ok(at.y < 500, "its foot is above the card's edge");
      assert.ok(at.y - HEART_H > 430, "its top is below the card over it");
      assert.ok(Math.abs(at.x - h.x) <= SWAY + 1e-9, "it keeps to its sway");
    }
    assert.ok(h.x - HEART_W / 2 >= 100 && h.x + HEART_W / 2 <= 300, "it leaves from the card's own edge");
    assert.equal(poseOf(h, 2).alpha, 0);
    assert.ok(poseOf(h, 2 + LIFE).alpha < 1e-9, "it is gone by the end");
  }
}

// --- no room, no heart; a title over part of the card moves it along the edge --------
{
  const shut = noHearts();
  finish(shut, card(), 1, { covers: [{ x: 90, y: 480, w: 220, h: 12 }] });
  assert.equal(shut.up.length, 0, "a title right across the card leaves no room");
  assert.equal(shut.rests.size, 0, "and the card has not used its turn");
  const beside = noHearts();
  finish(beside, card(), 1, { covers: [{ x: 100, y: 480, w: 120, h: 12 }], rand: () => 0 });
  assert.ok(beside.up[0]!.x - HEART_W / 2 - SWAY > 220, "it leaves from beside the title");
  for (const lot of [0, 0.3, 0.6, 0.99]) {
    const f = noHearts();
    // The second box is a card further up, which ends the climb.
    finish(f, card(), 1, { covers: [{ x: 100, y: 480, w: 60, h: 12 }, { x: 100, y: 390, w: 200, h: 50 }], rand: () => lot });
    assert.equal(f.up[0]!.x + HEART_W / 2, 300, "and from the far end, since the title can grow");
  }
  assert.equal(climb(200, 500, [{ x: 100, y: 520, w: 200, h: 10 }]), climb(200, 500, []), "what is below the edge is no ceiling");
}

// --- a card rests between hearts, however it flickers --------------------------------
{
  const f = noHearts();
  let sent = 0, had = 0;
  for (let i = 0; i < 30 * WEEK.rest; i++) {
    go(f, [card({ busy: i % 2 === 0 })], 1 + i / 30);
    if (f.up.length > had) sent++;
    had = f.up.length;
  }
  assert.equal(sent, 1, "one in its rest");
  finish(f, card(), 3 + WEEK.rest);
  assert.equal(f.up.length, 1, "and another after it");
}

// --- a busy map keeps its gap, which bounds how many are in the air, week and day ------------------------
for (const [name, pace, most] of [["week", WEEK, 1], ["day", DAY, 4]] as const) {
  const f = noHearts();
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const born = new Set<number>();
  for (let i = 0; i < 30 * 120; i++) {
    const rects = Array.from({ length: 60 }, (_, k) => card({ key: `k${k}`, x: (k % 8) * 240, y: 150 + Math.floor(k / 8) * 110, busy: rand() < 0.5 }));
    go(f, rects, i / 30, { pace, rand });
    assert.ok(f.up.length <= most, `${name}: never more than ${most} in the air`);
    for (const h of f.up) born.add(h.born);
  }
  const at = [...born].sort((a, b) => a - b);
  assert.ok(at.length > 5, `${name}: some are sent`);
  assert.ok(at.length <= (120 / pace.gap + 1) * (pace.pair ? 2 : 1), `${name}: most finishes send nothing`);
}

// --- a pair on the day: beside each other, the second a little later -----------------
{
  const lots = [0.5, 0.5, 0, 0.5];
  const f = noHearts();
  go(f, [card({ busy: true })], 1.97, { pace: DAY });
  go(f, [card()], 2, { pace: DAY, rand: () => lots.shift() ?? 0.5 });
  assert.equal(f.up.length, 2);
  const [a, b] = f.up as [typeof f.up[0], typeof f.up[0]];
  assert.ok(Math.abs(a.x - b.x) >= HEART_W + 2 * SWAY, "they never touch");
  assert.ok(b.born > a.born);
  assert.equal(poseOf(b, a.born).alpha, 0, "the second is not seen before it leaves");

  // A title over the second's place alone: the first still goes, by itself.
  const g = noHearts(), again = [0.5, 0.5, 0, 0.5], over = [{ x: 140, y: 470, w: 60, h: 12 }];
  go(g, [card({ w: 60, busy: true })], 1.97, { pace: DAY, covers: over });
  go(g, [card({ w: 60 })], 2, { pace: DAY, covers: over, rand: () => again.shift() ?? 0.5 });
  assert.deepEqual(g.up.map((h) => h.x), [100 + HEART_W / 2], "no second where there is no room for it");
}

// --- what comes to stand where a heart is puts it out, and it does not come back -----
for (const by of ["card", "title"] as const) {
  const f = noHearts();
  finish(f, card(), 2);
  const at = poseOf(f.up[0]!, 3), box = { x: at.x - 5, y: at.y - 8, w: 200, h: 50 };
  const over = (b: Box) => (by === "card" ? go(f, [card(), card({ key: "b", ...b })], 3) : go(f, [card()], 3, { covers: [b] }));
  over({ ...box, x: at.x + HEART_W / 2 });
  over({ ...box, y: at.y });
  assert.equal(f.up.length, 1, `a ${by} beside it or under it leaves it be`);
  over(box);
  assert.equal(f.up.length, 0, `a ${by} on it puts it out`);
  go(f, [card()], 3.1);
  assert.equal(f.up.length, 0, "for good");
}

// --- off the screen, after a sleep, and a card that has gone -------------------------
{
  const f = noHearts();
  finish(f, card({ x: 5000 }), 1);
  assert.equal(f.up.length, 0, "a card out of view sends nothing");
  go(f, [card({ busy: true })], 2);
  go(f, [card()], 300);
  assert.equal(f.up.length, 0, "nor one that finished while nothing was drawn");
  go(f, [], 301);
  assert.equal(f.busy.size, 0, "a card that has gone is forgotten");
  go(f, [], 302 + WEEK.rest);
  assert.equal(f.rests.size, 0);
}

console.log("hearts: ok");
