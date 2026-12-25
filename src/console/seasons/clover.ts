/**
 * Clover on the map: it grows along the top edge of the cards that are left
 * alone and wilts off the busy ones. Each card's spots come from its own key,
 * so they are the same in every frame and on every visit. Pure: the caller
 * supplies the time that has passed and the chance, so it can be tested
 * without a browser.
 */
import type { Box, Rect } from "./mapView.js";

/** The most clovers on one card, and the least room each is given. */
export const MOST = 3, ROOM = 45;
/** How far in from a card's ends clover stays, clear of its round corners. */
export const INSET = 14;
/** The least height of a card clover grows on: a chip is lower, and stands too close under a title or another chip. */
export const CARD_H = 40;
/** Seconds: when the last spot sprouts, how long one takes to be whole, and how long wilting takes. */
export const LAST_SPROUT = 75, GROWN = 20, WILT = 2;
/** How many times as fast clover comes back on a card that has been busy. */
export const REGROW = 4;
/** The least growing an idle card has behind it when it is first seen, as a share of all there is; the most is all but whole. */
export const START = 1 / 3;
/** How far one reaches to either side of its spot and above the edge, in units. */
export const HALF_W = 5, TALL = 9.6;
/** Seconds before the first four-leaf clover, by the calendar and in a preview, and how long one lasts. */
export const LUCK_FIRST = 100, LUCK_SOON = 12, LUCK_LASTS = 60;
const STEM = 6, LEAF_AT = 7, REST_AT = 14, LEAF = 5, LUCK_FADE = 2;

/** Where on a card's top edge one grows, from its left; when it sprouts; which way it leans, -1 to 1. */
export type Spot = { x: number; sprouts: number; lean: number };
/** How far each part of one has come, 0 to 1: the stem, its first leaf, the other two, a fourth; and how far it has wilted. */
export type Plant = { x: number; lean: number; stem: number; leaf: number; rest: number; fourth: number; wilt: number };
/** `beds` is each card's seconds of growing and of wilting, and whether it has been busy; `luck` the one four-leaf clover, and `next` the wait for another. */
export type Field = { beds: Map<string, { age: number; wilt: number; worked: boolean }>; luck: { key: string; spot: number; age: number } | null; next: number };

export function emptyField(): Field {
  return { beds: new Map(), luck: null, next: LUCK_FIRST };
}

/** A card's own lots, in [0, 1): the same run of them every time for the same key. */
function lotsOf(key: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x9e3779b9) | 0;
    let x = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
    return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
  };
}

/**
 * How long an idle card has been growing when it is first seen. It is the card's own, from its key, so
 * the map is partly green as it opens and the same on every visit, with nothing kept in between.
 */
export function startOf(key: string): number {
  return (START + (1 - START) * lotsOf(`${key} start`)()) * (LAST_SPROUT + GROWN);
}

/** One to MOST spots, unevenly spaced and never touching; none on a card with no room. */
export function spotsOf(key: string, w: number): Spot[] {
  const room = w - 2 * INSET;
  if (!(room > 0)) return [];
  const lot = lotsOf(key);
  const n = 1 + Math.floor(lot() * Math.max(1, Math.min(MOST, Math.floor(room / ROOM))));
  const each = room / n;
  return Array.from({ length: n }, (_, i) => ({ x: INSET + (i + 0.15 + 0.7 * lot()) * each, sprouts: LAST_SPROUT * lot(), lean: 2 * lot() - 1 }));
}

const ease = (from: number, over: number, at: number) => {
  const u = Math.max(0, Math.min(1, (at - from) / over));
  return u * u * (3 - 2 * u);
};

function plant(s: Spot, age: number, wilt: number, fourth: number): Plant {
  const a = age - s.sprouts;
  return { x: s.x, lean: s.lean, stem: ease(0, STEM, a), leaf: ease(LEAF_AT, LEAF, a), rest: ease(REST_AT, LEAF, a), fourth, wilt };
}

/** What stands on a card now; a spot that has not sprouted is left out. */
export function plantsOf(field: Field, r: Rect): Plant[] {
  const bed = field.beds.get(r.key);
  if (!bed) return [];
  const luck = field.luck?.key === r.key ? field.luck : null;
  const fourth = luck ? ease(0, LUCK_FADE, luck.age) * (1 - ease(LUCK_LASTS - LUCK_FADE, LUCK_FADE, luck.age)) : 0;
  return spotsOf(r.key, r.w).map((s, i) => plant(s, bed.age, bed.wilt / WILT, i === luck?.spot ? fourth : 0)).filter((p) => p.stem > 0);
}

/** What stands on a card where nothing moves: whole clovers if it is idle, none if it is busy. */
export function stillPlants(r: Rect): Plant[] {
  return r.busy || r.h < CARD_H ? [] : spotsOf(r.key, r.w).map((s) => plant(s, Infinity, 0, 0));
}

/** The blank foot of a line of text, under its letters: a hardware box's first card is so near its title that clover reaches into it. */
const FOOT = 2;

/** Whether a card or a title's letters lie on the clover that stands at `x` on an edge at `y`; its own card starts at `y`, so it does not. */
export function hidden(x: number, y: number, cards: readonly Box[], titles: readonly Box[]): boolean {
  const on = (foot: number) => (b: Box) => x + HALF_W > b.x && x - HALF_W < b.x + b.w && y > b.y && y - TALL < b.y + b.h - foot;
  return cards.some(on(0)) || titles.some(on(FOOT));
}

/**
 * One step of `dt` seconds, held to a quarter so a tab that slept does not come back to a jump. What a busy
 * card has wilts all the way, even if the card is idle again before it is gone, and then starts over.
 * With `lucky`, once in a long while a whole clover grows a fourth leaf for a time.
 */
export function step(field: Field, all: readonly Rect[], dt: number, lucky: boolean, rand: () => number): void {
  const d = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
  const rects = all.filter((r) => r.h >= CARD_H);
  const live = new Set<string>();
  for (const r of rects) {
    live.add(r.key);
    let bed = field.beds.get(r.key);
    if (!bed) field.beds.set(r.key, bed = { age: r.busy ? 0 : startOf(r.key), wilt: 0, worked: r.busy });
    if (bed.wilt > 0 || (r.busy && bed.age > 0)) {
      bed.wilt += d;
      if (bed.wilt >= WILT) { bed.age = bed.wilt = 0; bed.worked = true; }
    } else if (!r.busy) bed.age += bed.worked ? d * REGROW : d;
  }
  for (const key of field.beds.keys()) if (!live.has(key)) field.beds.delete(key);

  if (field.luck) {
    const bed = field.beds.get(field.luck.key);
    field.luck.age += d;
    if (lucky && bed && bed.age > 0 && field.luck.age < LUCK_LASTS) return;
    field.luck = null;
    field.next = 300 + 180 * rand();
  }
  if (!lucky) return;
  field.next -= d;
  if (field.next > 0) return;
  const whole = rects.flatMap((r) => {
    const bed = field.beds.get(r.key)!;
    return bed.wilt > 0 ? [] : spotsOf(r.key, r.w).flatMap((s, spot) => (bed.age - s.sprouts >= GROWN ? [{ key: r.key, spot, age: 0 }] : []));
  });
  field.luck = whole[Math.floor(rand() * whole.length)] ?? null;
}
