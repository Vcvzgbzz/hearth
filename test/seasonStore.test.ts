/**
 * What the page remembers of the holidays: the choice, what shows, and the
 * moment the day began, through midnight, a sleeping tab, another tab's choice
 * and a walk to another page.
 */
import assert from "node:assert/strict";

import { HOLIDAYS, type Choice, type Season } from "../src/console/season.js";

type Store = {
  getChoice(): Choice; setChoice(c: Choice): void; getSeason(): Season | null; getToday(): Season | null;
  subscribeSeason(fn: () => void): () => void; dayBegan(): number; previewBegan(): number; seasonShown(t: number): void;
  keepHolidays(kept: readonly string[]): void;
};

// --- a page of our own: its clock, its storage, its document --------------------------------
const RealDate = Date;
let wall = 0, page = 0;
class FakeDate extends RealDate {
  constructor(...a: unknown[]) { super(...(a.length ? a : [wall]) as [number]); }
  static override now() { return wall; }
}
let stored: string | null = null;
const storage = { getItem: () => stored, setItem: (_: string, v: string) => { stored = v; }, removeItem: () => { stored = null; } };
let heard: Record<string, ((e?: unknown) => void)[]> = {};
let timers: { at: number; fn: () => void }[] = [];
const hear = (type: string, fn: (e?: unknown) => void) => { (heard[type] ??= []).push(fn); };
const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const realTimeout = globalThis.setTimeout;
const doc = { hidden: false, addEventListener: hear };

let nth = 0;
/** A page opened at a local time, with a choice already stored or none, on a node that keeps `kept`, or has yet to say. */
async function open(at: Date, choice: string | null = null, kept: readonly string[] | null = HOLIDAYS): Promise<Store> {
  wall = at.getTime(); page = 1; stored = choice; heard = {}; timers = [];
  put("Date", FakeDate);
  put("localStorage", storage);
  put("document", doc);
  put("addEventListener", hear);
  put("performance", { now: () => page * 1000 });
  put("setTimeout", (fn: () => void, ms: number) => { timers.push({ at: wall + ms, fn }); return timers.length; });
  // A module of its own for each page, by a path the test's own compile does not follow.
  const path = `../src/console/seasonStore.js?page=${nth++}`;
  const s = await import(path) as Store;
  if (kept) s.keepHolidays(kept);
  return s;
}
/** Time goes by, and the timers that fall due run. */
function wait(seconds: number): void {
  const until = wall + seconds * 1000, from = wall, p0 = page;
  for (;;) {
    const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
    if (!due) break;
    timers.splice(timers.indexOf(due), 1);
    wall = due.at; page = p0 + (wall - from) / 1000;
    due.fn();
  }
  wall = until; page = p0 + seconds;
}
const fire = (type: string, e?: unknown) => { for (const fn of heard[type] ?? []) fn(e); };
const local = (y: number, m: number, d: number, h = 12, min = 0) => new RealDate(y, m - 1, d, h, min);
const PAST = -1e5;
const HOUR = 3600;

// --- midnight: the day begins, everyone hears of it once, and it is a moment --------------------
{
  const s = await open(local(2026, 12, 31, 23));
  let calls = 0;
  const off = s.subscribeSeason(() => { calls++; });
  assert.deepEqual(s.getSeason(), { holiday: "new-year", day: false });
  assert.ok(s.dayBegan() < PAST, "no day has begun");
  const held = s.getSeason();
  fire("focus");
  assert.equal(calls, 0, "a look that finds nothing new tells no one");
  assert.equal(s.getSeason(), held, "and what shows is the same object");
  wait(HOUR + 60);
  assert.equal(calls, 1);
  assert.deepEqual(s.getSeason(), { holiday: "new-year", day: true });
  assert.equal(s.dayBegan(), 1 + HOUR, "it began at midnight, on the page's own clock");
  // The day goes on: a toggle off and on, or a page of the console opened anew, does not begin it again.
  wait(15 * HOUR);
  s.setChoice("off");
  assert.equal(s.getSeason(), null);
  assert.ok(s.dayBegan() < PAST, "nothing shows, so nothing has begun");
  s.setChoice("auto");
  assert.equal(s.dayBegan(), 1 + HOUR);
  s.seasonShown(page);
  assert.equal(s.dayBegan(), 1 + HOUR, "nor does a smoke that comes up in the afternoon");
  off();
  const was = calls;
  s.setChoice("off");
  assert.equal(calls, was, "one that stopped listening hears nothing");
  s.setChoice("auto");
  wait(9 * HOUR);
  assert.equal(s.getSeason(), null, "the next midnight ends it");
  assert.ok(s.dayBegan() < PAST);
}

// --- a page opened during the day did not see it begin ---------------------------------------------
{
  const s = await open(local(2027, 1, 1, 15));
  s.subscribeSeason(() => {});
  assert.deepEqual(s.getSeason(), { holiday: "new-year", day: true });
  assert.ok(s.dayBegan() < PAST);
  s.setChoice("off");
  s.setChoice("auto");
  assert.ok(s.dayBegan() < PAST, "and turning the touches off and on does not make it");
}

// --- a day that begins while the touches are off, or another holiday is held on, still began then ---
{
  const s = await open(local(2026, 12, 24, 23), "off");
  s.subscribeSeason(() => {});
  wait(2 * HOUR);
  s.setChoice("auto");
  assert.deepEqual(s.getSeason(), { holiday: "christmas", day: true });
  assert.equal(s.dayBegan(), 1 + HOUR);
}

// --- a preview of a day begins it when it is picked, whatever showed before ----------------------------
{
  const s = await open(local(2026, 12, 25, 15));
  s.subscribeSeason(() => {});
  wait(10);
  s.setChoice({ holiday: "new-year", day: true });
  assert.equal(s.dayBegan(), 11, "from one holiday's day to another's");
  // It counts from when its smoke is there to be seen, the first that is.
  wait(4);
  s.seasonShown(15);
  assert.equal(s.dayBegan(), 15);
  s.seasonShown(99);
  assert.equal(s.dayBegan(), 15, "a second smoke, or another page's, does not begin it again");
  wait(100);
  s.setChoice({ holiday: "new-year", day: true });
  assert.equal(s.dayBegan(), 115, "picking it again does");
  s.setChoice({ holiday: "new-year", day: false });
  assert.ok(s.dayBegan() < PAST, "a week has no such moment");
  s.seasonShown(130);
  s.setChoice("auto");
  assert.ok(s.dayBegan() < PAST, "and a preview that ends leaves the day as it was");
}

// --- a preview held on from before the page opened is not a moment ----------------------------------------
{
  const s = await open(local(2027, 5, 15), "christmas:day");
  assert.deepEqual(s.getSeason(), { holiday: "christmas", day: true });
  s.seasonShown(3);
  assert.ok(s.dayBegan() < PAST);
}

// --- another tab's choice is taken up here --------------------------------------------------------------------
{
  const s = await open(local(2026, 12, 20));
  let calls = 0;
  s.subscribeSeason(() => { calls++; });
  stored = "off";
  fire("storage", { key: "something.else" });
  assert.equal(calls, 0, "another key is none of ours");
  fire("storage", { key: "hearth.season" });
  assert.equal(s.getChoice(), "off");
  assert.equal(s.getSeason(), null);
  assert.equal(calls, 1);
  stored = "halloween:day";
  wait(20);
  fire("storage", { key: "hearth.season" });
  assert.equal(s.dayBegan(), 21, "a day picked there begins here too");
  wait(20);
  fire("storage", { key: "hearth.season" });
  assert.equal(s.dayBegan(), 21, "but the same choice heard again does not begin it anew");
  stored = null;
  fire("storage", { key: null });
  assert.equal(s.getChoice(), "auto", "storage cleared is the calendar again");
}

// --- a machine that slept through midnight finds out when the tab is looked at ----------------------------------
{
  const s = await open(local(2026, 12, 24, 22));
  s.subscribeSeason(() => {});
  timers = [];
  wall += 11 * HOUR * 1000;
  page += 30;
  doc.hidden = true;
  fire("visibilitychange");
  assert.equal(s.getSeason()?.day, false, "a hidden tab does not look");
  doc.hidden = false;
  fire("visibilitychange");
  assert.equal(s.getSeason()?.day, true);
}

// --- until the node has said which holidays it keeps, none shows ------------------------------------------------
{
  const s = await open(local(2026, 12, 25, 15), null, null);
  let calls = 0;
  s.subscribeSeason(() => { calls++; });
  assert.equal(s.getSeason(), null);
  s.keepHolidays(HOLIDAYS);
  assert.deepEqual(s.getSeason(), { holiday: "christmas", day: true });
  assert.equal(calls, 1);
  assert.ok(s.dayBegan() < PAST, "the day did not begin with the node's word");
  s.keepHolidays([...HOLIDAYS]);
  assert.equal(calls, 1, "the same word again changes nothing");
}

// --- one the operator has dropped does not show, by the calendar or as a preview ---------------------------------
{
  const s = await open(local(2026, 12, 24, 23), "halloween:day");
  s.subscribeSeason(() => {});
  assert.deepEqual(s.getSeason(), { holiday: "halloween", day: true });
  s.keepHolidays(["christmas"]);
  assert.equal(s.getChoice(), "auto", "a preview of it is as good as none, so there is none to end");
  assert.deepEqual(s.getSeason(), { holiday: "christmas", day: false });
  assert.ok(s.previewBegan() < PAST);
  assert.equal(stored, "halloween:day", "what the browser asked for is kept");
  assert.deepEqual(s.getToday(), { holiday: "christmas", day: false });
  s.keepHolidays([]);
  assert.equal(s.getSeason(), null);
  assert.equal(s.getToday(), null, "and the header has nothing to switch");
  wait(2 * HOUR);
  s.keepHolidays(["christmas"]);
  assert.deepEqual(s.getSeason(), { holiday: "christmas", day: true });
  assert.equal(s.dayBegan(), 1 + HOUR, "the day began at midnight, not when it was let back");
  s.setChoice("off");
  s.keepHolidays(HOLIDAYS);
  assert.equal(s.getSeason(), null, "a browser's own off still counts");
}

// --- a preview's moment: when it came up here, of a week as of a day ------------------------------------------------
{
  const s = await open(local(2026, 12, 25, 15));
  s.subscribeSeason(() => {});
  s.seasonShown(3);
  assert.ok(s.previewBegan() < PAST, "the calendar's own holiday has none");
  wait(10);
  s.setChoice({ holiday: "halloween", day: false });
  assert.equal(s.previewBegan(), 11, "picked");
  s.seasonShown(15);
  assert.equal(s.previewBegan(), 15, "it counts from when its smoke is there to be seen");
  assert.ok(s.dayBegan() < PAST, "and is no day's");
  s.seasonShown(40);
  assert.equal(s.previewBegan(), 15, "another page's smoke does not begin it again");
  wait(50);
  s.setChoice({ holiday: "halloween", day: true });
  assert.equal(s.previewBegan(), 61, "from the week to the day");
  s.seasonShown(62);
  assert.equal(s.previewBegan(), 62);
  assert.equal(s.dayBegan(), 62, "the two moments of a day picked here are one");
  s.setChoice({ holiday: "halloween", day: true });
  assert.equal(s.previewBegan(), 61, "picked again, it begins again");
  s.setChoice("auto");
  assert.ok(s.previewBegan() < PAST);
  s.setChoice("off");
  assert.ok(s.previewBegan() < PAST);
}

// --- a preview already held when the page opened comes up then; its day began long ago -------------------------------
{
  const s = await open(local(2027, 5, 15), "christmas:day");
  assert.equal(s.previewBegan(), 1);
  s.seasonShown(2.5);
  assert.equal(s.previewBegan(), 2.5);
  assert.ok(s.dayBegan() < PAST);
}

// --- the operator dropping a preview and letting it back begins the preview anew, but not its day ---------------------
{
  const s = await open(local(2027, 5, 15));
  s.setChoice({ holiday: "easter", day: true });
  s.seasonShown(4);
  wait(20);
  s.keepHolidays([]);
  s.keepHolidays(["easter"]);
  s.seasonShown(23);
  assert.equal(s.previewBegan(), 23);
  assert.equal(s.dayBegan(), 4);
}

// --- listeners are set up once, however many there are ------------------------------------------------------------
{
  const s = await open(local(2026, 12, 20));
  const offs = [1, 2, 3].map(() => s.subscribeSeason(() => {}));
  assert.equal(timers.length, 1);
  assert.equal(heard.storage?.length, 1);
  for (const off of offs) off();
}

put("setTimeout", realTimeout);
put("Date", RealDate);
console.log("seasonStore: ok");
