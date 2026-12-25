/**
 * What stands in for a character no font on the machine has: only for one that
 * is lacking, never for one that is merely another font's, and not at all where
 * the canvas cannot be believed.
 */
import assert from "node:assert/strict";

// By a path the test's own compile does not follow: it is browser code.
const path = "../src/console/seasons/glyphs.js";
type Glyphs = { lacks(draw: (glyph: string) => ArrayLike<number>): (glyph: string) => boolean; standIns(text: string, pairs: Readonly<Record<string, string>> | undefined, lacking: (glyph: string) => boolean): string; drawable(text: string, pairs: Readonly<Record<string, string>> | undefined, family: string): string };
const { lacks, standIns, drawable } = await import(path) as Glyphs;

const NONE = "\u{10FFFF}";
/** A machine's fonts: what each character's pixels come out as, a box for one they lack. */
const fonts = (has: Record<string, number[]>, box: number[]) => {
  const asked: string[] = [];
  return { asked, draw: (g: string) => { asked.push(g); return Uint8ClampedArray.from(has[g] ?? box); } };
};

// --- lacking is drawing the same as a character no font has ---------------------------
{
  const f = fonts({ M: [9, 9, 0, 0], "♣": [1, 200, 3, 0] }, [255, 0, 0, 255]);
  const lacking = lacks(f.draw);
  assert.equal(lacking("♣"), false, "another font's, of another width, is a glyph all the same");
  assert.equal(lacking("🯅"), true);
  assert.equal(lacking("M"), false);
  const n = f.asked.length;
  lacking("🯅");
  lacking("♣");
  assert.equal(f.asked.length, n, "each is drawn once");
  assert.equal(f.asked.filter((g) => g === NONE).length, 1);
}

// --- fonts that draw nothing for what they lack are told the same way ---------------------
{
  const lacking = lacks(fonts({ M: [9, 9], "♣": [1, 2] }, [0, 0]).draw);
  assert.equal(lacking("🯅"), true);
  assert.equal(lacking("♣"), false);
}

// --- a canvas that reads the same whatever is on it says nothing of the fonts --------------
{
  const lacking = lacks(() => [255, 255, 255]);
  assert.equal(lacking("🯅"), false, "a browser that hides its canvas leaves the look as it is");
}

// --- the pairs: what is lacking gives way, in place, one for one ------------------------------
{
  const only = (...gone: string[]) => (g: string) => gone.includes(g);
  assert.equal(standIns("·🯅♣*", { "🯅": "o", "♣": "%" }, only("🯅")), "·o♣*");
  assert.equal(standIns("·🯅♣*", { "♣": "%" }, only("🯅")), "·🯅♣*", "with none named for it, it stays");
  assert.equal([...standIns("🯅🯅", { "🯅": "o" }, only("🯅"))].length, 2);
  let asked = 0;
  const count = () => { asked++; return true; };
  assert.equal(standIns("abc", undefined, count), "abc");
  assert.equal(standIns("abc", { c: "d" }, count), "abd");
  assert.equal(asked, 1, "only a character that has a pair is looked for");
}

// --- with no canvas to ask, the text is as it was ------------------------------------------------
assert.equal(drawable("·🯅", { "🯅": "o" }, "monospace"), "·🯅");

console.log("glyphs: ok");
