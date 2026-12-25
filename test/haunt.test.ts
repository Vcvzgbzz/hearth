/**
 * Halloween on the map: a spider comes out only under an idle card with empty
 * space below, goes down, hangs and climbs back, runs home when its card gets
 * busy or moves, and never hangs over another card; the bat crosses now and then
 * on the day. Neither is waiting at the door when the tab comes back into view.
 */
import assert from "node:assert/strict";

import { BAT_W, batAt, behind, CLEAR, dropOf, emptySky, emptyWeb, HALF, moving, roomBelow, SPIDERS_MAX, stepBat as batStep, stepWeb as webStep, stillSpider, swayOf, takeOff, type Sky, type Spider, type Web } from "../src/console/seasons/haunt.js";
import type { Box, Rect, View } from "../src/console/seasons/mapView.js";

const view = { x: 0, y: 0, w: 1000, h: 800 };
const card = (over: Partial<Rect> = {}): Rect => ({ key: "a", x: 100, y: 100, w: 200, h: 50, busy: false, ...over });
const half = () => 0.5;
/** As previewBegan() has it when the holiday is on by the calendar. */
const NONE = -1e6;
const stepWeb = (web: Web, rects: readonly Rect[], blocks: readonly Box[], at: View, t: number, rand: () => number, preview = NONE) => webStep(web, rects, blocks, at, t, preview, rand);
const stepBat = (sky: Sky, day: boolean, at: View, blocks: readonly Box[], cellW: number, t: number, rand: () => number, preview = NONE) => batStep(sky, day, at, blocks, cellW, t, preview, rand);
/** Steps `web` from `from` to `to`, ten times a second. */
const run = (web: Web, rects: Rect[], from: number, to: number, each?: (t: number) => void, rand = half, blocks: Box[] = rects) => {
  for (let i = 0; from + i / 10 <= to + 1e-9; i++) { stepWeb(web, rects, blocks, view, from + i / 10, rand); each?.(from + i / 10); }
};
/** A web whose first spider, if there is room for one, came out at 60. */
const spun = (rects: Rect[], blocks: Box[] = rects): Web => {
  const web = emptyWeb();
  run(web, rects, -60, 60, undefined, half, blocks);
  return web;
};

// --- by the calendar the first shows itself one to three minutes after the map opens ----
{
  for (const [chance, when] of [[0, 60], [0.999, 180]] as const) {
    const web = emptyWeb(), rand = () => chance;
    run(web, [card()], 100, 100 + when - 0.2, undefined, rand);
    assert.equal(web.spiders.length, 0);
    stepWeb(web, [card()], [card()], view, 100 + when, rand);
    assert.equal(web.spiders.length, 1);
  }
}

// --- in a preview it comes ten to twenty seconds after the map or the preview came up, whichever was last --
{
  /** When the first comes out on a map opened at 100, the preview having come up as `preview` says of the time. */
  const first = (chance: number, preview: (t: number) => number): number => {
    const web = emptyWeb();
    for (let t = 100; t < 400; t += 0.1) { stepWeb(web, [card()], [card()], view, t, () => chance, preview(t)); if (web.spiders.length) return t - 100; }
    return Infinity;
  };
  const near = (got: number, want: number) => assert.ok(Math.abs(got - want) < 0.3, `${got}, not ${want}`);
  near(first(0, () => 98), 10);
  near(first(0.999, () => 98), 20);
  near(first(0, () => 3), 10);
  near(first(0, (t) => (t < 130 ? NONE : 130)), 40);
  near(first(0, (t) => (t < 105 ? 98 : NONE)), 65);
  // After the first, the shipping rhythm.
  const web = emptyWeb();
  for (let i = 0; i <= 160; i++) stepWeb(web, [card()], [card()], view, i / 10, half, 0);
  assert.equal(web.spiders.length, 1);
  assert.ok(Math.abs(web.next! - 15 - 105) < 0.2);
}

// --- it hangs from the card's bottom edge, goes down, hangs, climbs back and is gone --
{
  const rects = [card()], web = spun(rects), s = web.spiders[0]!;
  assert.equal(s.y, 150);
  assert.ok(s.x > 100 && s.x < 300 && Math.abs(s.x - 200) > 20, "clear of the middle, where a line joins the card");
  assert.equal(dropOf(s, 60), 0);
  let last = 0, deepest = 0, turned = false, t = 60;
  for (; dropOf(s, t) !== null; t += 0.033) {
    const d = dropOf(s, t)!;
    assert.ok(Math.abs(d - last) < 3, "no jump between two frames");
    if (d < last) turned = true;
    if (turned) assert.ok(d <= last, "once it climbs it does not go down again");
    last = d;
    deepest = Math.max(deepest, d);
  }
  assert.equal(deepest, s.len);
  assert.ok(last < 1, "it is home before it goes");
  run(web, rects, 60, t + 0.1);
  assert.equal(web.spiders.length, 0);
}

// --- its pace: down in no hurry, a rest of nine seconds, up a little faster, home in a dash --
{
  const s: Spider = { key: "a", dx: 0, len: 84, born: 0, x: 0, y: 0, x0: 0, y0: 0 };
  const times = Array.from({ length: 3000 }, (_, i) => i / 100), at = (t: number) => dropOf(s, t);
  const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) < 0.15, `${what}: ${got}, not ${want}`);
  const down = times.find((t) => at(t) === 84)!, up = times.find((t) => t > down && at(t)! < 84)!, home = times.find((t) => at(t) === null)!;
  // It rests after its last drop too, so it is at full length a little before it hangs.
  near(down, 5.4, "down");
  near(up, 15, "sets off home");
  near(home - up, 4.2, "home");
  const scared = { ...s, fled: 10, from: 75 };
  near(dropOf(scared, 10.2)!, 45, "a fifth of a second later");
  assert.equal(dropOf(scared, 10.5), null, "half a second, however far down");
}

// --- the next one: after 70 to 140 seconds, or, one time in four, a second after 3 to 6 --
{
  // The lots a spider coming out draws: its place, its length, whether a second follows, and when.
  for (const [lots, wait] of [[[0, 0, 0.25, 0], 70], [[0, 0, 0.99, 0.999], 140], [[0, 0, 0.24, 0], 3], [[0, 0, 0, 0.999], 6]] as const) {
    const web = emptyWeb();
    run(web, [card()], 0, 59.9, undefined, () => 0);
    let i = 0;
    stepWeb(web, [card()], [card()], view, 60, () => lots[i++]!);
    assert.equal(web.spiders.length, 1);
    assert.ok(Math.abs(web.next! - 60 - wait) < 0.1, `${web.next! - 60} is not ${wait}`);
  }
}

// --- it moves while it goes down and is still while it hangs; its swing starts at nothing --
{
  const s: Spider = { key: "a", dx: 0, len: 84, born: 0, x: 0, y: 0, x0: 0, y0: 0 };
  assert.equal(moving(s, 0.5), true);
  assert.equal(moving(s, 8), false);
  assert.equal(swayOf(s, 5, 0), 0);
  for (let t = 0; t < 30; t += 0.1) assert.ok(Math.abs(swayOf(s, t, 84)) <= 4);
}

// --- never under a busy card, one with something close below, or one off the screen ---
{
  assert.equal(spun([card({ busy: true })]).spiders.length, 0);
  const below = card({ key: "b", y: 180, busy: true });
  assert.equal(spun([card(), below]).spiders.length, 0, "thirty units is no room");
  assert.equal(spun([card({ y: 760 })]).spiders.length, 0, "it would hang out of the view");
  assert.equal(spun([card({ x: -400 })]).spiders.length, 0);
  assert.equal(spun([card({ y: -60 })]).spiders.length, 0, "nor would the card it hangs from be seen");
  assert.equal(spun([card()], [card(), { x: 0, y: 190, w: 900, h: 20 }]).spiders.length, 0, "a frame's title is in the way too");
  const web = spun([card({ busy: true })]);
  assert.ok(web.next! > 60 && web.next! <= 65, "it looks again soon, not in every frame, when there is nowhere to hang");
}

// --- a thread keeps off a card's corners and off its middle --------------------------------
for (const chance of [0, 0.3, 0.6, 0.999]) {
  const web = emptyWeb();
  for (let t = 0; t <= 180 && web.spiders.length === 0; t += 0.1) stepWeb(web, [card()], [card()], view, t, () => chance);
  const part = web.spiders[0]!.dx / 200;
  assert.ok(part > 0.1 && part < 0.9 && Math.abs(part - 0.5) > 0.1, `${part} of the way along`);
}

// --- the longest thread still stops clear of what is below ----------------------------
{
  const below = card({ key: "b", y: 250, busy: true });
  for (let i = 0; i < 1; i += 0.05) {
    const web = emptyWeb();
    for (let t = 0; t <= 180 && web.spiders.length === 0; t += 0.1) stepWeb(web, [card(), below], [card(), below], view, t, () => i);
    const s = web.spiders[0]!;
    assert.ok(s.y + s.len + CLEAR <= 250 + 1e-6);
  }
  assert.equal(roomBelow(200, 150, [card(), below]), 100, "its own card is not in its way");
  assert.equal(roomBelow(200, 150, [card({ x: 200 + HALF })]), Infinity, "nor is one beside it");
}

// --- it runs home at once when its card gets busy, is moved, or loses the room below --
{
  const busy = card({ busy: true }), away = card({ x: 130 }), under = [card(), card({ key: "b", y: 200, busy: true })];
  // On its way down, at the end of its thread, and on its way back up.
  for (const [why, after] of [["busy", [busy]], ["moved", [away]]] as const) for (const when of [62, 70, 76.5]) {
    const web = spun([card()]), s = web.spiders[0]!;
    run(web, [card()], 60, when);
    const drop = dropOf(s, when)!;
    assert.ok(when === 70 ? drop === s.len : drop > 10 && drop < s.len - 10, `${drop} at ${when}`);
    stepWeb(web, after, after, view, when, half);
    assert.equal(s.fled, when, why);
    assert.equal(dropOf(s, when), drop, "from where it was");
    if (why === "moved") assert.equal(s.x, 130 + s.dx, "and it stays on its card");
    for (let t = when, last = drop; t < when + 1; t += 0.02) { const d = dropOf(s, t) ?? 0; assert.ok(d <= last, "only ever up"); last = d; }
    run(web, [...after], when, when + 1);
    assert.equal(web.spiders.length, 0, "home within a second");
  }
  // A card dragged so slowly that no single frame shows it.
  const slow = spun([card()]), s = slow.spiders[0]!;
  for (let i = 1; i <= 10; i++) stepWeb(slow, [card({ x: 100 + i * 0.1 })], [card()], view, 60 + i / 30, half);
  assert.ok(s.fled !== undefined, "a slow drag is noticed too");
  const web = spun([card()]);
  run(web, [card()], 60, 70);
  stepWeb(web, under, under, view, 70, half);
  assert.equal(web.spiders.length, 0, "nothing hangs over a card that was put under it");
  const gone = spun([card()]);
  stepWeb(gone, [], [], view, 61, half);
  assert.equal(gone.spiders.length, 0, "nor from a card that is gone");
}

// --- never more than two, never two on a card, and quiet most of the time -------------
{
  const rects = Array.from({ length: 12 }, (_, i) => card({ key: `c${i}`, x: (i % 4) * 240 + 10, y: Math.floor(i / 4) * 220 + 10 }));
  const web = emptyWeb();
  let seed = 7, most = 0, quiet = 0, n = 0;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  run(web, rects, 0, 3600, () => {
    most = Math.max(most, web.spiders.length);
    if (web.spiders.length === 0) quiet++;
    n++;
    assert.equal(new Set(web.spiders.map((s) => s.key)).size, web.spiders.length);
  }, rand);
  assert.equal(most, SPIDERS_MAX, "a second follows now and then");
  assert.ok(quiet / n > 0.7, `the map is empty most of the time (${(quiet / n).toFixed(2)})`);
}

// --- coming back to a hidden tab, none comes out at once: the next is a whole gap away -------
{
  const web = emptyWeb();
  run(web, [card()], 0, 5);
  run(web, [card()], 605, 605 + 104, () => assert.equal(web.spiders.length, 0));
  run(web, [card()], 709.1, 711);
  assert.equal(web.spiders.length, 1);
  // One that was not due yet keeps its time.
  const brief = emptyWeb();
  run(brief, [card()], 0, 5);
  const due = brief.next;
  stepWeb(brief, [card()], [card()], view, 10, half);
  assert.equal(brief.next, due);
}

// --- the still picture has one, the same however its cards are listed, or none ---------
{
  const a = card(), b = card({ key: "b", x: 500 });
  assert.deepEqual(stillSpider([a, b], [a, b]), stillSpider([b, a], [a, b]));
  assert.equal(stillSpider([a, b], [a, b])!.key, "a");
  assert.equal(stillSpider([], []), null);
  const busy = card({ busy: true });
  assert.equal(stillSpider([busy, b], [busy, b])!.key, "b", "under an idle card, though a busy one comes first");
  assert.equal(stillSpider([busy], [busy]), null);
  assert.equal(stillSpider([a, b], [a, b, { x: 0, y: 160, w: 400, h: 20 }])!.key, "b", "and under one with room");
  assert.equal(stillSpider([a, b], [a, b], "b")!.key, "b", "it stays where it was when an earlier card is idle again");
  assert.equal(stillSpider([a, { ...b, busy: true }], [a, b], "b")!.key, "a", "until its own is busy");
}

// --- the bat goes the whole way across, steadily, from either side, and then is gone ---
{
  for (const chance of [0.2, 0.8]) {
    const f = takeOff(view, [], 8, 10, () => chance);
    assert.equal(Math.min(f.x, f.to), -BAT_W * 8, "it starts and ends out of sight");
    assert.equal(Math.max(f.x, f.to), 1000);
    let last = batAt(f, 10)!, t = 10;
    for (; batAt(f, t); t += 0.033) {
      const at = batAt(f, t)!;
      assert.ok(Math.abs(at.x - last.x) < 4 && Math.abs(at.y - last.y) < 8);
      last = at;
    }
    assert.ok(t - 10 > 10 && t - 10 <= 20.1);
  }
  const wide = takeOff({ ...view, w: 5000 }, [], 8, 0, half);
  assert.equal(batAt(wide, 20.1), null, "a map zoomed far out is still crossed in twenty seconds");
}

// --- on the day the first bat comes after 2 to 4 minutes, in a preview after 10 to 20 seconds, the next after 4 to 8 minutes --
{
  /** When a bat sets off, over `secs` of the day. */
  const setsOff = (chance: number, secs: number, preview = NONE): number[] => {
    const sky = emptySky(), out: number[] = [];
    let was = false;
    for (let i = 0; i < secs * 10; i++) {
      const at = stepBat(sky, true, view, [], 8, i / 10, () => chance, preview);
      if (at && !was) out.push(i / 10);
      was = at !== null;
    }
    return out;
  };
  const near = (got: number[], want: number[]) => { assert.equal(got.length, want.length, String(got)); got.forEach((t, i) => assert.ok(Math.abs(t - want[i]!) < 0.3, `${t}, not ${want[i]}`)); };
  near(setsOff(0, 700), [120, 360, 600]);
  near(setsOff(0.999, 1000), [240, 720]);
  near(setsOff(0, 300, 0), [10, 250]);
  near(setsOff(0.999, 600, 0), [20, 500]);
  // A preview picked while the day's own bat is still minutes away brings one soon.
  const sky = emptySky();
  for (let i = 0; i < 500; i++) assert.equal(stepBat(sky, true, view, [], 8, i / 10, () => 0), null);
  stepBat(sky, true, view, [], 8, 50, () => 0, 50);
  assert.ok(Math.abs(sky.next! - 60) < 1e-6);
}

// --- there is no bat but on the day, none is left over from it, and none waits for a hidden tab --
{
  const sky = emptySky(), step = (day: boolean, t: number) => stepBat(sky, day, view, [], 8, t, half);
  const go = (day: boolean, from: number, to: number) => { let n = 0; for (let i = 0; from + i / 10 < to; i++) if (step(day, from + i / 10)) n++; return n; };
  assert.equal(go(false, 0, 100), 0);
  assert.equal(go(true, 100, 279.9), 0, "its time runs from when the day began");
  assert.ok(go(true, 280, 285) > 40);
  assert.equal(go(false, 285, 290), 0, "the day is over, and so is the flight");
  assert.equal(go(true, 290, 469.9), 0, "the day begins anew");
  assert.ok(go(true, 470, 495) > 100);
  assert.equal(go(true, 1300, 1659), 0, "back after a quarter of an hour: a whole gap first");
  assert.ok(go(true, 1659, 1662) > 10);
}

// --- it takes the emptier height, and what touches a card is behind it -----------------
{
  let i = 0;
  const heights = [0.2, 0.1, 0.9, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1];
  const f = takeOff(view, [{ x: 0, y: 150, w: 900, h: 100 }], 8, 0, () => heights[i++]!);
  assert.ok(f.y > 500);
  assert.equal(behind(95, 110, 8, 14, [card()]), true);
  assert.equal(behind(90, 110, 8, 14, [card()]), false);
}

console.log("haunt: ok");
