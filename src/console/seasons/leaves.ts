/**
 * Leaves over the map: a few that swing down through the view, may come to
 * rest on the top edge of a card in their way if no title is in the way, burn
 * there while the card is busy, and are shed by a card that moves. All in the map's own units, so the
 * picture can be panned and zoomed under them. Pure: the caller supplies the
 * step and the chance, so it can be tested without a browser.
 */
import type { Box, Rect, View } from "./mapView.js";

/** Everything about a falling leaf but its age is settled when it lets go. `x`, `y` is where it began; `from` is the card it was shed by. */
export type Leaf = { x: number; y: number; fall: number; pace: number; phase: number; tone: 0 | 1; age: number; from?: string };
/** A leaf at rest: `dx` from its card's left edge to its middle, `up` 1 on top of others, `lie` 0 to 1 how it lies, `burn` how long it has burned, 0 if it has not caught. */
export type Rest = { dx: number; up: 0 | 1; lie: number; tone: 0 | 1; burn: number };
/** A spark off a burning leaf, by where it began. */
export type Spark = { x: number; y: number; age: number };
export type Leaves = {
  falling: Leaf[]; piles: Map<string, Rest[]>; sparks: Spark[];
  /** Where each card was last taken to stand. */
  at: Map<string, { x: number; y: number }>; seeded: boolean;
};

/** How far a leaf swings either way, and how far apart two must lie not to be one on the other. */
export const SWAY = 20, APART = 17;
/** How far above a card's edge the middle of a leaf at rest is, and how much higher one on top of it. */
export const SIT = 4, UPON = 7;
/** How long a leaf takes to burn, and a spark to go out, in seconds. */
export const BURN = 1.8, SPARK = 1.2;
/** How far a leaf reaches above its middle, and how far the letters of a title stay above the end of its box. */
const REACH = 5, CLEAR = 2;
const CEILING = 18;
/** How far past the ceiling shed leaves may take the count. */
const SPILL = 30;
/** The chance that a leaf meeting a card's top edge rests there; the rest fall on behind it. */
const SETTLE = 0.5;
/** The most that rest on one card. */
const MOST = 5;
/** The chance each second that a leaf on a busy card catches. */
const CATCH = 0.9;
/** How near the ends of a card a leaf may rest. */
const EDGE = 14;

export function noLeaves(): Leaves {
  return { falling: [], piles: new Map(), sparks: [], at: new Map(), seeded: false };
}

/** How many leaves a view carries: by its area, never past a ceiling. */
export function wantedLeaves(w: number, h: number): number {
  const n = Math.ceil((w * h) / 70000);
  return Number.isFinite(n) && w > 0 && h > 0 ? Math.min(CEILING, n) : 0;
}

/** Where a leaf is and how far through its swing, in radians: it dips through the middle and slows at each end. */
export function whereIs(f: Leaf): { x: number; y: number; swing: number } {
  const swing = f.phase + f.age * f.pace, s = Math.sin(swing);
  return { x: f.x + SWAY * s, y: f.y + f.age * f.fall - 0.7 * (f.fall / f.pace) * s * s, swing };
}

/** How many leaves a card of this width can hold. */
export const room = (w: number): number => Math.max(0, Math.min(MOST, Math.floor((w - EDGE) / 22)));

/** How many leaves may lie one on the other on this card without reaching a title above it. */
export function layers(r: Box, covers: readonly Box[]): 0 | 1 | 2 {
  const free = Math.min(Infinity, ...covers.filter((c) => c.y < r.y && c.x < r.x + r.w && c.x + c.w > r.x).map((c) => r.y - (c.y + c.h) + CLEAR));
  return free < SIT + REACH ? 0 : free < SIT + UPON + REACH ? 1 : 2;
}

/** Whether a leaf coming down at `dx` can rest, and how high: on the edge, on one other, or not at all. */
function perch(pile: readonly Rest[], dx: number, w: number, deep: number): 0 | 1 | null {
  if (dx < EDGE || dx > w - EDGE || pile.length >= room(w)) return null;
  const near = pile.filter((r) => Math.abs(r.dx - dx) < APART);
  const up = near.length === 0 ? 0 : near.some((r) => r.up === 1) ? null : 1;
  return up !== null && up < deep ? up : null;
}

function fresh(rand: () => number): Omit<Leaf, "x" | "y"> {
  return { fall: 13 + 8 * rand(), pace: 0.8 + 0.4 * rand(), phase: rand() * 6.283, tone: rand() < 0.5 ? 0 : 1, age: 0 };
}

const inside = (x: number, y: number, r: Rect) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/**
 * One step of `dt` seconds, held to a tenth: leaves come to rest on idle cards, burn on busy ones, and
 * are shed by a card that moves or that a title comes too near to. One that has caught stays and burns
 * out whatever its card does. The view is then topped up.
 */
export function stepLeaves(s: Leaves, rects: readonly Rect[], covers: readonly Box[], view: View, dt: number, rand: () => number): void {
  const d = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
  s.sparks = s.sparks.filter((p) => (p.age += d) < SPARK);
  const live = new Set<string>(), deep = new Map(rects.map((r) => [r.key, layers(r, covers)]));
  for (const r of rects) {
    live.add(r.key);
    const was = s.at.get(r.key), moved = !was || Math.abs(was.x - r.x) > 0.5 || Math.abs(was.y - r.y) > 0.5;
    const pile = (s.piles.get(r.key) ?? []).filter((q) => {
      if (q.burn > 0 || !(moved || q.up >= deep.get(r.key)!)) return true;
      if (was && s.falling.length < CEILING + SPILL) {
        s.falling.push({ ...fresh(rand), x: was.x + q.dx, y: was.y - SIT - q.up * UPON, phase: rand() < 0.5 ? 0 : Math.PI, tone: q.tone, age: 0, from: r.key });
      }
      return false;
    });
    // Only then is its place taken anew, so that a slow drag adds up to a move.
    if (moved) s.at.set(r.key, { x: r.x, y: r.y });
    for (const q of pile) {
      if (q.burn > 0) {
        const before = q.burn;
        q.burn += d;
        if (before < BURN / 3 && q.burn >= BURN / 3 && rand() < 0.5) s.sparks.push({ x: r.x + q.dx, y: r.y - 2 * SIT - q.up * UPON, age: 0 });
      } else if (r.busy && rand() < d * CATCH) q.burn = Math.max(d, 1e-3);
    }
    const left = pile.filter((q) => q.burn < BURN && q.dx <= r.w - EDGE / 2);
    // One whose support has burned away comes down onto the edge.
    for (const q of left) if (q.up === 1 && !left.some((o) => o !== q && o.up === 0 && Math.abs(o.dx - q.dx) < APART)) q.up = 0;
    if (left.length) s.piles.set(r.key, left); else s.piles.delete(r.key);
  }
  for (const key of s.at.keys()) if (!live.has(key)) { s.at.delete(key); s.piles.delete(key); }

  const bottom = view.y + view.h;
  let fromTop = 0;
  s.falling = s.falling.filter((f) => {
    const a = whereIs(f);
    f.age += d;
    const b = whereIs(f);
    for (const r of rects) {
      if (b.x < r.x || b.x >= r.x + r.w || !(a.y < r.y - SIT && b.y >= r.y - SIT)) continue;
      if (r.busy || f.from === r.key) continue;
      const pile = s.piles.get(r.key) ?? [], dx = b.x - r.x, up = perch(pile, dx, r.w, deep.get(r.key)!);
      if (up === null || rand() >= SETTLE) continue;
      s.piles.set(r.key, [...pile, { dx, up, lie: rand(), tone: f.tone, burn: 0 }]);
      fromTop++;
      return false;
    }
    // Only a leaf that fell out of the view comes back at its top; one the view moved away from is replaced anywhere.
    if (b.y > bottom + 14) { if (a.y <= bottom + 14) fromTop++; return false; }
    return b.x > view.x - 60 && b.x < view.x + view.w + 60 && b.y > view.y - 80;
  });

  const want = wantedLeaves(view.w, view.h);
  while (s.falling.length < want) {
    let x = view.x + rand() * view.w, y = view.y - 14 - rand() * 30;
    if (!s.seeded || fromTop <= 0) {
      for (let tries = 0; tries < 4; tries++) {
        const px = view.x + rand() * view.w, py = view.y + rand() * view.h;
        if (!rects.some((r) => inside(px, py, r))) { x = px; y = py; break; }
      }
    } else fromTop--;
    s.falling.push({ ...fresh(rand), x, y });
  }
  s.seeded = true;
}

/** Whether a card that lies across this one's top edge is in front of what rests on it at `dx`. */
export function behind(r: Box, dx: number, rects: readonly Box[]): boolean {
  const x = r.x + dx;
  return rects.some((b) => b.y < r.y && b.y + b.h > r.y && x + APART > b.x && x - APART < b.x + b.w);
}

/** The leaves on a card while nothing falls: a few, no more than `deep` high, and the same every time for the same key. */
export function stillPile(key: string, w: number, deep = 2): Rest[] {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
  const rand = () => { h = (h ^ (h << 13)) >>> 0; h = (h ^ (h >>> 17)) >>> 0; h = (h ^ (h << 5)) >>> 0; return h / 4294967296; };
  const out: Rest[] = [];
  for (let i = 0, n = Math.min(1 + Math.floor(rand() * 4), room(w)); i < n; i++) {
    const dx = EDGE + rand() * (w - 2 * EDGE), up = perch(out, dx, w, deep), lie = rand();
    if (up !== null) out.push({ dx, up, lie, tone: rand() < 0.5 ? 0 : 1, burn: 0 });
  }
  return out;
}
