/**
 * Valentine's hearts in the smoke, by the shader's own arithmetic: its season()
 * is run here as script, with heart() noting what it is asked to draw. When the
 * week's hearts come, what a stoke does to them, and that a stoke's own fit the
 * width and are over before the smoke forgets it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { BURST_LIFE, BURST_SPREAD, valentineSmoke } from "../src/console/seasons/valentineSmoke.js";

type Drawn = { x: number; y: number; large: boolean; v: number };
type Frame = { cols?: number; rows?: number; day?: boolean; preview?: number; still?: boolean; stokes?: number[]; node?: number };

const NEVER = -1e6;
const { glsl } = valentineSmoke;
const body = glsl.slice(glsl.indexOf("{", glsl.indexOf("void season(")))
  .replace(/\/\/[^\n]*/g, "")
  .replace(/\b(?:float|int|bool) (?=\w+[,=])/g, "let ")
  .replace(/let s=([^;]+);/, "let s=int($1);")
  .replace(/(\d)u\b/g, "$1");
const consts = [...glsl.matchAll(/const float (\w+)=([\d.]+);/g)].map(([, name, value]) => `const ${name}=${value};`).join("");
const run = new Function("c", "t", "u", "roll", "heart", `
  const {uGrid,uDay,uPreviewAt,uStill,uStokeAt,uStokeTimes}=u, {floor,min,max,sin,exp}=Math, int=Math.trunc, float=Number;
  const mod=(a,b)=>a-b*floor(a/b), vec2=(x,y)=>({x,y});
  const clamp=(x,a,b)=>{if(a>b)throw new Error("clamp from "+a+" to "+b+" is undefined");return min(max(x,a),b);};
  const smoothstep=(a,b,x)=>{const k=clamp((x-a)/(b-a),0,1);return k*k*(3-2*k);};
  let b=0,age=0,kind=0;${consts}${body}`) as (...args: unknown[]) => void;

/** What is drawn at `t`, brightest cell of each heart being `v`. */
function at(t: number, { cols = 137, rows = 60, day = false, preview = NEVER, still = false, stokes = [], node = 1 }: Frame = {}): Drawn[] {
  const last = [...stokes].filter((s) => s <= t).sort((a, b) => b - a).concat(NEVER, NEVER, NEVER, NEVER).slice(0, 4);
  const lot = (a: number, b: number, use: number) => { const s = Math.sin((Math.trunc(a) % 4096) * 12.9898 + b * 78.233 + use * 37.719 + node * 4.581) * 43758.5453; return s - Math.floor(s); };
  const out: Drawn[] = [];
  const u = { uGrid: { x: cols, y: rows }, uDay: day ? 1 : 0, uPreviewAt: preview, uStill: still ? 1 : 0, uStokeAt: last[0], uStokeTimes: Object.assign(last, { x: last[0], y: last[1] }) };
  run({ x: 0, y: 0 }, t, u, lot, (_: unknown, p: { x: number; y: number }, large: boolean, v: number) => { if (v > 0.004) out.push({ x: Math.floor(p.x), y: Math.floor(p.y), large, v }); });
  return out;
}
/** When something comes up where nothing was. */
function comings(to: number, frame: Frame): number[] {
  const out: number[] = [];
  let had = false;
  for (let t = 0; t < to; t += 0.25) { const now = at(t, frame).length > 0; if (now && !had) out.push(t); had = now; }
  return out;
}

// --- by the calendar: rarely, and first at a time of the node's own ------------------------
{
  const firsts: number[] = [];
  for (let node = 1; node <= 40; node++) {
    const seen = comings(900, { node });
    firsts.push(seen[0]!);
    for (let i = 1; i < seen.length; i++) assert.ok(seen[i]! - seen[i - 1]! >= 180 && seen[i]! - seen[i - 1]! <= 200, `one after ${seen[i]! - seen[i - 1]!} s`);
  }
  assert.ok(Math.min(...firsts) >= 10 && Math.max(...firsts) <= 210);
  assert.ok(Math.max(...firsts) - Math.min(...firsts) > 120, "nodes differ");
}

// --- in a preview: soon after it came up, then the same rhythm -----------------------------
for (const preview of [2, 500.3]) for (const day of [false, true]) for (let node = 1; node <= 20; node++) {
  const seen = comings(preview + 420, { preview, day, node }).filter((t) => t > preview);
  assert.ok(seen[0]! - preview >= 10 && seen[0]! - preview <= 20, `first ${seen[0]! - preview} s in`);
  assert.ok(seen[1]! - seen[0]! >= 180);
}

// --- held still, the one frame has a heart in it -------------------------------------------
for (let node = 1; node <= 20; node++) assert.ok(at(40, { still: true, node }).length >= 1);

// --- on the day a stoke fades the week's heart, and it is never lit again ------------------
for (const gap of [2, 3.7]) for (const into of [0.5, 5, 15]) {
  const born = comings(40, { preview: 0 })[0]!, first = born + into, stokes = [first, first + gap, first + 2 * gap];
  const mine = (t: number) => {
    const own = at(t, { preview: 0 });
    return at(t, { preview: 0, day: true, stokes }).filter((h) => own.some((o) => o.x === h.x && o.y === h.y))[0]?.v ?? 0;
  };
  const full = mine(first), half = mine(first + 0.2), week = at(first + 0.2, { preview: 0, stokes });
  assert.ok(full > 0.02 && half > 0.3 * full && half < 0.8 * full + 0.1, `it fades: ${full}, then ${half}`);
  assert.ok(week[0]!.v >= full, "in the week it is let be");
  let was = full;
  for (let t = first + 0.02; t < first + 0.4; t += 0.02) { const v = mine(t); assert.ok(v < was + 0.06 && was - v < 0.2, "with no step in it"); was = v; }
  // The stokes' own hearts are the only ones after that: those a stoke alone sends are the same.
  for (let t = first + 0.41; t < born + 30; t += 0.05) {
    assert.deepEqual(at(t, { preview: 0, day: true, stokes }), at(t, { preview: 5000, day: true, stokes }), `none back at ${t - first} s`);
  }
}
{
  // One due while a stoke's hearts are up does not set out, nor does the next stoke bring it in.
  const born = comings(40, { preview: 0 })[0]!, stokes = [born - 3, born + 1];
  for (let t = born; t < born + 24; t += 0.05) assert.deepEqual(at(t, { preview: 0, day: true, stokes }), at(t, { preview: 5000, day: true, stokes }));
}

// --- a stoke's hearts go by the width, and always fit it -----------------------------------
for (const [cols, most] of [[4, 1], [5, 1], [8, 1], [15, 1], [16, 2], [23, 2], [24, 3], [26, 3], [47, 3], [64, 4], [137, 8], [240, 9]] as const) {
  let seen = 0;
  for (let node = 1; node <= 10; node++) for (let t = 100; t < 107; t += 0.05) {
    const up = at(t, { cols, preview: 5000, day: true, stokes: [100], node });
    seen = Math.max(seen, up.length);
    for (const h of up) assert.ok(h.x >= 0 && h.x + (h.large ? 6 : 3) <= cols, `${cols} cells: whole`);
    if (cols < 16) assert.ok(up.every((h) => !h.large), `${cols} cells: small`);
    else if (t > 102 && t < 104) assert.equal(up.filter((h) => h.large).length, 1, `${cols} cells: one large`);
  }
  assert.equal(seen, most, `${cols} cells: ${most} at most`);
}
// Narrower than a heart there is no room to shift it in, which is no fault.
assert.doesNotThrow(() => at(101, { cols: 2, day: true, stokes: [100] }));
// In the narrowest, each stoke sends one, clear of the one before for as long as that can be seen.
for (let node = 1; node <= 20; node++) {
  const stokes = [100, 102, 104, 106];
  stokes.forEach((s, i) => assert.equal(at(s + 1, { cols: 5, rows: 45, preview: 5000, day: true, stokes, node }).length, Math.min(i + 1, 3), "one more with each"));
  for (let t = 100; t < 112; t += 0.05) {
    const up = at(t, { cols: 5, rows: 45, preview: 5000, day: true, stokes, node }).filter((h) => h.v > 0.05).sort((a, b) => a.y - b.y);
    for (let i = 1; i < up.length; i++) assert.ok(up[i]!.y - up[i - 1]!.y >= 2, "apart");
  }
}

// --- a stoke's hearts are over before the smoke forgets it, or the one before it ------------
{
  const src = readFileSync(new URL("../src/console/Smoke.tsx", import.meta.url), "utf8");
  const gate = Number(/if \(lastT - stokeAt >= ([\d.]+)\)/.exec(src)?.[1]), kept = Number(/stokes\.length = (\d+)/.exec(src)?.[1]);
  assert.ok(gate > 0 && kept > 1, "Smoke.tsx keeps some stokes, a gap apart");
  // The last kept has none before it to be measured against, so a stoke's hearts must be gone by then.
  assert.ok(BURST_LIFE + BURST_SPREAD <= gate * (kept - 1), "over in time");
}

console.log("valentineSmoke: ok");
