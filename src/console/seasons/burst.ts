/**
 * Fireworks over the Topology map, in the map's own units: when each goes up,
 * where it can open clear of the cards and the text, its shell's climb, and
 * where each spark is at each moment. Pure: the caller supplies the time and
 * the chance, and what a firework is drawn by is settled when its shell leaves.
 */
import type { Box, View } from "./mapView.js";

/** One character of a burst, about its centre; `tone` is which of the holiday's two colours. */
export type Spark = { x: number; y: number; glyph: string; bright: number; tone: 0 | 1 };

/**
 * One way a shell can open. `sparks` gives what shows `s` seconds after it opened, up to `life`,
 * from `lots`, this firework's own `draws` numbers in [0, 1); `reach` is its radius.
 */
export type Form = { life: number; draws: number; sparks: (lots: readonly number[], s: number, reach: number) => Spark[] };

/** Seconds a shell climbs. */
export const RISE = 1.1;

/** Where a shell is, `a` seconds after it left `from` for `to`: quick, and slowing as it gets there. */
export function climb(from: number, to: number, a: number): number {
  const left = 1 - Math.min(1, Math.max(0, a / RISE));
  return to + (from - to) * left * left;
}

const smooth = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** A streak's glyph for the way it flies, y down. */
export const slant = (angle: number): string => "-\\|/"[((Math.round(angle / (Math.PI / 4)) % 4) + 4) % 4]!;

const OUTER = 14, HEART = 5, LAST = 2.8;

/** The ring the smoke's firework opens in: streaks that spread, cool to specks, sink a little and go out. */
export const RING: Form = {
  life: LAST,
  draws: OUTER + HEART,
  sparks(lots, s, reach) {
    const out: Spark[] = [];
    lots.forEach((lot, i) => {
      const heart = i >= OUTER;
      const angle = 2 * Math.PI * (heart ? (i - OUTER + 0.6 * lot) / HEART : (i + 0.4 * lot) / OUTER);
      const r = reach * (heart ? 0.45 : 0.85 + 0.15 * lot);
      const cool = s + 0.5 * lot;
      const glow = (1 - smooth(1.2, LAST, cool)) * (cool > 1.3 ? 0.75 + 0.25 * Math.sin(s * 17 + lot * 40) : 1);
      if (glow <= 0) return;
      const spark = (ago: number, glyph: string, bright: number) => {
        const far = r * (1 - Math.exp(-3.5 * ago));
        out.push({ x: Math.cos(angle) * far, y: Math.sin(angle) * far + 3.5 * ago * ago, glyph, bright, tone: heart ? 1 : 0 });
      };
      // While it still flies fast it sheds two specks behind it, gone as it slows.
      const shed = 1 - smooth(0.3, 0.7, s);
      if (shed > 0) for (const k of [2, 1]) if (s > k * 0.09) spark(s - k * 0.09, "·", glow * shed * 0.5 / k);
      spark(s, cool < 0.8 ? slant(angle) : cool < 1.4 ? "+" : cool < 2.1 ? "·" : "˙", glow);
    });
    return out;
  },
};

const STREAKS = 9, TAIL = 2.1, HANGS = 5.2;
// The set moments, from the first, at which a willow's streak sheds a speck, further apart as it slows.
const shedAt = (m: number) => 0.4 * (Math.exp(0.2 * m) - 1);

/**
 * The willow the smoke's firework can open in: streaks that leave upward and outward, lose their
 * speed and sink, each trailing the specks it sheds, which stay where they were shed and go out.
 */
export const WILLOW: Form = {
  life: HANGS,
  draws: STREAKS,
  sparks(lots, s, reach) {
    const out: Spark[] = [];
    lots.forEach((lot, i) => {
      const angle = Math.PI * (-0.06 + (1.12 * (i + 0.25 + 0.5 * lot)) / STREAKS);
      const vx = Math.cos(angle) * reach * (0.8 + 0.2 * lot), vy = -Math.sin(angle) * reach * (0.8 + 0.2 * lot);
      const glow = 1 - smooth(2.6, HANGS, s + 0.7 * lot);
      if (glow <= 0) return;
      const spark = (ago: number, bright: number, shed: number) => {
        const slow = Math.exp(-2.4 * ago), sink = 0.45 * reach;
        const way = Math.atan2(vy * 2.4 * slow + sink * (1 - slow), vx * 2.4 * slow);
        out.push({
          x: vx * (1 - slow), y: vy * (1 - slow) + sink * (ago - (1 - slow) / 2.4),
          glyph: shed > 0.8 ? "˙" : shed > 0.5 ? "·" : slant(way), bright, tone: shed > 0 ? 0 : 1,
        });
      };
      for (let m = 1; shedAt(m) < s - 0.06; m++) {
        const shed = (s - shedAt(m)) / TAIL;
        if (shed < 1) spark(shedAt(m), glow * 0.9 * (1 - shed), shed);
      }
      spark(s, glow, 0);
    });
    return out;
  },
};

// Half a glyph: what is drawn by its middle stays this far from a box.
const HALF = 7;

/** How far a point is from the nearest box, less half a glyph; at 0 or less a glyph there would touch it. */
export function clear(x: number, y: number, boxes: readonly Box[]): number {
  let best = Infinity;
  for (const r of boxes) {
    const dx = Math.max(r.x - HALF - x, x - (r.x + r.w + HALF)), dy = Math.max(r.y - HALF - y, y - (r.y + r.h + HALF));
    best = Math.min(best, dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy));
  }
  return best;
}

/**
 * Where in the view a burst of `reach` opens: a random spot in its upper part with room for all of it
 * as it opens, or the roomiest of those tried; its last dim sparks may still sink out of sight behind
 * a box. Null when even that would lose half the burst.
 */
export function spot(view: View, boxes: readonly Box[], reach: number, rand: () => number): { x: number; y: number } | null {
  if (!(view.w > reach * 2.4 && view.h > reach * 4)) return null;
  let best: { x: number; y: number } | null = null, most = reach * 0.5;
  for (let i = 0; i < 60; i++) {
    const x = view.x + reach * 1.2 + rand() * (view.w - reach * 2.4);
    const y = view.y + reach * 1.2 + rand() * (view.h * 0.65 - reach * 1.2);
    const room = clear(x, y, boxes);
    if (room >= reach) return { x, y };
    if (room > most) { most = room; best = { x, y }; }
  }
  return best;
}

/**
 * When fireworks go up, in seconds. `first` is the least from the map's opening to the first; in a
 * preview that comes soon instead. `week` and `day` are the usual time from one to the next. `volley`
 * is when each of the shells that mark the day leaves, from when the map is first seen on it.
 */
export type Pace = { first: number; week: number; day: number; volley: readonly number[] };

/** One firework: its shell leaves the height `from` at the moment `at` and opens at (x, y). `flip` swaps its two tones. */
export type Rocket = { x: number; y: number; from: number; at: number; reach: number; flip: boolean; form: Form; lots: number[] };

/** What outlives a walk to another page: when the day was last marked, and until when a new moment is still the same day's. */
export type Marked = { at: number; settling: number };
export const unmarked = (): Marked => ({ at: -Infinity, settling: -Infinity });

/**
 * One map's fireworks, from its opening on: those up, when each shell of a volley is due, when the
 * next one is, and when a preview was last seen to come up.
 */
export type Sky = { up: Rocket[]; due: number[]; next: number; seen: number };
export const emptySky = (): Sky => ({ up: [], due: [], next: -1, seen: -Infinity });

/**
 * A frame, at `t` seconds. `today` is whether the holiday's day is on, `began` when it began if that
 * was seen, and `previewed` when the preview that shows came up, each else far in the past. `boxes` is
 * everything to keep clear of, `forms` how a shell that leaves now can open, and `still` reduced
 * motion, with which there are none.
 */
export type Moment = { t: number; today: boolean; began: number; previewed: number; still: boolean; view: View; boxes: readonly Box[]; forms: readonly Form[] };

/** The most that can be up at once. */
export const UP = 5;
// A preview's day begins anew once the smoke has compiled for it, which is not a second day.
const SETTLE = 10;
// Below this a moment is far in the past: there was none.
const NEVER = -1e5;

/** Brings `sky` to this moment, letting go the shells that are due, and gives the fireworks that are up. */
export function tend({ first, week, day, volley }: Pace, marked: Marked, sky: Sky, now: Moment, rand: () => number): readonly Rocket[] {
  const { t, today, began, previewed, still, view, boxes, forms } = now;
  if (still) return [];
  sky.up = sky.up.filter((r) => t - r.at < RISE + r.form.life);
  const launch = () => {
    const reach = 38 + 10 * rand();
    const taken = sky.up.map((r) => ({ x: r.x - r.reach, y: r.y - r.reach, w: 2 * r.reach, h: 2 * r.reach }));
    const at = sky.up.length < UP ? spot(view, [...boxes, ...taken], reach, rand) : null;
    if (!at) return;
    const form = forms[Math.floor(rand() * forms.length)]!;
    sky.up.push({ ...at, from: view.y + view.h * 0.96, at: t, reach, flip: rand() < 0.5, form, lots: Array.from({ length: form.draws }, rand) });
  };
  if (!today) { sky.due = []; marked.settling = -Infinity; }
  // The first after the map opens, or after a preview comes up, unless the volley it set off is that.
  const opening = sky.next < 0;
  if (opening) sky.next = previewed > NEVER ? t + 10 + 10 * rand() : t + first + 20 * rand();
  else if (previewed > NEVER && previewed > sky.seen && t >= marked.settling) sky.next = t + 10 + 10 * rand();
  if (previewed > sky.seen) sky.seen = t;
  if (today && began > marked.at) {
    if (t >= marked.settling) {
      // The day's own pace starts with it, once its volley is over.
      const next = t + Math.max(0, ...volley) + day * (0.7 + 0.6 * rand());
      if (volley.length > 0) sky.next = next;
      else if (!opening) sky.next = Math.min(sky.next, next);
      sky.due = volley.map((s) => t + s);
      marked.settling = t + SETTLE;
    }
    marked.at = t;
  }
  // A shell whose time passed while the tab was hidden does not go up late.
  while (sky.due.length > 0 && t >= sky.due[0]!) if (t - sky.due.shift()! < 1) launch();
  if (t >= sky.next) { launch(); sky.next = t + (today ? day : week) * (0.7 + 0.6 * rand()); }
  return sky.up;
}
