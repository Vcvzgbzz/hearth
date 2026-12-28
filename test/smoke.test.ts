/**
 * The smoke's fire follows the node's load: banked coals at idle, a full glow
 * and a steady run of embers when the queue is full, and nothing out of range
 * in between; each finished request sends up the thing that says where it ran.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { fire, seedOf, STOKE, stokeOf } from "../src/console/fire.js";

// --- idle is banked, not out; full is full -------------------------------------------
{
  const idle = fire(0);
  const full = fire(1);
  assert.ok(idle.heat > 0 && idle.heat < 0.25, `idle keeps a faint banked glow, got ${idle.heat}`);
  assert.equal(full.heat, 1, "a full queue is a full glow");
  assert.ok(idle.embers > 0 && idle.embers < 0.1, `a stray ember at idle, got ${idle.embers}`);
  assert.ok(full.embers > idle.embers && full.embers <= 1, `more embers under load, never past every lane, got ${full.embers}`);
}

// --- more load is never less fire ----------------------------------------------------
{
  let last = fire(0);
  for (let i = 1; i <= 20; i++) {
    const now = fire(i / 20);
    assert.ok(now.heat >= last.heat, `heat falls between ${(i - 1) / 20} and ${i / 20}`);
    assert.ok(now.embers >= last.embers, `embers fall between ${(i - 1) / 20} and ${i / 20}`);
    last = now;
  }
}

// --- out of range reads as the nearest end -------------------------------------------
{
  assert.deepEqual(fire(-1), fire(0), "below idle is idle");
  assert.deepEqual(fire(2), fire(1), "past full is full");
  assert.deepEqual(fire(Number.NaN), fire(0), "a load that is not a number is idle");
}

// --- a node burns its own way, the same way every time -------------------------------
{
  const a = seedOf("demo");
  assert.deepEqual(seedOf("demo"), a, "the same name seeds the same fire");
  assert.notDeepEqual(seedOf("friend"), a, "another name seeds another fire");
  assert.equal(a.length, 4, "four knobs");
  for (const name of ["", "demo", "friend", "a-very-long-node-name-indeed"]) {
    for (const v of seedOf(name)) assert.ok(v >= 0 && v < 1, `${name}: ${v} is outside [0, 1)`);
  }
}

// --- each finished request sends up what says where it ran ---------------------------
{
  const clouds = new Set(["provider"]);
  const req = (r: Partial<{ ok: boolean; caller: string; backend: string; peer: string }>) => stokeOf({ ok: true, caller: "me", ...r }, clouds);
  assert.equal(req({ backend: "local" }), STOKE.request, "a request this node ran is its own spark");
  assert.equal(req({ backend: "provider" }), STOKE.cloud, "a request a provider answered leaves through the top");
  assert.equal(req({ peer: "friend" }), STOKE.peerOut, "a request sent to a peer drifts off the side");
  assert.equal(req({ caller: "peer:friend", backend: "local" }), STOKE.peerIn, "a request in from a peer is blue-hot");
  assert.equal(req({ caller: "peer:friend", backend: "provider" }), STOKE.peerIn, "a peer's request a provider answered stays blue-hot");
  assert.equal(req({ peer: "friend", backend: "provider" }), STOKE.peerOut, "a request sent to a peer drifts off the side whatever backend it names");
  assert.equal(req({ ok: false, backend: "provider" }), STOKE.rain, "a provider's failure is rain like any other");
  assert.equal(req({ ok: false }), null, "a refusal that never ran sends nothing");
  assert.equal(new Set(Object.values(STOKE)).size, Object.keys(STOKE).length, "every kind is its own number");
}

// --- the smoke's lots are whole numbers in, whole-number arithmetic through --------------
// A lot drawn from a sine, or from a computed fraction, can come out differently from one frame
// to the next, and whatever it placed jumps for that frame.
{
  const src = readFileSync(new URL("../src/console/Smoke.tsx", import.meta.url), "utf8");
  /** A shader as it is compiled, the shared pieces in place, less its comments and any space that means nothing. */
  const text = (name: string): string => {
    const m = src.match(new RegExp("\\bconst " + name + " = `([^`]*)`"));
    assert.ok(m, `Smoke.tsx has ${name}`);
    return m[1]!.replace(/\$\{(\w+)\}/g, (_, part: string) => text(part));
  };
  const flat = (name: string) => text(name).replace(/\/\/[^\n]*/g, "").replace(/\s+/g, " ").replace(/ ?([^\w ]) ?/g, "$1");
  const count = (s: string, what: string) => s.split(what).length - 1;
  const density = flat("FS_DENSITY"), glyph = flat("FS_GLYPH");

  const MIX = "uint mix32(uint x){x^=x>>16;x*=0x7feb352dU;x^=x>>15;x*=0x846ca68bU;return x^(x>>16);}";
  const LOT = "float lot(float a,float b,uint use){uint own=mix32(floatBitsToUint(uSeed.x)+use);return float(mix32(uint(int(a))+mix32(uint(int(b))+own))>>8)/16777216.0;}";
  const LOT_AT = "float lotAt(float z,int k,int s,uint use){return float(mix32(floatBitsToUint(z)+mix32(uint(k*16+s)+mix32(use)))>>8)/16777216.0;}";
  const HASH = "float hash(vec2 p){return float(mix32(uint(int(p.x))+mix32(uint(int(p.y))))>>8)/16777216.0;}";
  for (const [name, shader, bodies] of [["density", density, [MIX, LOT, LOT_AT]], ["glyph", glyph, [MIX, HASH]]] as const) {
    // A fragment shader's integers are mediump unless it says otherwise, which may be 16 bits: too few for the mixing.
    assert.ok(shader.includes("precision highp int;"), `the ${name} shader's integers are 32 bits everywhere`);
    for (const body of bodies) assert.equal(count(shader, body), 1, `the ${name} shader has, once and exactly: ${body}`);
    assert.ok(!/43758|fract\(sin\(/.test(shader), `no lot of the ${name} shader goes through a sine`);
  }
  assert.equal(count(src, "0x7feb352dU"), 1, "the mixing is written down once");
  assert.ok(!/\bhash\(/.test(density), "the density shader draws no lot from a pair of fractions");
  assert.equal(count(glyph, "hash("), 2, "the glyph shader's lot is drawn in one place");
  assert.ok(glyph.includes("hash(vec2(cell))"), "from the cell's own whole numbers");

  // Every draw takes a lane and a cycle, or a stoke's own time as it was sent, and a use of its own.
  const calls = [...density.matchAll(/\blot(?:\(lane,(?:cyc|0\.0)|At\(st\.z,k,(?:s|0)),(\d+)u\)/g)];
  assert.ok(calls.length >= 9, `the embers, the stokes and the ash draw their lots, found ${calls.length}`);
  assert.equal(calls.length, (density.match(/\blot(At)?\(/g) ?? []).length - 2, "every draw is of that form, nothing computed");
  const uses = calls.map((m) => Number(m[1]));
  assert.equal(new Set(uses).size, uses.length, "each draw has a use of its own");
  assert.ok(uses.every((u) => u > 100), "numbered from 101, so that whatever is added to the smoke can count from 1");
  // And the lane, the cycle and the stoke are whole numbers, or untouched, wherever they are set.
  assert.ok(density.includes("float lane0=floor(c.x/LANE)"), "the lanes are counted from a whole number");
  assert.equal(count(density, "float lane=lane0+float(i);"), 2, "a lane is a whole number of lanes on");
  assert.equal(density.match(/\bfloat cyc=floor\(tt\/(CYCLE|4\.0)\)-float\(g\);/g)?.length, 2, "a cycle is a whole number of cycles back");
  assert.equal(density.match(/\b(lane|cyc)[-+*\/]?=/g)?.length, 4, "and neither is changed after");
  assert.ok(density.includes("vec4 st=uStoke[s];") && !/\bst(\.\w+[-+*\/]?|[-+*\/])=(?!=)/.test(density), "a stoke is read as it was sent");
}

console.log("smoke: ok");
