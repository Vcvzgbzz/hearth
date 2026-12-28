/**
 * A holiday's place in the smoke's two shaders. Each shader carries two marker
 * comments, which give way to the holiday's code; with no holiday the source is
 * used as it stands. Pure, so it can be tested without a browser.
 *
 * A holiday's `glsl` defines
 *
 *   void season(vec2 c, float t, inout float b, inout float age, inout float kind);
 *
 * which runs once for each cell where nothing else is passing, so it can never
 * draw over an ember, a raindrop or ash. `c` is the cell, x to the right and y
 * down; `t` is seconds. To draw, it sets `b` (brightness, 0 to 1), `age` (0 to
 * 1: which glyph of the kind's slice, first to last) and `kind` (5.0, 6.0 or
 * 7.0: the first, second or third of the art's kinds). It may read and call
 * what SLOT below declares, and the smoke's uGrid, uCell, uSeed, uStoke,
 * snoise() and fbm(). There is no hash(): roll() is what draws its lots.
 *
 * Where a thing in flight is, how it looks and whether it is there may hang on
 * `t`, uGrid, uSeed and its own lots only. uLoad, uHeat and uWind move with the
 * node's load: a thing placed by them jumps, or blinks out and back.
 */
import type { SmokeArt } from "./smokes.js";

/** Where a holiday's declarations go: at file scope, after the uniforms and the smoke's own lots. */
export const DECL = "//@season:decl";
/** Where a holiday draws: in the density shader's main, and in the glyph shader's kinds, ahead of the last. */
export const MAIN = "//@season:main";

/** The most glyphs one kind can have: an age is kept in 32 steps, too few to tell more of them apart. */
const GLYPHS_MAX = 16;

const SLOT = `
// 1.0 on the holiday itself, else 0.0.
uniform float uDay;
// The local hour, 0 to 24 with its fraction; always 21 under a preview.
uniform float uHour;
// \`t\` when the day began while the page was open: at midnight, or as a preview of it that was picked
// came up. Else, and under reduced motion, far in the past (below -1e5): what gathers by t-uDayAt is
// then simply there.
uniform float uDayAt;
// \`t\` when the preview that shows, of a week or a day, came up on this page, picked or already held.
// Far in the past (below -1e5) when the holiday is on by the calendar, and under reduced motion.
uniform float uPreviewAt;
// 1.0 when the frame is held still, for reduced motion, else 0.0: \`t\` never moves on then, so what only
// makes sense on its way is better not drawn.
uniform float uStill;
// \`t\` when the whole hearth was last stoked from the flame in the corner, far in the past if never.
uniform float uStokeAt;
// The last four such times, newest first, never less than two seconds apart, so that an effect one
// stoke began need not be cut off by the next.
uniform vec4 uStokeTimes;
// The places the art's \`spots\` named: (cell x, cell y, \`t\` when a click claimed it or -1.0, 1.0 if
// there is such a spot). One that is claimed stays claimed while the page is open.
uniform vec4 uSpot[8];
// A lot in [0, 1), the node's own, the same in every frame and every cell for the same a and b. Both
// are whole numbers (a lane, a cycle, a floored step of time): a fraction is cut off. \`use\` tells
// one draw from another (1u, 2u, ...).
float roll(float a,float b,uint use){return lot(a,b,use);}
`;

// A kind past the art's own is held to its last, so a slip in the glsl cannot read an empty slot. What
// is too faint for the eight bits a brightness is kept in is not drawn: its kind would read as heat.
const call = (kinds: number) => "if(ember<=0.0){float sb=0.0,sa=0.0,sk=5.0;season(c,t,sb,sa,sk);"
  + `if(sb>0.004){ember=clamp(sb,0.0,1.0);age=clamp(sa,0.0,1.0);kind=clamp(floor(sk+0.5),5.0,${4 + kinds}.0);}}`;

const DRAW = "else if(k>4.5){vec3 kd=uKind[int(k)-5];gi=uSeasonAt+kd.x+floor(age*(kd.y-0.001));col=uTone[int(kd.z)];}";

/** Each marker gives way to its text as written: a `$` in a replacement string would be read as a pattern. */
const fill = (base: string, decl: string, main: string) => base.replace(DECL, () => decl).replace(MAIN, () => main);

/** The density shader with the holiday's code in place; with no holiday, `base` itself. */
export function spliceDensity(base: string, art?: SmokeArt): string {
  return art ? fill(base, SLOT + art.glsl, call(art.kinds.length)) : base;
}

/**
 * The glyph shader drawing the holiday's kinds: uSeasonAt is where its glyphs start in the atlas,
 * uKind[i] is (from, count, tone) for kind 5 + i. With no holiday, `base` itself.
 */
export function spliceGlyph(base: string, art?: SmokeArt): string {
  return art ? fill(base, "uniform float uSeasonAt; uniform vec3 uKind[3]; uniform vec3 uTone[2];", DRAW) : base;
}

/** Why an art cannot be used, or null. */
export function faultOf(art: SmokeArt): string | null {
  const glyphs = [...art.glyphs].length;
  if (art.kinds.length < 1 || art.kinds.length > 3) return "an art has one to three kinds";
  for (const k of art.kinds) {
    if (!Number.isInteger(k.from) || !Number.isInteger(k.count) || k.from < 0 || k.count < 1 || k.from + k.count > glyphs) return "a kind's slice is outside the art's glyphs";
    if (k.count > GLYPHS_MAX) return "a kind has at most sixteen glyphs";
    if (k.tone >= art.tones.length) return "a kind names a tone the art does not have";
  }
  for (const [glyph, other] of Object.entries(art.fallbacks ?? {})) {
    if (![...art.glyphs].includes(glyph)) return "a fallback is for a glyph the art does not have";
    if ([...other].length !== 1) return "a fallback is one character";
  }
  if (!/\bvoid\s+season\s*\(/.test(art.glsl)) return "the glsl does not define season()";
  if (/#\s*version\b/.test(art.glsl)) return "the glsl carries its own #version";
  if (/\bvoid\s+main\s*\(/.test(art.glsl)) return "the glsl defines main()";
  return null;
}
