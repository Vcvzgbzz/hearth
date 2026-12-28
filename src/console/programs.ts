/**
 * The smoke's two programs, with the showing holiday's part compiled in. They
 * are made in the background and taken up when they are ready: until the first
 * pair is, there is nothing to draw with, and on a change of holiday the old
 * pair stays until the new one arrives. A holiday that is unusable or will not
 * compile leaves the plain smoke. The context is handed in, so all of it can be
 * tested without a browser.
 */
import type { SmokeArt } from "./seasons/smokes.js";
import { faultOf, spliceDensity, spliceGlyph } from "./seasons/splice.js";

export type Program = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
/** The density program, the glyph program, and the holiday they were made with. */
export type Pair = { d: Program; g: Program; art: SmokeArt | null };

/** A program on its way: compiled and linked without yet asking how it went. */
type Pending = { p: WebGLProgram; shaders: WebGLShader[] };

/** Holidays found unusable, for as long as the page is open: each is named once and not tried again. */
const spoiled = new WeakSet<SmokeArt>();
function spoil(art: SmokeArt, why: unknown): void {
  spoiled.add(art);
  console.warn("hearth: this holiday's smoke cannot be used; showing the plain smoke:", why);
}

/** Sets a program compiling and linking and returns at once: asking how it went is what would make the page wait. */
function begin(gl: WebGL2RenderingContext, vs: string, fs: string): Pending {
  const p = gl.createProgram()!;
  const shaders: WebGLShader[] = [];
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(p, sh);
    shaders.push(sh);
  }
  gl.bindAttribLocation(p, 0, "p");
  gl.linkProgram(p);
  return { p, shaders };
}

function drop(gl: WebGL2RenderingContext, w: Pending): void {
  for (const sh of w.shaders) gl.deleteShader(sh);
  gl.deleteProgram(w.p);
}

/** The program, ready to draw with; one that did not compile or link is dropped and its fault thrown. */
function finish(gl: WebGL2RenderingContext, w: Pending): Program {
  const fault = w.shaders.map((sh) => (gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? null : gl.getShaderInfoLog(sh) ?? "shader")).find((x) => x !== null)
    ?? (gl.getProgramParameter(w.p, gl.LINK_STATUS) ? null : gl.getProgramInfoLog(w.p) ?? "link");
  if (fault !== null) { drop(gl, w); throw new Error(fault); }
  for (const sh of w.shaders) gl.deleteShader(sh);
  const u: Program["u"] = {};
  for (let i = 0, n = gl.getProgramParameter(w.p, gl.ACTIVE_UNIFORMS) as number; i < n; i++) {
    const name = gl.getActiveUniform(w.p, i)!.name;
    u[name] = gl.getUniformLocation(w.p, name);
  }
  return { p: w.p, u };
}

/**
 * `want` asks for a holiday's pair, or the plain one; asked again for the same, it does nothing.
 * `arrive` takes up the pair on its way if that will not make the page wait, and says whether it
 * did. `now` is what to draw with, `waiting` whether a pair is on its way. `end` deletes them all.
 */
export type Programs = { readonly now: Pair | null; readonly waiting: boolean; want(art: SmokeArt | null): void; arrive(): boolean; end(): void };

export function smokePrograms(gl: WebGL2RenderingContext, vs: string, density: string, glyph: string): Programs {
  // Where the driver compiles off the page's thread it can say when it is done; elsewhere asking blocks, once.
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const settled = (w: Pending) => !parallel || gl.getProgramParameter(w.p, parallel.COMPLETION_STATUS_KHR) === true;
  let now: Pair | null = null;
  let coming: { d: Pending; g: Pending; art: SmokeArt | null } | null = null;
  let asked: SmokeArt | null | undefined;

  const usable = (art: SmokeArt) => {
    if (spoiled.has(art)) return false;
    const fault = faultOf(art);
    if (fault) spoil(art, fault);
    return !fault;
  };
  const cancel = () => {
    if (coming) { drop(gl, coming.d); drop(gl, coming.g); }
    coming = null;
  };
  const want = (to: SmokeArt | null) => {
    const art = to && usable(to) ? to : null;
    if (art === asked) return;
    asked = art;
    cancel();
    if (now?.art === art) return;
    const own = art ?? undefined;
    const fs = [spliceDensity(density, own), spliceGlyph(glyph, own)] as const;
    // A context that is lost makes nothing, and the smoke stays as it is.
    try { coming = { d: begin(gl, vs, fs[0]), g: begin(gl, vs, fs[1]), art }; } catch { coming = null; }
  };
  const arrive = () => {
    if (!coming || !settled(coming.d) || !settled(coming.g)) return false;
    const c = coming;
    coming = null;
    let d: Program | null = null;
    try {
      d = finish(gl, c.d);
      const next = { d, g: finish(gl, c.g), art: c.art };
      if (now) { gl.deleteProgram(now.d.p); gl.deleteProgram(now.g.p); }
      now = next;
      return true;
    } catch (e) {
      if (d) gl.deleteProgram(d.p); else drop(gl, c.g);
      // On a lost context everything reads as done and as failed: that says nothing of the holiday.
      if (c.art && !gl.isContextLost()) { spoil(c.art, e); want(null); }
      return false;
    }
  };
  const end = () => {
    cancel();
    if (now) { gl.deleteProgram(now.d.p); gl.deleteProgram(now.g.p); }
    now = null;
  };
  return { get now() { return now; }, get waiting() { return coming !== null; }, want, arrive, end };
}
