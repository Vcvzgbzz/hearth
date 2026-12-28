/**
 * The smoke's firework, by the shader's own text: the shell's tail fades and
 * does not go out as it bursts, and New Year's go up when they should, by the
 * calendar, in a preview, over midnight, and never in a frame held still.
 */
import assert from "node:assert/strict";

import { FIREWORK } from "../src/console/seasons/fireworks.js";
import { newYearSmoke } from "../src/console/seasons/newYearSmoke.js";

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smoothstep = (a: number, b: number, x: number) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
type V = { x: number; y: number; z?: number };

/** A constant of the shader. */
const num = (glsl: string, name: string) => {
  const m = new RegExp(`const float ${name}=([\\d.]+);`).exec(glsl);
  assert.ok(m, name);
  return Number(m[1]);
};
/** A function of the shader that works in single numbers only, run as JavaScript. */
function fn<F>(glsl: string, name: string, uniforms: Record<string, unknown>): F {
  const m = new RegExp(`float ${name}\\(([^)]*)\\)\\{([\\s\\S]*?)\\}`).exec(glsl);
  assert.ok(m, `${name}() is there`);
  const args = m[1]!.split(",").map((a) => a.trim().split(" ")[1] ?? "").filter(Boolean);
  const given: Record<string, unknown> = {
    max: Math.max, min: Math.min, floor: Math.floor, fract: (x: number) => x - Math.floor(x), smoothstep,
    FW_RISE: num(FIREWORK, "FW_RISE"), FW_LINGER: num(FIREWORK, "FW_LINGER"), ...uniforms,
  };
  return new Function(...Object.keys(given), `return (${args.join(",")})=>{${m[2]!.replace(/\bfloat /g, "let ")}}`)(...Object.values(given)) as F;
}

const RISE = num(FIREWORK, "FW_RISE"), LIFE = num(FIREWORK, "FW_LIFE");

// --- the shell climbs to the burst's own cell, and its tail there fades without going out -----
for (const rows of [40, 60, 120]) {
  const shell = fn<(cell: V, a: number, at: V) => number>(FIREWORK, "fwShell", { uGrid: { x: 80, y: rows } });
  const at = { x: 20, y: 25 };
  const lit = (a: number) => Array.from({ length: rows }, (_, y) => y).filter((y) => shell({ x: 20, y }, a, at) > 0);
  assert.deepEqual(lit(RISE - 0.001), [25, 26, 27], "it ends at the cell it bursts in");
  assert.deepEqual(lit(RISE), [26, 27], "from the burst on only the two below are left");
  for (const y of [26, 27]) {
    let was = shell({ x: 20, y }, RISE - 0.001, at);
    assert.ok(was > 0.2);
    for (let a = RISE; a < RISE + 0.19; a += 1 / 60) {
      const now = shell({ x: 20, y }, a, at);
      assert.ok(now > 0 && now <= was + 1e-9 && was - now < 0.1, `row ${y} at ${a.toFixed(2)}`);
      was = now;
    }
    assert.ok(was < 0.1, "it is all but gone when it ends");
  }
  assert.deepEqual(lit(RISE + 0.25), []);
  for (let a = 0.05; a < RISE; a += 0.05) {
    assert.ok(lit(a).length <= 3);
    assert.equal(shell({ x: 19, y: lit(a)[0] ?? 0 }, a, at), 0, "it is one cell wide");
  }
}

// --- when New Year's go up, by its own season(), with what it asks of firework() written down ------
type Sent = { seed: number; go: number; a: number };
/** What is up at `t`, each by its lot, when it left and how far on it is. */
function skies(u: { uDay?: number; uDayAt?: number; uPreviewAt?: number; uStill?: number; z?: number }): (t: number) => Sent[] {
  const { glsl } = newYearSmoke;
  const body = glsl.slice(glsl.indexOf("void season("));
  const js = body.slice(body.indexOf("{") + 1, body.lastIndexOf("}")).replace(/\b(?:float|int|bool) (?=\w+=)/g, "let ");
  const consts = Object.fromEntries([...glsl.matchAll(/const (?:float|int) (\w+)=([\d.]+);/g)].map((m) => [m[1]!, Number(m[2])]));
  const shots = /SHOTS\]\(([^)]*)\)/.exec(glsl)![1]!.split(",").map(Number);
  const given: Record<string, unknown> = { uDay: 0, uDayAt: -1e6, uPreviewAt: -1e6, uStill: 0, ...u, uSeed: { x: 0.3, y: 0.6, z: u.z ?? 0.5 } };
  const first = fn<() => number>(glsl, "first", given);
  const all: Record<string, unknown> = {
    ...consts, ...given, SHOT: shots, float: Number, floor: Math.floor, mod: (x: number, m: number) => x - m * Math.floor(x / m),
    first, leaves: fn(glsl, "leaves", { ...given, first }), skyAt: () => null,
  };
  const run = new Function(...Object.keys(all), "firework", "c", "t", "b", "age", "kind", js) as (...a: unknown[]) => void;
  return (t) => {
    const out: Sent[] = [];
    run(...Object.values(all), (_c: unknown, a: number, _at: unknown, seed: number) => out.push({ seed, a, go: t - a }), null, t, 0, 0, 0);
    return out;
  };
}
/** When each one left between two moments; every one is asked for from its first frame to its last. */
function left(sky: (t: number) => Sent[], from: number, to: number): number[] {
  const seen = new Map<number, number[]>();
  for (let i = Math.round(from * 10); i <= to * 10; i++) for (const s of sky(i / 10)) seen.set(Math.round(s.go * 100) / 100, [...(seen.get(Math.round(s.go * 100) / 100) ?? []), s.a]);
  for (const [go, a] of seen) if (go > from && go + LIFE < to) assert.ok(a[0]! < 0.101 && a.at(-1)! > LIFE - 0.101 && a.length >= LIFE * 10 - 1, `the one at ${go} is whole`);
  return [...seen.keys()].sort((x, y) => x - y);
}
const apart = (t: number[]) => t.slice(1).map((x, i) => x - t[i]!);

for (const z of [0, 0.25, 0.5, 0.75, 0.999]) {
  // By the calendar: a minute or more in, then the week's every five minutes and the day's every one.
  const week = left(skies({ z }), 0, 2000), day = left(skies({ z, uDay: 1 }), 0, 700);
  for (const t of [week, day]) assert.ok(t[0]! >= 60 && t[0]! <= 80, `the first at ${t[0]}`);
  assert.ok(apart(week).length >= 5 && apart(week).every((d) => d >= 280 && d <= 320));
  assert.ok(apart(day).length >= 8 && apart(day).every((d) => d >= 40 && d <= 80));

  // A preview: ten to twenty seconds after it came up, however long the page has been open, then the same pace.
  for (const uPreviewAt of [2, 500.5]) for (const [uDay, every] of [[0, 300], [1, 60]] as const) {
    const t = left(skies({ z, uDay, uPreviewAt }), 0, uPreviewAt + 700);
    assert.ok(t[0]! >= uPreviewAt + 10 && t[0]! <= uPreviewAt + 20, `${t[0]} for a preview from ${uPreviewAt}`);
    assert.ok(t.length > 1 && apart(t).every((d) => Math.abs(d - every) <= 10));
  }

  // The day picked: its volley, then quiet, then the day's.
  const picked = left(skies({ z, uDay: 1, uDayAt: 100, uPreviewAt: 100 }), 90, 400);
  assert.ok(picked.slice(0, 9).every((x) => x > 100 && x < 111));
  assert.ok(picked[9]! >= 145 && picked[9]! <= 180, `then ${picked[9]}`);

  // Midnight on an open page: the week's go up until then, and one already up finishes; then the volley.
  const go = week[1]!, before = skies({ z }), after = skies({ z, uDay: 1, uDayAt: go + 1 });
  assert.deepEqual(before(go + 0.9).map((s) => s.seed), [1]);
  assert.ok(after(go + 1).some((s) => s.seed === 1 && Math.abs(s.go - go) < 0.01), "the one in the air goes on");
  assert.ok(!skies({ z, uDay: 1, uDayAt: go - 1 })(go + 0.5).some((s) => s.seed === 1), "the week's stop with the week");

  // Held still there is none, at whatever moment the one frame is drawn.
  for (const uDay of [0, 1]) for (let t = 0; t < 700; t += 0.5) assert.equal(skies({ z, uDay, uStill: 1 })(t).length, 0);
}

console.log("fireworks: ok");
