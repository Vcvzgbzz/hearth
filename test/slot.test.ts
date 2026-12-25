/**
 * A holiday's place in the smoke's real shaders: its code lands where nothing
 * else is passing, its kinds join the glyph shader's own, and no holiday draws
 * by what moves with the load.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { SMOKES, type SmokeArt } from "../src/console/seasons/smokes.js";
import { DECL, faultOf, MAIN, spliceDensity, spliceGlyph } from "../src/console/seasons/splice.js";

const src = readFileSync(new URL("../src/console/Smoke.tsx", import.meta.url), "utf8");
/** A shader as Smoke.tsx hands it over, the shared pieces in place. */
const text = (name: string): string => {
  const m = src.match(new RegExp("\\bconst " + name + " = `([^`]*)`"));
  assert.ok(m, `Smoke.tsx has ${name}`);
  return m[1]!.replace(/\$\{(\w+)\}/g, (_, part: string) => text(part));
};
/** Less its comments, and any space that means nothing. */
const flat = (s: string) => s.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, " ").replace(/ ?([^\w ]) ?/g, "$1");
const count = (s: string, what: string) => s.split(what).length - 1;
/** How many braces are open at `at`. */
const depth = (s: string, at: number) => count(s.slice(0, at), "{") - count(s.slice(0, at), "}");
const DENSITY = text("FS_DENSITY"), GLYPH = text("FS_GLYPH");
const arts = Object.entries(SMOKES) as [string, SmokeArt][];
assert.ok(arts.length > 0, "there is a holiday to try them with");

// --- each shader carries each marker once, declarations before main, drawing inside it ---
for (const [name, shader] of [["density", DENSITY], ["glyph", GLYPH]] as const) {
  for (const mark of [DECL, MAIN]) assert.equal(count(shader, mark), 1, `the ${name} shader has ${mark} once`);
  const main = shader.indexOf("void main()");
  assert.ok(main > 0 && shader.indexOf(DECL) < main && shader.indexOf(MAIN) > main, `${name}: declarations before main, drawing inside it`);
}

for (const [name, art] of arts) {
  // --- in the density shader it is asked last of all that passes, for every cell --------
  const density = spliceDensity(DENSITY, art), d = flat(density);
  const at = density.indexOf("season(c,t,");
  assert.ok(at > 0, `${name} is called`);
  assert.equal(depth(density, density.lastIndexOf("if(ember<=0.0)", at)), 1, `${name} is asked in main itself, not inside a loop or a branch`);
  assert.ok(at > density.indexOf("if(uAsh>0.0)") && at < density.indexOf("vec2 dc="), `${name} comes after the embers, the stokes and the ash`);
  // Its lots are the smoke's own, which must be declared first.
  assert.equal(count(d, "float roll(float a,float b,uint use){return lot(a,b,use);}"), 1);
  assert.ok(d.indexOf("float lot(") > 0 && d.indexOf("float lot(") < d.indexOf("float roll("), "lot() stands before what calls it");
  assert.ok(d.indexOf("float roll(") < d.indexOf("void season("), "and roll() before the holiday");
  assert.equal(depth(density, density.length), 0, `${name}: every brace is closed`);

  // --- in the glyph shader its kinds are one more branch of the chain, ahead of the last --
  const g = flat(spliceGlyph(GLYPH, art));
  assert.match(g, /else if\(k<3\.5\)\{[^{}]*\}else if\(k>4\.5\)\{[^{}]*\}else\{[^{}]*uCloudHot[^{}]*\}/, `${name}: the chain of kinds holds together`);
  assert.equal(depth(g, g.length), 0);

  // --- what is in flight hangs on nothing that moves with the load -----------------------
  for (const no of [/\bhash\s*\(/, /\buWind\b/, /\buHeat\b/, /\buLoad\b/]) assert.doesNotMatch(art.glsl, no, `${name} does not read ${no.source}`);
  assert.equal(faultOf(art), null, name);
}

// --- a thing too faint to be stored is not passing at all ---------------------------------
// The brightness is kept in eight bits: one that rounds to nothing would leave its kind to be read as heat.
{
  const least = Number(/if\(sb>([\d.]+)\)/.exec(spliceDensity(DENSITY, arts[0]![1]))?.[1]);
  assert.ok(least >= 0.5 / 255 && least < 0.01, `drawn from ${least} up`);
}

// --- a kind has no more glyphs than an age can tell apart ----------------------------------
// The age is kept in 32 steps; each of n glyphs, asked for by the middle of its share, must come back.
{
  const art = arts[0]![1];
  const back = (n: number) => Array.from({ length: n }, (_, i) => Math.floor(Math.floor(((i + 0.5) / n) * 31) / 31 * (n - 0.001)));
  const holds = (n: number) => back(n).every((got, i) => got === i);
  const of = (n: number): SmokeArt => ({ ...art, fallbacks: undefined, glyphs: "x".repeat(n), kinds: [{ from: 0, count: n, tone: 0 }] });
  for (let n = 1; n <= 16; n++) { assert.ok(holds(n), `${n} glyphs come back as asked`); assert.equal(faultOf(of(n)), null, `${n} glyphs`); }
  assert.ok(!holds(17));
  assert.match(faultOf(of(17))!, /sixteen/);
}

// --- a holiday's text goes in as it is written -----------------------------------------------
{
  const odd = "// costs $& and $' and $$\n";
  assert.ok(spliceDensity(DENSITY, { ...arts[0]![1], glsl: odd + arts[0]![1].glsl }).includes(odd));
}

console.log("slot: ok");
