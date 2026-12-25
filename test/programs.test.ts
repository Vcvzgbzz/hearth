/**
 * The smoke's shaders as they come and go with the holidays: compiled without
 * making the page wait, taken up when they are ready, the plain smoke when a
 * holiday's will not compile, and nothing made that is not deleted.
 */
import assert from "node:assert/strict";

import type { SmokeArt } from "../src/console/seasons/smokes.js";

// By a path the test's own compile does not follow: it is browser code.
const path = "../src/console/programs.js";
type Pair = { d: { p: unknown; u: Record<string, unknown> }; g: { p: unknown; u: Record<string, unknown> }; art: SmokeArt | null };
type Programs = { readonly now: Pair | null; readonly waiting: boolean; want(art: SmokeArt | null): void; arrive(): boolean; end(): void };
const { smokePrograms } = await import(path) as { smokePrograms(gl: unknown, vs: string, density: string, glyph: string): Programs };

const SEASON = "void season(vec2 c,float t,inout float b,inout float age,inout float kind){}";
const artOf = (note: string, over: Partial<SmokeArt> = {}): SmokeArt => ({
  glyphs: "*", kinds: [{ from: 0, count: 1, tone: 0 }], tones: [{ light: "#000", dark: "#fff" }], glsl: `// ${note}\n${SEASON}`, ...over,
});

/**
 * As much of WebGL as is needed. A shader whose text has BAD does not compile, one with UNLINKED
 * does not link. `ready` is what the driver says of every compile; `blocked` counts the times it was
 * asked how one went before it was done, which makes the page wait.
 */
function driver(background = true) {
  type Shader = { text: string; gone: boolean }; type Prog = { shaders: Shader[]; gone: boolean };
  const shaders: Shader[] = [], programs: Prog[] = [];
  const s = { ready: true, lost: false, blocked: 0, shaders, programs };
  const free = (x: { gone: boolean } | null) => { if (!x) return; assert.ok(!x.gone, "nothing is deleted twice"); x.gone = true; };
  const ask = <T>(v: T): T | null => { if (s.lost) return null; if (!s.ready) s.blocked++; return v; };
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4, ACTIVE_UNIFORMS: 5,
    getExtension: (n: string) => (background && n === "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR: 9 } : null),
    isContextLost: () => s.lost,
    createProgram: () => { if (s.lost) return null; const p = { shaders: [], gone: false }; programs.push(p); return p; },
    createShader: () => { if (s.lost) return null; const x = { text: "", gone: false }; shaders.push(x); return x; },
    shaderSource: (x: Shader, text: string) => { x.text = text; }, // throws on null, as the browser does
    compileShader: () => {}, linkProgram: () => {}, bindAttribLocation: () => {},
    attachShader: (p: Prog, x: Shader) => { p.shaders.push(x); },
    getShaderParameter: (x: Shader) => ask(!x.text.includes("BAD")),
    getProgramParameter: (p: Prog, what: number) => (what === 9 ? s.lost || s.ready : what === 5 ? 1 : ask(!p.shaders.some((x) => x.text.includes("UNLINKED")))),
    getShaderInfoLog: () => "it is bad", getProgramInfoLog: () => "it does not link",
    getActiveUniform: () => ({ name: "uT" }), getUniformLocation: () => ({}),
    deleteShader: free, deleteProgram: free,
  };
  const alive = () => ({ shaders: shaders.filter((x) => !x.gone).length, programs: programs.filter((x) => !x.gone).length });
  return { gl, s, alive };
}
const make = (d: ReturnType<typeof driver>, density = "density //@season:decl\n//@season:main\n") => smokePrograms(d.gl, "vertex", density, "glyph //@season:decl\n//@season:main\n");
const nowOf = (p: Programs): Pair | null => p.now;
const PAIR = { shaders: 0, programs: 2 }, NOTHING = { shaders: 0, programs: 0 };

const warned: string[] = [];
console.warn = (...a: unknown[]) => { warned.push(a.map(String).join(" ")); };
const warnings = () => warned.splice(0);

// --- nothing is asked of a compile until the driver says it is done ------------------
{
  const d = driver(), p = make(d), art = artOf("one");
  d.s.ready = false;
  p.want(art);
  assert.equal(p.arrive(), false);
  assert.equal(p.now, null, "nothing to draw with yet");
  assert.ok(p.waiting);
  assert.equal(d.s.blocked, 0, "and the page was not made to wait");
  d.s.ready = true;
  assert.equal(p.arrive(), true, "a new pair is in");
  assert.equal(nowOf(p)?.art, art);
  const pair = nowOf(p)!;
  assert.ok("uT" in pair.d.u && "uT" in pair.g.u, "with its uniforms");
  assert.equal(p.arrive(), false, "once");
  assert.deepEqual(d.alive(), PAIR);
  p.want(art);
  assert.equal(d.s.programs.length, 2, "asking again for what is there makes nothing");
  p.end();
  assert.deepEqual(d.alive(), NOTHING);
}

// --- a driver that cannot say so is asked straight away -------------------------------
{
  const d = driver(false), p = make(d);
  p.want(null);
  assert.equal(p.arrive(), true);
  assert.equal(nowOf(p)?.art, null);
}

// --- a holiday that will not compile, or link, at the start leaves the plain smoke ----
for (const fault of ["BAD", "UNLINKED"]) {
  const d = driver(), p = make(d), art = artOf(fault);
  p.want(art);
  assert.equal(p.arrive(), false);
  assert.equal(warnings().length, 1, "it is said");
  assert.deepEqual(d.alive(), { shaders: 4, programs: 2 }, "only the plain pair is on its way");
  assert.equal(p.arrive(), true);
  assert.equal(nowOf(p)?.art, null);
  // And it is not tried again: not by the next notice, nor by the smoke of the next page.
  const made = d.s.programs.length;
  p.want(art);
  assert.equal(d.s.programs.length, made);
  assert.equal(nowOf(p)?.art, null);
  p.end();
  assert.deepEqual(d.alive(), NOTHING);
  const next = make(d);
  next.want(art);
  next.arrive();
  assert.equal(next.now?.art, null);
  assert.equal(warnings().length, 0, "nor said again");
}

// --- one that fails in the glyph shader takes the density program with it --------------
{
  const d = driver(), p = smokePrograms(d.gl, "vertex", "density", "glyph BAD");
  p.want(artOf("fine"));
  p.arrive(); // the holiday's, then the plain pair, whose glyph shader is as bad
  p.arrive();
  assert.equal(p.now, null, "no smoke at all");
  assert.equal(p.waiting, false, "and no more trying");
  assert.deepEqual(d.alive(), NOTHING);
  warnings();
}

// --- on a change, the old pair draws on until the new one is in --------------------------
{
  const d = driver(), p = make(d), one = artOf("one"), two = artOf("two"), three = artOf("three"), bad = artOf("BAD");
  p.want(one);
  p.arrive();
  d.s.ready = false;
  p.want(two);
  p.arrive();
  assert.equal(nowOf(p)?.art, one);
  // Replaced while it compiles: the one on its way is dropped, not finished.
  p.want(three);
  assert.deepEqual(d.alive(), { shaders: 4, programs: 4 }, "one pair to draw with, one on its way");
  d.s.ready = true;
  assert.equal(p.arrive(), true);
  assert.equal(nowOf(p)?.art, three);
  assert.deepEqual(d.alive(), PAIR, "the old pair is gone");
  // Back to what is drawn, while another compiles: nothing to wait for.
  p.want(two);
  p.want(three);
  assert.equal(p.waiting, false);
  assert.equal(p.arrive(), false);
  assert.equal(nowOf(p)?.art, three);
  // One that fails on a change: the plain smoke takes its place, not the holiday that is over.
  p.want(bad);
  p.arrive();
  assert.equal(nowOf(p)?.art, three, "still drawing");
  p.arrive();
  assert.equal(nowOf(p)?.art, null);
  assert.deepEqual(d.alive(), PAIR);
  assert.equal(warnings().length, 1);
  // With the plain smoke already there, a failure changes nothing.
  const plain = p.now;
  p.want(artOf("BAD again"));
  p.arrive();
  assert.equal(p.now, plain);
  assert.equal(p.waiting, false);
  assert.deepEqual(d.alive(), PAIR);
  warnings();
}

// --- a page left while its smoke compiles leaves nothing behind ----------------------------
{
  const d = driver(), p = make(d);
  p.want(null);
  p.arrive();
  d.s.ready = false;
  p.want(artOf("late"));
  p.end();
  assert.deepEqual(d.alive(), NOTHING);
  assert.equal(p.arrive(), false, "and nothing arrives after");
  assert.equal(d.s.blocked, 0);
}

// --- a context lost while compiling is not the holiday's fault ------------------------------
{
  const d = driver(), p = make(d), art = artOf("innocent");
  d.s.ready = false;
  p.want(art);
  d.s.lost = true;
  assert.equal(p.arrive(), false);
  assert.equal(p.waiting, false, "nothing more will come of it");
  p.want(null); // and asking a lost context for programs throws nothing
  assert.deepEqual(warnings(), []);
  const again = driver(), q = make(again);
  q.want(art);
  q.arrive();
  assert.equal(q.now?.art, art, "it is as good as ever on the next page");
}

// --- an art that cannot be used is named, once, and never compiled ---------------------------
{
  const d = driver(), p = make(d), art = artOf("too many", { kinds: [] });
  p.want(art);
  p.want(art);
  const said = warnings();
  assert.equal(said.length, 1);
  assert.match(said[0]!, /kinds/, "with the reason");
  p.arrive();
  assert.equal(nowOf(p)?.art, null);
}

console.log("programs: ok");
