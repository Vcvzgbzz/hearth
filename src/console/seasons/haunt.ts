/**
 * What moves over the map at Halloween: a spider that now and then lets itself
 * down on a thread from the bottom edge of an idle card, hangs a while and
 * climbs back, and the bat's way across. All in the map's own units, so the
 * picture can be panned and zoomed under it. Pure: the caller supplies the
 * time and the chance, so it can be tested without a browser.
 */
import type { Box, Rect, View } from "./mapView.js";

export type Spider = {
  /** Its card. */
  key: string;
  /** How far along the card it hangs, and how far down it goes. */
  dx: number;
  len: number;
  born: number;
  /** Where its thread leaves the card now, and where it did when it came out. */
  x: number;
  y: number;
  x0: number;
  y0: number;
  /** Once it is scared: when, and how far down it was. */
  fled?: number;
  from?: number;
};
/** `next` is when another spider may show itself, `last` the time of the step before, `preview` when the preview it goes by came up. */
export type Web = { spiders: Spider[]; next: number | null; last: number; preview: number };

/** The most there are on the whole map at once. */
export const SPIDERS_MAX = 2;
/** Half the width a spider is given, its sway included, and the room kept clear under it. */
export const HALF = 24, CLEAR = 18;
/** The shortest and the longest thread. */
const SHORT = 36, LONG = 120;
/** Units a second: letting itself down, climbing back, and climbing back scared. */
const DOWN = 14, UP = 20, SCURRY = 150;
/** Seconds it hangs. */
const HANG = 9;
/** Seconds from the map opening to the first: at least this long, and up to so much more. */
const FIRST = 60, FIRST_MORE = 120;
/** Seconds between one and the next, and, in a preview, to the first of anything: this long, and up to twice it. */
const GAP = 70, SOON = 10;
/** A step this many seconds after the one before comes from a tab that was hidden. */
const AWAY = 1;
/** When the preview came up, if there is none: anything this long ago. */
const NONE = -1e6;

export const emptyWeb = (): Web => ({ spiders: [], next: null, last: -Infinity, preview: NONE });

/** When the first is due, from `t`, when the map opened or a preview came up or ended. */
const firstAt = (t: number, preview: number, first: number, more: number, rand: () => number) =>
  t + (preview > NONE / 10 ? SOON + rand() * SOON : first + rand() * more);

/** Whether something due at `next` fell due while nobody was looking: it is put off, not waiting when they are back. */
const missed = (next: number, last: number, t: number) => t - last > AWAY && next > last && next <= t;

const smooth = (u: number) => u * u * (3 - 2 * u);
const unit = (u: number) => Math.max(0, Math.min(1, u));

/** How far down a spider is at `t`. It goes down in three drops with a rest after each, and is null once it is home. */
export function dropOf(s: Spider, t: number): number | null {
  if (s.fled !== undefined) {
    const left = (s.from ?? 0) - (t - s.fled) * SCURRY;
    return left > 0 ? left : null;
  }
  const age = Math.max(0, t - s.born), down = s.len / DOWN, up = s.len / UP;
  if (age < down) {
    const u = (age / down) * 3, k = Math.floor(u);
    return (s.len * (k + smooth(unit((u - k) / 0.7)))) / 3;
  }
  if (age < down + HANG) return s.len;
  const u = (age - down - HANG) / up;
  return u < 1 ? s.len * (1 - smooth(u)) : null;
}

/** Whether it is on its way down or up at `t`, rather than hanging or resting. */
export function moving(s: Spider, t: number): boolean {
  return Math.abs((dropOf(s, t + 0.05) ?? 0) - (dropOf(s, t) ?? 0)) > 0.05;
}

/** How far to the side it swings at `t`: nothing at the card, a little at the end of a long thread. */
export function swayOf(s: Spider, t: number, drop: number): number {
  return Math.sin((t - s.born) * 1.3) * 4 * unit(drop / LONG);
}

/** How far it is from (x, y), on a card's bottom edge, down to the first thing in a spider's way. */
export function roomBelow(x: number, y: number, blocks: readonly Box[]): number {
  let room = Infinity;
  for (const b of blocks) if (b.x < x + HALF && b.x + b.w > x - HALF && b.y + b.h > y + 1) room = Math.min(room, b.y - y);
  return Math.max(0, room);
}

/** Places along a card a thread can hang from: clear of the corners, and of the middle, where lines join it. */
const places = (w: number) => [0.18, 0.3, 0.7, 0.82].map((f) => f * w);

type Spot = { rect: Rect; dx: number; room: number };

function spots(rects: readonly Rect[], blocks: readonly Box[]): Spot[] {
  const out: Spot[] = [];
  for (const rect of rects) for (const dx of places(rect.w)) {
    const room = roomBelow(rect.x + dx, rect.y + rect.h, blocks) - CLEAR;
    if (room >= SHORT) out.push({ rect, dx, room });
  }
  return out;
}

function spin({ rect, dx }: Spot, len: number, t: number): Spider {
  const x = rect.x + dx, y = rect.y + rect.h;
  return { key: rect.key, dx, len, born: t, x, y, x0: x, y0: y };
}

/**
 * One step at `t`: scares the spiders whose card is busy, has moved or lost the room under it, takes
 * away those that are home or would hang over something, and when it is time lets another out under
 * an idle card, all of it on screen. `blocks` is all a thread may not cross; `preview` is previewBegan().
 */
export function stepWeb(web: Web, rects: readonly Rect[], blocks: readonly Box[], view: View, t: number, preview: number, rand: () => number): void {
  if (web.next === null || preview !== web.preview) web.next = firstAt(t, preview, FIRST, FIRST_MORE, rand);
  web.preview = preview;
  if (missed(web.next, web.last, t)) web.next = t + GAP + rand() * GAP;
  web.last = t;
  web.spiders = web.spiders.filter((s) => {
    const r = rects.find((x) => x.key === s.key), drop = dropOf(s, t);
    if (!r || drop === null) return false;
    const x = r.x + s.dx, y = r.y + r.h;
    const shifted = Math.abs(x - s.x0) > 0.5 || Math.abs(y - s.y0) > 0.5;
    s.x = x;
    s.y = y;
    const room = roomBelow(x, y, blocks);
    if (s.fled === undefined && (r.busy || shifted || room < s.len + CLEAR / 2)) { s.fled = t; s.from = drop; }
    return s.fled === undefined || room >= drop + CLEAR / 2;
  });
  if (t < web.next) return;
  if (web.spiders.length >= SPIDERS_MAX) { web.next = t + GAP; return; }
  const free = spots(rects, blocks).filter(({ rect, dx }) => {
    const x = rect.x + dx, y = rect.y + rect.h;
    return !rect.busy && !web.spiders.some((s) => s.key === rect.key)
      && x - HALF > view.x && x + HALF < view.x + view.w && y > view.y && y + SHORT + CLEAR < view.y + view.h;
  });
  // Nowhere to hang just now: look again shortly.
  if (free.length === 0) { web.next = t + 5; return; }
  const spot = free[Math.min(free.length - 1, Math.floor(rand() * free.length))]!;
  const most = Math.min(LONG, spot.room, view.y + view.h - spot.rect.y - spot.rect.h - CLEAR);
  web.spiders.push(spin(spot, SHORT + rand() * (most - SHORT), t));
  web.next = t + (web.spiders.length === 1 && rand() < 0.25 ? 3 + rand() * 3 : GAP + rand() * GAP);
}

/**
 * The one spider of a picture that does not move: under an idle card with room below, or null. It
 * stays with the card `at`, the one it had, while it can; else it takes the first by key.
 */
export function stillSpider(rects: readonly Rect[], blocks: readonly Box[], at?: string): Spider | null {
  const before = (a: Rect, b: Rect) => (a.key === at ? true : b.key === at ? false : a.key < b.key);
  for (const rect of rects.filter((r) => !r.busy).sort((a, b) => (before(a, b) ? -1 : 1))) {
    const first = spots([rect], blocks)[0];
    if (first) return spin(first, Math.min(first.room, (SHORT + LONG) / 2), 0);
  }
  return null;
}

/** A bat's way across, fixed as it sets off: from `x` toward `to`, about the height `y`. */
export type Flight = { x: number; to: number; y: number; pace: number; born: number };
/** The size of the bat in cells, as in the smoke. */
export const BAT_W = 7, BAT_H = 2;

/** Seconds from the day beginning, or the map opening on it, to the first bat, and between one and the next: this long, and up to twice it. */
const BAT_FIRST = 120, BAT_GAP = 240;

/** A flight across `view`, at whichever of a few heights has the least in its way. */
export function takeOff(view: View, blocks: readonly Box[], cellW: number, t: number, rand: () => number): Flight {
  const wide = BAT_W * cellW, left = rand() < 0.5;
  let y = view.y + view.h / 2, least = Infinity;
  for (let i = 0; i < 8; i++) {
    const at = view.y + view.h * (0.15 + 0.7 * rand());
    let inWay = 0;
    for (const b of blocks) if (b.y < at + 40 && b.y + b.h > at - 40) inWay += Math.max(0, Math.min(b.x + b.w, view.x + view.w) - Math.max(b.x, view.x));
    if (inWay < least) { least = inWay; y = at; }
  }
  const from = left ? view.x - wide : view.x + view.w, to = left ? view.x + view.w : view.x - wide;
  // Across in twenty seconds at most, however far out the map is zoomed.
  return { x: from, to, y, pace: Math.max(64, (view.w + wide) / 20), born: t };
}

/** Where the bat's top left corner is at `t`, and whether its wings are up; null once it is across. */
export function batAt(f: Flight, t: number): { x: number; y: number; up: boolean } | null {
  const age = Math.max(0, t - f.born), gone = f.pace * age;
  if (gone >= Math.abs(f.to - f.x)) return null;
  const up = (age * 2.6) % 1 < 0.5;
  return { x: f.x + Math.sign(f.to - f.x) * gone, y: f.y + 22 * Math.sin(age * 1.3) + 12 * Math.sin(age * 3.1) + (up ? 2 : -2), up };
}

/** The bat in the air, if there is one; the rest as for `Web`. */
export type Sky = { flight: Flight | null; next: number | null; last: number; preview: number };

export const emptySky = (): Sky => ({ flight: null, next: null, last: -Infinity, preview: NONE });

/** One step of the bat's timetable at `t`: where it is, or null while there is none, as on any day but the holiday itself. */
export function stepBat(sky: Sky, day: boolean, view: View, blocks: readonly Box[], cellW: number, t: number, preview: number, rand: () => number): ReturnType<typeof batAt> {
  if (!day) { sky.flight = sky.next = null; return null; }
  if (sky.next === null || preview !== sky.preview) sky.next = firstAt(t, preview, BAT_FIRST, BAT_FIRST, rand);
  sky.preview = preview;
  if (missed(sky.next, sky.last, t)) sky.next = t + BAT_GAP * (1 + rand());
  sky.last = t;
  if (!sky.flight && t >= sky.next) { sky.flight = takeOff(view, blocks, cellW, t, rand); sky.next = t + BAT_GAP * (1 + rand()); }
  const at = sky.flight && batAt(sky.flight, t);
  if (!at) sky.flight = null;
  return at;
}

/** Whether a glyph's box touches any of `blocks`, and so is behind it. */
export function behind(x: number, y: number, w: number, h: number, blocks: readonly Box[]): boolean {
  return blocks.some((b) => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y);
}
