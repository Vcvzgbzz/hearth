/**
 * What a holiday draws in place of a character no font on the machine has,
 * which would come out as a box. A holiday only names the pairs. A character
 * borrowed from another font is not lacking, however wide it is.
 */
import type { Fallbacks } from "./smokes.js";

/** A character no font has, and one they all do. */
const NONE = "\u{10FFFF}", ALL = "M";

const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v, i) => v === b[i]);

/**
 * Whether a character is lacking: `draw` gives its pixels, and one that is comes out as NONE does.
 * Where ALL does too, the browser hides what its canvas holds, and nothing is taken to be lacking.
 */
export function lacks(draw: (glyph: string) => ArrayLike<number>): (glyph: string) => boolean {
  const none = draw(NONE), told = !same(none, draw(ALL));
  const known = new Map<string, boolean>();
  return (glyph) => {
    let is = known.get(glyph);
    if (is === undefined) known.set(glyph, is = told && same(none, draw(glyph)));
    return is;
  };
}

/** `text` with each lacking character that has a stand-in replaced by it. */
export function standIns(text: string, pairs: Fallbacks | undefined, lacking: (glyph: string) => boolean): string {
  if (!pairs) return text;
  return [...text].map((c) => { const other = pairs[c]; return other !== undefined && lacking(c) ? other : c; }).join("");
}

/** The answer for each font family asked about; fonts do not come and go while the page is open. */
const asked = new Map<string, (glyph: string) => boolean>();
const SIZE = 32;

function lackingIn(family: string): (glyph: string) => boolean {
  let lacking = asked.get(family);
  if (lacking) return lacking;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) return () => false;
  g.font = `${SIZE * 0.75}px ${family}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  asked.set(family, lacking = lacks((glyph) => {
    g.clearRect(0, 0, SIZE, SIZE);
    g.fillText(glyph, SIZE / 2, SIZE / 2);
    return g.getImageData(0, 0, SIZE, SIZE).data;
  }));
  return lacking;
}

/** `text` as this machine can draw it in a font family, the page's own as `MapFrame.font` has it. Cheap enough for every frame. */
export function drawable(text: string, pairs: Fallbacks | undefined, family: string): string {
  return pairs && typeof document !== "undefined" ? standIns(text, pairs, lackingIn(family)) : text;
}
