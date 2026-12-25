/**
 * Clover on the map: it grows on what is idle, in the same spots every time,
 * wilts off what is busy and starts over, and now and then one has four leaves.
 */
import assert from "node:assert/strict";

import { CARD_H, emptyField, GROWN, HALF_W, hidden, INSET, LAST_SPROUT, LUCK_FIRST, LUCK_LASTS, MOST, plantsOf, REGROW, spotsOf, startOf, step, stillPlants, TALL, WILT, type Field } from "../src/console/seasons/clover.js";
import type { Rect } from "../src/console/seasons/mapView.js";

const card = (over: Partial<Rect> = {}): Rect => ({ key: "a", x: 0, y: 0, w: 200, h: 56, busy: false, ...over });
const run = (f: Field, rects: Rect[], seconds: number, lucky = false, rand = () => 0) => {
  for (let i = 0; i < Math.round(seconds * 10); i++) step(f, rects, 0.1, lucky, rand);
};
const keys = Array.from({ length: 200 }, (_, i) => `node:${i}`);

// --- a card's spots are its own, the same every time, uneven, and inside its edge -----
{
  assert.deepEqual(spotsOf("a", 200), spotsOf("a", 200));
  assert.notDeepEqual(spotsOf("a", 200), spotsOf("b", 200));
  const counts = new Set<number>();
  for (const k of keys) {
    for (const w of [120, 150, 200, 400]) {
      const s = spotsOf(k, w);
      assert.ok(s.length >= 1 && s.length <= MOST, `${s.length} on ${k}`);
      if (w === 200) counts.add(s.length);
      s.forEach((p, i) => {
        assert.ok(p.x >= INSET && p.x <= w - INSET, "clear of the corners");
        assert.ok(i === 0 || p.x - s[i - 1]!.x > 10, "none touches its neighbour");
        assert.ok(p.sprouts >= 0 && p.sprouts <= LAST_SPROUT);
      });
    }
  }
  assert.equal(counts.size, MOST, "cards differ in how many they have");
  for (const w of [0, 20, -5, Number.NaN]) assert.deepEqual(spotsOf("a", w), [], `no room at ${w}`);
}

// --- one grows stem first, then a leaf, then the rest, and never shrinks --------------
{
  const f = emptyField(), r = card(), first = spotsOf("a", 200)[0]!;
  step(f, [card({ busy: true })], 0.1, false, () => 0);
  assert.deepEqual(plantsOf(f, r), []);
  let was = { stem: 0, leaf: 0, rest: 0 };
  for (let i = 0; i < ((LAST_SPROUT + GROWN) / REGROW) * 10; i++) {
    run(f, [r], 0.1);
    const p = plantsOf(f, r).find((p) => p.x === first.x);
    if (!p) continue;
    if (p.leaf > 0) assert.equal(p.stem, 1, "a leaf waits for its stem");
    if (p.rest > 0) assert.equal(p.leaf, 1, "the others wait for the first");
    assert.ok(p.stem >= was.stem && p.leaf >= was.leaf && p.rest >= was.rest);
    was = p;
  }
  run(f, [r], LAST_SPROUT + GROWN);
  assert.equal(plantsOf(f, r).length, spotsOf("a", 200).length);
  assert.ok(plantsOf(f, r).every((p) => p.rest === 1 && p.wilt === 0 && p.fourth === 0), "all whole in the end");
}

// --- a busy card's wilts away and none comes while it is busy; idle again, it starts over --
{
  const f = emptyField(), idle = card(), busy = card({ busy: true });
  run(f, [idle], LAST_SPROUT + GROWN);
  run(f, [busy], WILT / 2);
  assert.ok(plantsOf(f, busy).every((p) => p.wilt > 0.4 && p.wilt < 0.6 && p.rest === 1), "wilting where it stands");
  run(f, [busy], WILT);
  assert.deepEqual(plantsOf(f, busy), []);
  run(f, [busy], 200);
  assert.deepEqual(plantsOf(f, busy), [], "nothing grows on a busy card");
  run(f, [idle], LAST_SPROUT + GROWN);
  assert.ok(plantsOf(f, idle).every((p) => p.rest === 1));
}

// --- on a card that has been busy it comes back faster, whether or not it had any before ---
{
  const idle = card(), busy = card({ busy: true }), last = Math.max(...spotsOf("a", 200).map((s) => s.sprouts)) + GROWN;
  const whole = (f: Field) => plantsOf(f, idle).filter((p) => p.rest === 1).length, all = spotsOf("a", 200).length;
  assert.ok(REGROW > 1);
  for (const before of [[idle, busy], [busy]]) {
    const f = emptyField();
    for (const r of before) run(f, [r], WILT + 0.2);
    assert.deepEqual(plantsOf(f, idle), []);
    run(f, [idle], last / REGROW - 1);
    assert.ok(whole(f) < all, "not at once");
    run(f, [idle], 2);
    assert.equal(whole(f), all, "whole again");
  }
}

// --- the map is partly green as it opens: idle cards by their own lots, busy ones bare -----
{
  const at = (busy: boolean) => {
    const f = emptyField(), rects = keys.map((key) => card({ key, busy }));
    step(f, rects, 0, false, () => 0);
    return rects.map((r) => plantsOf(f, r));
  };
  const open = at(false), of = keys.reduce((n, k) => n + spotsOf(k, 200).length, 0);
  assert.deepEqual(open, at(false), "the same on the next visit");
  const share = open.flat().filter((p) => p.rest === 1).length / of;
  assert.ok(share > 0.4 && share < 0.75, `${share} whole`);
  assert.ok(open.flat().some((p) => p.rest < 1), "some still growing");
  assert.ok(open.filter((p) => p.length === 0).length < keys.length / 4, "few idle cards are bare");
  assert.equal(at(true).flat().length, 0);
  // From there it goes on at the pace of a first growth.
  const f = emptyField(), r = card();
  step(f, [r], 0, false, () => 0);
  assert.equal(f.beds.get("a")!.age, startOf("a"));
  run(f, [r], 5);
  assert.ok(Math.abs(f.beds.get("a")!.age - startOf("a") - 5) < 1e-6);
}

// --- idle again before it has gone, it still goes, and does not spring back -----------
{
  const f = emptyField(), r = card();
  run(f, [r], LAST_SPROUT + GROWN);
  run(f, [card({ busy: true })], 0.2);
  let last = 0;
  for (let i = 0; i < 17; i++) {
    run(f, [r], 0.1);
    const w = plantsOf(f, r)[0]!.wilt;
    assert.ok(w > last);
    last = w;
  }
  run(f, [r], 0.3);
  assert.ok(f.beds.get("a")!.age < 1, "it began again");
}

// --- a card that moves keeps its clover; one that goes is forgotten -------------------
{
  const f = emptyField();
  run(f, [card()], LAST_SPROUT + GROWN);
  const before = plantsOf(f, card());
  step(f, [card({ x: 500, y: -90 })], 0, false, () => 0);
  assert.deepEqual(plantsOf(f, card({ x: 500, y: -90 })), before);
  run(f, [], 0.1);
  assert.equal(f.beds.size, 0);
}

// --- a tab that slept does not come back to a grown map, and a bad step is no step ----
{
  const f = emptyField();
  step(f, [card()], 3600, false, () => 0);
  assert.ok(f.beds.get("a")!.age <= startOf("a") + 0.25);
  const age = f.beds.get("a")!.age;
  for (const dt of [Number.NaN, -5]) step(f, [card()], dt, false, () => 0);
  assert.equal(f.beds.get("a")!.age, age);
}

// --- on the day, one whole clover at a time has a fourth leaf, for a while ------------
{
  const f = emptyField(), rects = ["a", "b", "c"].map((key) => card({ key }));
  const fours = () => rects.flatMap((r) => plantsOf(f, r)).filter((p) => p.fourth > 0);
  run(f, rects, LUCK_FIRST - 1, true);
  assert.equal(fours().length, 0, "not at first");
  run(f, rects, 10, true);
  assert.equal(fours().length, 1);
  assert.equal(fours()[0]!.rest, 1, "a whole one");
  run(f, rects, LUCK_LASTS, true);
  assert.equal(fours().length, 0, "it has gone");
  run(f, rects, 200, true);
  assert.equal(fours().length, 0, "and the next is a long while coming");
  run(f, rects, 110, true);
  assert.equal(fours().length, 1);
  run(f, rects.map((r) => ({ ...r, busy: true })), WILT + 0.2, true);
  assert.equal(f.luck, null, "it wilts with its card");
}

// --- in the rest of the week there is none, nor where nothing is whole ----------------
{
  const f = emptyField();
  run(f, [card()], 600);
  assert.equal(f.luck, null);
  const bare = emptyField();
  run(bare, [card({ busy: true })], LUCK_FIRST + 60, true);
  assert.equal(bare.luck, null);
}

// --- none on a chip, which has no room above it ---------------------------------------
{
  const f = emptyField(), chip = card({ h: CARD_H - 1 });
  run(f, [chip], LUCK_FIRST + LAST_SPROUT + GROWN, true);
  assert.deepEqual(plantsOf(f, chip), []);
  assert.equal(f.luck, null);
  assert.deepEqual(stillPlants(chip), []);
}

// --- where nothing moves: whole on an idle card, none on a busy one -------------------
{
  assert.equal(stillPlants(card()).length, spotsOf("a", 200).length);
  assert.ok(stillPlants(card()).every((p) => p.stem === 1 && p.leaf === 1 && p.rest === 1 && p.wilt === 0));
  assert.deepEqual(stillPlants(card({ busy: true })), []);
}

// --- none shows through a card or a title that lies over it; its own card and one beside it do not count --
{
  const own = card({ x: 100, y: 100 }), at = (over: Partial<Rect>) => hidden(150, 100, [own, card({ key: "b", ...over })], []);
  assert.ok(!hidden(150, 100, [own], []));
  assert.ok(at({ x: 60, y: 80 }), "one dragged over it");
  assert.ok(at({ x: 60, y: 100 - TALL - 55 }), "or just over its leaves");
  assert.ok(at({ x: 150 + HALF_W - 1, y: 80 }), "or its side");
  assert.ok(!at({ x: 60, y: 100 - 10 - 56 }), "one that ends ten above");
  assert.ok(!at({ x: 150 + HALF_W, y: 80 }) && !at({ x: 60, y: 100 }), "one beside it, or under it");
  const title = (bottom: number) => hidden(150, 100, [own], [{ x: 100, y: bottom - 24.5, w: 160, h: 24.5 }]);
  assert.ok(!title(91.5), "a hardware box's own title, 8.5 above its first card");
  assert.ok(title(95) && title(110), "one that a card is dragged up to or over");
}

console.log("clover: ok");
