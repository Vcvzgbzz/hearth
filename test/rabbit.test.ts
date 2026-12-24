/**
 * When Easter's rabbit comes by, read from the shader's own lines: an
 * occasional sighting by the calendar, soon after a preview comes up, and
 * never the same turn told by two clocks.
 */
import assert from "node:assert/strict";

import { easterSmoke } from "../src/console/seasons/easterSmoke.js";

const glsl = easterSmoke.glsl, start = glsl.indexOf("if(uStill>0.5) return;"), end = "if(on<0.0||on>life) return;";
assert.ok(start > 0 && glsl.indexOf(end) > start, "the rabbit's schedule is where it is looked for");
const lines = [...glsl.matchAll(/const float \w+=[\d.]+;/g)].map((m) => m[0].replace("float ", "")).join("")
  + (glsl.slice(start, glsl.indexOf(end)) + end).replace(/\bfloat (\w+)=/g, "let $1=").replace(/, life=/g, ",life=").replace(/, h2=/g, ",h2=").replace(/(\d)u\b/g, "$1").replace(/return;/g, "return null;");
type At = (t: number, uPreviewAt: number, uSeed: { x: number }, uStill: number, floor: (x: number) => number, roll: (a: number, b: number, use: number) => number) => number | null;
const turnAt = new Function("t", "uPreviewAt", "uSeed", "uStill", "floor", "roll", `${lines} return turn;`) as At;
const roll = (seed: number) => (a: number, b: number, use: number) => { const x = Math.sin(a * 127.1 + b * 311.7 + use * 74.7 + seed * 991) * 43758.5453; return x - Math.floor(x); };

/** The first moment of each run in `secs` seconds from `from`. */
function runs(seed: number, from: number, secs: number, preview: number, still = 0): { t: number; turn: number }[] {
  const out: { t: number; turn: number }[] = [];
  let was: number | null = null;
  for (let i = 0; i <= secs * 4; i++) {
    const t = from + i / 4, turn = turnAt(t, preview, { x: seed }, still, Math.floor, roll(seed));
    if (turn !== null && was !== turn) out.push({ t, turn });
    was = turn;
  }
  return out;
}
const seeds = [0, 0.13, 0.37, 0.5, 0.71, 0.88, 0.999];
const gaps = (r: { t: number }[]) => r.slice(1).map((x, i) => x.t - r[i]!.t);

// --- by the calendar: first a minute and a half to five minutes in, then every few minutes --
{
  const first = seeds.map((s) => runs(s, 0, 2400, -1e6)[0]!.t);
  assert.ok(Math.min(...first) >= 90 && Math.max(...first) <= 300.5, first.join());
  assert.ok(Math.max(...first) - Math.min(...first) > 150, "nodes differ");
  for (const s of seeds) for (const g of gaps(runs(s, 0, 2400, -1e6))) assert.ok(g >= 119 && g <= 361, `${g}`);
}

// --- in a preview: soon after it comes up, however long the page was open, then as above ----
for (const s of seeds) for (const from of [0.4, 1234.5]) {
  const r = runs(s, from, 2400, from);
  assert.ok(r[0]!.t - from >= 10 && r[0]!.t - from <= 20, `${r[0]!.t - from}`);
  for (const g of gaps(r)) assert.ok(g >= 119 && g <= 361, `${g}`);
  assert.deepEqual(r.map((x) => x.turn), r.map((_, i) => i), "its turns are counted from the preview");
}

// --- held still there is none, whatever the clock -----------------------------------------
for (const s of seeds) assert.deepEqual(runs(s, 0, 1000, -1e6, 1), []);

console.log("rabbit: ok");
