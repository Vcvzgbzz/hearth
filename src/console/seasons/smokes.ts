/**
 * Each holiday's part of the smoke. A holiday with no entry leaves the smoke
 * as it is. Kept apart from the logo shapes so it loads without a browser.
 */
import type { Holiday, Season } from "../season.js";
import { christmasSmoke } from "./christmasSmoke.js";
import { easterSmoke } from "./easterSmoke.js";
import { halloweenSmoke } from "./halloweenSmoke.js";
import { independenceSmoke } from "./independenceSmoke.js";
import { newYearSmoke } from "./newYearSmoke.js";
import type { Spot } from "./spots.js";
import { stPatrickSmoke } from "./stPatrickSmoke.js";
import { thanksgivingSmoke } from "./thanksgivingSmoke.js";
import { valentineSmoke } from "./valentineSmoke.js";

/** One colour for the light page and one for the dark, each any CSS colour. */
export type Tone = { light: string; dark: string };

/** For some characters, the one to draw in its place where no font on the machine has it. */
export type Fallbacks = Readonly<Record<string, string>>;

/**
 * `glyphs` are the holiday's own characters. `kinds` are the one to three things it can send past,
 * each a slice of at most sixteen of `glyphs` (which of them is the thing's own say) in one of `tones`.
 * `glsl` decides where they are: see `splice.ts` for what it must define.
 */
export type SmokeArt = {
  glyphs: string;
  /** Stand-ins for any of `glyphs` that not every machine has. */
  fallbacks?: Fallbacks;
  kinds: readonly { from: number; count: number; tone: 0 | 1 }[];
  tones: readonly [Tone] | readonly [Tone, Tone];
  glsl: string;
  /**
   * Up to eight places it hides something a click can claim, in cells, for a smoke of `cols` by
   * `rows` cells on the node whose seed is `seed`; `day` is whether it is the holiday itself. The
   * shader is handed them as uSpot, with when each was claimed.
   */
  spots?: (seed: readonly number[], cols: number, rows: number, day: boolean) => Spot[];
};

export const SMOKES: Partial<Record<Holiday, SmokeArt>> = {
  "new-year": newYearSmoke,
  valentine: valentineSmoke,
  "st-patrick": stPatrickSmoke,
  easter: easterSmoke,
  independence: independenceSmoke,
  halloween: halloweenSmoke,
  thanksgiving: thanksgivingSmoke,
  christmas: christmasSmoke,
};

export function smokeOf(season: Season | null): SmokeArt | null {
  return (season && SMOKES[season.holiday]) ?? null;
}
