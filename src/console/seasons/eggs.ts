/**
 * Where Easter hides its eggs on the map: which cards have one, and where by
 * the card it lies. The cards' own keys decide, so the same cards have the
 * same eggs on every visit, and an egg goes where its card goes. All in the
 * map's own units. Pure, so it can be tested without a browser.
 */
import { lotOf } from "./lot.js";
import { around, type Box, type Rect } from "./mapView.js";

/** An egg's size as it is drawn. */
export const EGG_W = 32, EGG_H = 30;

export type Egg = {
  key: string;
  /** On the card's top edge near one end, looking out from behind a lower corner, or on the open map above or below the card. */
  place: "edge" | "peek" | "grass";
  /** The end of the card it is at, -1 the left, and how far in from that end. */
  side: -1 | 1;
  off: number;
  /** How far below the card's bottom edge its foot is, or above the top edge when negative. */
  gap: number;
  /** The egg's own number in [0, 1), for its paint. */
  lot: number;
};
/** What an egg keeps off: the cards, and the text that stands on the map itself. */
export type Ground = { rects: readonly Rect[]; covers: readonly Box[] };

/** The most eggs a map has in the week; the day adds up to DAY_MORE. */
export const WEEK_MOST = 6;
export const DAY_MORE = 3;
/** Shorter than this is a chip in a stack: only cards have eggs. */
const CARD_H = 40;
/** An egg leans a little out of its box, so it keeps this far off what is not its own card. */
const LEAN = 4;
/** How far a title over a card may reach. */
const TITLE_W = 200;
const PLACES = ["edge", "peek", "grass"] as const;

/** Where the middle of an egg's foot is, for where its card is now. */
export function footOf(e: Egg, r: Rect): { x: number; y: number } {
  return { x: e.side < 0 ? r.x + e.off : r.x + r.w - e.off, y: e.gap < 0 ? r.y + e.gap : e.place === "edge" ? r.y : r.y + r.h + e.gap };
}

function boxOf(e: Egg, r: Rect): Box {
  const f = footOf(e, r);
  return { x: f.x - EGG_W / 2, y: f.y - EGG_H, w: EGG_W, h: EGG_H };
}

const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Whether nothing but its own card stands where an egg is now: one that something was dragged onto is not drawn. */
export function clear(e: Egg, r: Rect, { rects, covers }: Ground): boolean {
  const box = boxOf(e, r);
  return [...rects.filter((o) => o.key !== r.key), ...covers].every((o) => !meet(box, around(o, LEAN)));
}

function eggAt(r: Rect, place: Egg["place"], turn: number): Egg {
  const lot = (what: string) => lotOf(`${what}${turn}:${place}:${r.key}`);
  const side = lot("side") < 0.5 ? -1 : 1;
  const base = { key: r.key, place, side, lot: lot("paint") } as const;
  if (place === "edge") return { ...base, off: 28 + 16 * lot("off"), gap: 0 };
  if (place === "peek") return { ...base, off: -3, gap: 6 };
  return { ...base, off: 20 + lot("off") * Math.max(0, r.w / 2 - 20), gap: lot("up") < 0.5 ? -(36 + 50 * lot("gap")) : 62 + 50 * lot("gap") };
}

/**
 * The eggs for these cards: up to three on a small map and up to WEEK_MOST on a large one, the day
 * adding up to DAY_MORE to the week's; fewer where there is no room. At most one to a card, the
 * three places taking turns.
 */
export function hide(ground: Ground, day: boolean): Egg[] {
  const cards = ground.rects.filter((r) => r.h >= CARD_H);
  const want = Math.min(WEEK_MOST, 3 + Math.floor(cards.length / 8)) + (day ? DAY_MORE : 0);
  // What a title says grows and shrinks as the node works, up to about a card's width: an egg beside
  // the words would come and go, so none is chosen where they may reach.
  const titles = ground.covers.map((c) => ({ ...c, w: Math.max(c.w, TITLE_W) }));
  const boxes: Box[] = [], out: Egg[] = [];
  const pick = (place: Egg["place"]): boolean => {
    const free = cards.filter((r) => !out.some((e) => e.key === r.key))
      .sort((a, b) => lotOf(`${place}:${a.key}`) - lotOf(`${place}:${b.key}`) || (a.key < b.key ? -1 : 1));
    for (const r of free) {
      for (let turn = 0; turn < 6; turn++) {
        const e = eggAt(r, place, turn), box = boxOf(e, r);
        if (!clear(e, r, { rects: ground.rects, covers: titles }) || boxes.some((b) => meet(b, box))) continue;
        out.push(e);
        boxes.push(box);
        return true;
      }
    }
    return false;
  };
  for (let i = 0; i < want; i++) {
    const from = i % PLACES.length;
    if (![0, 1, 2].some((k) => pick(PLACES[(from + k) % PLACES.length]!))) break;
  }
  return out;
}

/** Seconds a map that has just changed has to put its cards in their places, when it is not seen standing still. */
const SETTLE = 2;

/**
 * The eggs for each frame of a map. Chosen anew only when a card comes or goes or the day begins, so
 * a drag never moves an egg to another card; and only for cards that are in their places, which a map
 * just opened has yet to put there.
 */
export function hunt(): (now: Ground & { measured: number; t: number; still: boolean; day: boolean }) => readonly Egg[] {
  let eggs: Egg[] = [], known = "", stood = "", seen = -1, was = false, since = -Infinity;
  return ({ rects, covers, measured, t, still, day }) => {
    const looked = measured !== seen || day !== was;
    if (looked) {
      seen = measured;
      was = day;
      const now = `${day} ${rects.map((r) => r.key).sort().join(" ")}`;
      if (still) {
        if (now !== known) { known = now; since = t; }
      } else {
        // In their places: where they were when last measured.
        const stand = rects.map((r) => `${r.key} ${Math.round(r.x)} ${Math.round(r.y)} ${Math.round(r.h)}`).join();
        if (now !== known && stand === stood) { known = now; eggs = hide({ rects, covers }, day); }
        stood = stand;
      }
    }
    // With reduced motion a frame comes only when something moved, so each of the first few is taken.
    if (still && t - since < SETTLE) eggs = hide({ rects, covers }, day);
    return eggs;
  };
}
