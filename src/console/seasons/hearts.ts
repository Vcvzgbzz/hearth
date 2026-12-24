/**
 * Valentine's Day over the map: a card that has just finished work may let a
 * small heart go. Which finish does, and where the heart rises, is worked out
 * here, all in the map's own units; most finishes on a busy map send nothing.
 * A heart's way is settled as it leaves; it is gone early only when something
 * on the map has come to stand in it. Pure: the caller supplies the time and the chance.
 */
import type { Box, Rect, View } from "./mapView.js";

/** The room a heart takes. */
export const HEART_W = 24, HEART_H = 18;
/** Seconds from leaving the card to gone. */
export const LIFE = 5;
/** How far to either side it sways. */
export const SWAY = 4;

/**
 * `rest`: seconds before the same card may send another. `gap`: seconds between any two sends, which is
 * what bounds how many are in the air. `pair`: how often a second leaves beside the first.
 */
type Pace = { rest: number; gap: number; pair: number };
export const WEEK: Pace = { rest: 60, gap: 8, pair: 0 };
export const DAY: Pace = { rest: 25, gap: 4, pair: 0.3 };

const RISE = 56, LEAST_RISE = 20;
/** Clear space kept between a heart and the card it leaves, and whatever is above it. */
const CLEAR = 3;
const PLACES = 9;
/** Past this a thing beside a heart is no concern of its. */
const WIDE = 120;
/** With more than this many seconds since the last frame, the tab was hidden. */
const ASLEEP = 1;

/** `x` is its middle and `y` its foot as it leaves; it climbs `rise` over its life. */
export type Heart = { x: number; y: number; rise: number; born: number; phase: number };
/** `busy` is how each card last stood, `rests` when each may send again, `next` when any may, `last` the last frame. */
export type Hearts = { up: Heart[]; busy: Map<string, boolean>; rests: Map<string, number>; next: number; last: number };

export function noHearts(): Hearts {
  return { up: [], busy: new Map(), rests: new Map(), next: 0, last: -Infinity };
}

/** How far a heart whose middle is `x` can climb from a top edge at `y` before it meets one of `things`. */
export function climb(x: number, y: number, things: readonly Box[]): number {
  const half = HEART_W / 2 + SWAY + CLEAR;
  let ceiling = -Infinity;
  for (const b of things) {
    if (b.x < x + half && b.x + b.w > x - half && b.y < y) ceiling = Math.max(ceiling, b.y + b.h);
  }
  return Math.min(RISE, y - ceiling - HEART_H - 2 * CLEAR);
}

/** How far to the side of `x` the nearest of `things` along a climb of `rise` is. What ends the climb is over it, not beside it. */
function aside(x: number, y: number, rise: number, things: readonly Box[]): number {
  const top = y - rise - HEART_H - CLEAR;
  let near = WIDE;
  for (const b of things) {
    if (b.y < y && b.y + b.h > top) near = Math.min(near, Math.max(b.x - x, x - b.x - b.w, 0));
  }
  return near;
}

/**
 * Where along a card's top edge a heart has the most room, tried from a place of chance; null when
 * nowhere has enough. Of places with the same room above, the one furthest from what is beside it:
 * a title is as wide as its words, which can grow while a heart goes by.
 */
function place(card: Rect, things: readonly Box[], rand: () => number): { x: number; rise: number } | null {
  const span = card.w - HEART_W;
  if (span < 0) return null;
  const from = Math.floor(rand() * PLACES);
  let best: { x: number; rise: number; free: number } | null = null;
  for (let i = 0; i < PLACES; i++) {
    const x = card.x + HEART_W / 2 + (span * ((from + i) % PLACES)) / (PLACES - 1);
    const rise = climb(x, card.y, things);
    if (rise < LEAST_RISE) continue;
    const free = aside(x, card.y, rise, things);
    if (!best || rise > best.rise || (rise === best.rise && free > best.free)) best = { x, rise, free };
  }
  return best;
}

/** Whether any of `things` stands where a heart is at `t`. */
function met(h: Heart, t: number, things: readonly Box[]): boolean {
  const { x, y } = poseOf(h, t);
  return things.some((b) => b.x < x + HEART_W / 2 && b.x + b.w > x - HEART_W / 2 && b.y < y && b.y + b.h > y - HEART_H);
}

/**
 * One frame. Hearts that are done are dropped, and so is one that a card or a title has come to meet:
 * it does not come back when that has passed. A card seen to go from busy to idle sends one if it is
 * on screen, rested, and there is room above it. A finish that may not send is let pass, not saved
 * up; so is one that happened while nothing was drawn. `covers` is the text on the map that is no card.
 */
export function step(field: Hearts, rects: readonly Rect[], covers: readonly Box[], view: View, t: number, pace: Pace, rand: () => number): void {
  const things = [...rects, ...covers], awake = t - field.last < ASLEEP;
  field.last = t;
  field.up = field.up.filter((h) => t - h.born < LIFE && !met(h, t, things));
  const done: Rect[] = [];
  const live = new Set<string>();
  for (const r of rects) {
    live.add(r.key);
    if (field.busy.get(r.key) && !r.busy && awake) done.push(r);
    field.busy.set(r.key, r.busy);
  }
  for (const key of field.busy.keys()) if (!live.has(key)) field.busy.delete(key);
  for (const [key, until] of field.rests) if (until <= t) field.rests.delete(key);

  for (const r of done) {
    if (t < field.next) return;
    if (field.rests.has(r.key)) continue;
    if (r.x < view.x || r.x + r.w > view.x + view.w || r.y < view.y || r.y > view.y + view.h) continue;
    const at = place(r, things, rand);
    if (!at) continue;
    field.up.push({ x: at.x, y: r.y - CLEAR, rise: at.rise, born: t, phase: rand() * 6.283 });
    field.rests.set(r.key, t + pace.rest);
    field.next = t + pace.gap;
    if (rand() >= pace.pair) continue;
    // The second of a pair leaves a little later, beside the first, if there is room for it there.
    const x = at.x + (at.x > r.x + r.w / 2 ? -1 : 1) * (HEART_W + 2 * SWAY + CLEAR);
    const rise = Math.min(at.rise, climb(x, r.y, things)) * 0.8;
    if (rise >= LEAST_RISE && x - HEART_W / 2 >= r.x && x + HEART_W / 2 <= r.x + r.w) {
      field.up.push({ x, y: r.y - CLEAR, rise, born: t + 0.8, phase: rand() * 6.283 });
    }
  }
}

/** Where a heart is at `t`, its middle and its foot, and how strongly it shows: nothing at either end of its life. */
export function poseOf(h: Heart, t: number): { x: number; y: number; alpha: number } {
  const a = Math.max(0, Math.min(1, (t - h.born) / LIFE));
  const x = h.x + SWAY * (Math.sin(h.phase + a * 8) - Math.sin(h.phase) * (1 - a)) * Math.min(1, a * 4) * 0.5;
  return { x, y: h.y - h.rise * a, alpha: Math.min(1, a * 8) * Math.min(1, (1 - a) * 2.2) };
}
