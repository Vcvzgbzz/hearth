/**
 * Independence Day: the show is the evening's alone, in the smoke and on the
 * map; what is in the air when it opens finishes, no act is met half way or cut
 * at midnight, and with reduced motion nothing is caught in the air.
 */
import assert from "node:assert/strict";

import { FIREWORK } from "../src/console/seasons/fireworks.js";
import { HOLIDAYS } from "../src/console/season.js";
import { independenceSmoke } from "../src/console/seasons/independenceSmoke.js";

const glsl = independenceSmoke.glsl;
const num = (name: string) => Number(new RegExp(`const float ${name}=([\\d.]+)`).exec(glsl)?.[1]);

// --- the smoke's schedule, by the shader's own text run as JavaScript ------------------------
type Shell = { up: number; seed: number; two: number; droop: boolean; week: boolean };
type Now = { uDay: number; uHour: number; uPreviewAt: number; uStill: number };
const mix = (x: number) => {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d); x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
};
const rollOf = (own: number) => (a: number, b: number, use: number) => (mix((a | 0) + mix((b | 0) + mix(own + use))) >>> 8) / 16777216;
const body = /void season\([^)]*\)\{([\s\S]*)\}\s*$/.exec(glsl)![1]!
  .replace(/\b(?:float|int|bool) (?=\w+=)/g, "let ").replace(/\bint\(/g, "Math.trunc(").replace(/\bfloat\(/g, "(").replace(/\b(\d+)u\b/g, "$1");
const run = new Function("t", "roll", "uDay", "uHour", "uPreviewAt", "uStill", "seen", `
  const {floor} = Math, mod = (x, y) => x - y * floor(x / y), c = 0; let b = 0, age = 0, kind = 0;
  const LATE = [${/LATE\[8\]=float\[8\]\(([^)]*)\)/.exec(glsl)![1]}];
  const first = (from) => { ${/float first\(float from\)\{(.*)\}/.exec(glsl)![1]} };
  const WEEK_FROM = ${num("WEEK_FROM")}, WEEK_EVERY = ${num("WEEK_EVERY")}, ACT_FROM = ${num("ACT_FROM")}, ACT_EVERY = ${num("ACT_EVERY")}, ACT_LONG = ${num("ACT_LONG")};
  const WILLOW_LIFE = ${num("WILLOW_LIFE")}, FW_LIFE = ${num("FW_LIFE")};
  const weekAt = () => true, actAt = () => false;
  const shell = (c, up, week, seed, two, droop) => seen.push({ up, week, seed, two, droop });
  ${body}`) as (t: number, roll: ReturnType<typeof rollOf>, uDay: number, uHour: number, uPreviewAt: number, uStill: number, seen: Shell[]) => void;
const inAir = (own: number, t: number, now: Now) => {
  const seen: Shell[] = [];
  run(t, rollOf(own), now.uDay, now.uHour, now.uPreviewAt, now.uStill, seen);
  return seen;
};
const LONG_AGO = -1e6;
const week: Now = { uDay: 0, uHour: 21, uPreviewAt: LONG_AGO, uStill: 0 }, evening: Now = { ...week, uDay: 1 };
/** A preview, of the week or the day, that came up at `at`. */
const preview = (uDay: number, at: number): Now => ({ ...week, uDay, uPreviewAt: at });
/** Every shell seen from `from` to `to`, by its seed: when it was first and last in the air, and in how many steps. */
function flights(own: number, from: number, to: number, now: (t: number) => Now) {
  const all = new Map<string, Shell & { first: number; last: number; from: number; steps: number }>();
  for (let i = Math.round(from * 20); i < to * 20; i++) {
    const t = i / 20;
    for (const s of inAir(own, t, now(t))) {
      const key = `${s.week}/${s.seed}`, was = all.get(key);
      if (was) { was.last = s.up; was.steps++; } else all.set(key, { ...s, first: s.up, last: s.up, from: t, steps: 1 });
    }
  }
  return [...all.values()];
}
const LIFE = num("FW_LIFE"), HANGS = num("WILLOW_LIFE");
/** Seen from its start to its end without a break. */
const whole = (f: ReturnType<typeof flights>[number]) => {
  const life = f.droop ? HANGS : LIFE;
  return f.first < 0.051 && f.last > life - 0.051 && f.steps >= life * 20 - 1;
};

// The week: one ring in each stretch, the first a minute or more after the page opened, or soon after a preview came up.
for (let own = 1; own <= 25; own++) for (const [now, first, late] of [[week, 60, 20], [preview(0, 3), 13, 10], [preview(0, 700.4), 710.4, 10]] as const) {
  const f = flights(own, 0, first + 640, () => now);
  assert.equal(f.length, 3);
  assert.ok(f.every((s) => s.week && !s.droop && whole(s)));
  f.forEach((s, i) => assert.ok(s.from >= first + 300 * i - 0.01 && s.from <= first + late + 300 * i + 0.06, `${s.from}`));
}

// The show: every three acts are four rings, a willow alone, and two rings with a willow, each whole and apart. The
// first is 13 to 23 seconds after a page opened in the evening, and 10 to 20 after a preview of the day came up.
for (let own = 1; own <= 12; own++) for (const [now, first] of [[evening, 13], [preview(1, 3), 13], [preview(1, 500.4), 510.4]] as const) {
  const f = flights(own, 0, first + 28 * 9, () => now);
  assert.ok(f.every((s) => !s.week && whole(s)));
  const acts = Array.from({ length: 9 }, (_, n) => f.filter((s) => Math.floor(s.seed / 4) === n).sort((p, q) => p.from - q.from));
  const shape = acts.map((a) => a.map((s) => (s.droop ? "w" : "o")).join(""));
  for (let i = 0; i < 9; i += 3) assert.deepEqual(shape.slice(i, i + 3).sort(), ["oooo", "oow", "w"]);
  acts.forEach((a, n) => {
    const at = a[0]!.from;
    assert.ok(at >= first + 28 * n - 0.01 && at <= first + 10.1 + 28 * n);
    const late = a.map((s) => Math.round((s.from - at) * 10) / 10);
    const want = { oooo: [0, 2, 5.2, 5.6], oow: [0, 0.5, 2.4], w: [0] }[shape[n]!]!;
    late.forEach((x, i) => assert.ok(Math.abs(x - want[i]!) <= 0.11, `${late}`));
    const over = Math.max(...a.map((s) => s.from + (s.droop ? HANGS : LIFE)));
    assert.ok(over - at <= num("ACT_LONG") + 0.06, "ACT_LONG covers it");
    if (n < 8) assert.ok(acts[n + 1]![0]!.from - over > 8, "an empty sky between");
  });
}

/** The moment the act a shell belongs to began, by the first of its shells to be seen. */
const started = (f: ReturnType<typeof flights>, s: Shell) => Math.min(...f.filter((o) => o.week === s.week && (s.week || Math.floor(o.seed / 4) === Math.floor(s.seed / 4))).map((o) => o.from - o.first));

// At six what is up finishes, and the first act is seen from its start.
{
  let carried = 0, acts = 0;
  for (let own = 1; own <= 150; own++) {
    const six = 360 + (own * 1.7) % 26;
    const f = flights(own, six - 60, six + 60, (t) => ({ ...evening, uHour: 18 + (t - six) / 3600 }));
    for (const s of f) {
      if (Math.abs(started(f, s) - six) < 0.001 || s.from > six + 50) continue;
      assert.ok(whole(s), `up from ${s.first} to ${s.last}, ${s.from - six} after six`);
      assert.equal(s.week, started(f, s) < six, "the week's before six, the show's after");
      if (s.week && s.from + LIFE > six) carried++;
      if (!s.week) acts++;
    }
  }
  assert.ok(carried > 0 && acts > 100, `${carried} ${acts}`);
}

// The last act is over by midnight.
for (let own = 1; own <= 150; own++) {
  const night = 500 + own * 0.9;
  const f = flights(own, night - 60, night, (t) => ({ ...evening, uHour: 24 - (night - t) / 3600 }));
  for (const s of f) if (Math.abs(night - started(f, s) - num("ACT_LONG")) > 0.001 && s.from > night - 50) assert.ok(whole(s), `${night - s.from}`);
}

// Held still, there is none, at whatever moment the one frame is drawn.
for (let own = 1; own <= 20; own++) for (const now of [week, evening]) for (let t = 0; t < 400; t += 0.5) assert.deepEqual(inAir(own, t, { ...now, uStill: 1 }), []);

// --- the shared body draws the firework the other holidays have ------------------------------
{
  // Every number the ring is made of, as firework() has it.
  const own = glsl.slice(FIREWORK.length).replace(/\s/g, ""), ring = FIREWORK.replace(/\s/g, "");
  for (const part of ["(float(i-FW_RING)+0.6*h)/float(FW_HEART):(float(i)+0.4*h)/float(FW_RING)", "0.8+0.2*roll(seed,0.0,1u)", "heart?0.45:0.85+0.15*h",
    "0.4*ago*ago", "smoothstep(1.2,FW_LIFE-FW_RISE,cool)", "0.75+0.25*sin(s*17.0+h*40.0)", "cool<1.4?4.0:cool<2.1?5.0:6.0", "fwShell(cell,a,at)"]) {
    assert.ok(ring.includes(part), `firework() has ${part}`);
    assert.ok(own.includes(part), `shell() has ${part}`);
  }
}

// --- the map: the week's pace until six, then the evening's, some of it willows ---------------
{
  const Real = Date, start = new Real(2027, 6, 4, 16, 0, 0).getTime();
  let now = start;
  globalThis.Date = class extends Real {
    constructor(...a: unknown[]) { super(...((a.length ? a : [now]) as [number])); }
    static override now() { return now; }
  } as DateConstructor;
  // Outside the page's own build a component is made by whatever React is about: here, one that hands back its props.
  Object.assign(globalThis, { React: { createElement: (_: unknown, props: unknown) => ({ props }) } });
  const dice = Math.random;
  let lot = 77;
  Math.random = () => { lot = (lot * 16807) % 2147483647; return lot / 2147483647; };
  try {
    // Named apart from the import, since they are the page's code, which this project's types leave out.
    const [store, own, shared] = ["seasonStore", "seasons/independenceMap", "seasons/mapFireworks"].map((f) => `../src/console/${f}.js`);
    const { getSeason, keepHolidays, setChoice } = await import(store!);
    const { IndependenceMap } = await import(own!);
    const { mapFireworks } = await import(shared!);
    keepHolidays(HOLIDAYS);
    assert.deepEqual(getSeason(), { holiday: "independence", day: true });
    const view = { x: 0, y: 0, w: 1000, h: 800 };
    /** When each shell left, in seconds from six, and how long its firework lasted. */
    const watch = (Layer: () => { props: unknown }, still = false) => {
      const paint = (Layer().props as { make: () => (frame: object) => void }).make();
      const seen: { at: number; for: number }[] = [];
      let was = false;
      for (let i = 0; i < 4 * 3600 * 10; i++) {
        now = start + i * 100;
        let n = 0;
        const g = { globalAlpha: 1, fillStyle: "", fillText() { n++; } };
        paint({ g, font: "monospace", t: 100 + i / 10, dt: 0.1, view, rects: [], covers: [], measured: 1, zoom: 1, dark: true, still });
        if (n > 0 && !was) seen.push({ at: i / 10 - 7200, for: 0 });
        if (n > 0) seen.at(-1)!.for += 0.1;
        was = n > 0;
      }
      return seen;
    };
    const all = watch(IndependenceMap), before = all.filter((r) => r.at < 0), after = all.filter((r) => r.at >= 0);
    const apart = (r: typeof all, least: number, most: number) => r.slice(1).forEach((x, i) => assert.ok(x.at - r[i]!.at >= least - 0.2 && x.at - r[i]!.at <= most + 0.2, `${x.at - r[i]!.at}`));
    assert.ok(before[0]!.at >= 60 - 7200 && before[0]!.at <= 80.2 - 7200, "the first a minute or more after the map opens");
    apart(before, 105, 195);
    assert.ok(before.every((r) => r.for < 4), "rings only");
    assert.ok(after[0]!.at < 97.8, "the evening's pace begins at six");
    apart(after, 52.5, 97.5);
    const willows = after.filter((r) => r.for > 5).length / after.length;
    assert.ok(willows > 0.2 && willows < 0.46, `a third are willows: ${willows}`);
    assert.deepEqual(watch(IndependenceMap, true), [], "reduced motion: none");
    // A show that names no hour is the day's from its first minute.
    const plain = watch(mapFireworks({ tones: independenceSmoke.tones, first: 60, week: 150, day: 20, volley: [] }));
    assert.ok(plain.filter((r) => r.at < 0).length > 300);
    assert.ok(plain.every((r) => r.for < 4), "and opens in rings");
    // A preview counts as the evening, and shows its first soon.
    now = start;
    setChoice({ holiday: "independence", day: true });
    const held = watch(IndependenceMap).map((r) => ({ ...r, at: r.at + 7200 }));
    assert.ok(held[0]!.at >= 10 && held[0]!.at <= 20.2, `soon: ${held[0]!.at}`);
    apart(held, 52.5, 97.5);
  } finally {
    globalThis.Date = Real;
    Math.random = dice;
  }
}

console.log("independence: ok");
