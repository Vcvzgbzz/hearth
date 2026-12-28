/** Every colour the console sets text in reads at 4.5:1 on each surface text sits on, in both themes. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Oklch = [number, number, number];

/** Relative luminance, by way of linear sRGB. */
function luminance([L, C, H]: Oklch): number {
  const h = (H * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const on = (x: number) => Math.min(1, Math.max(0, x));
  return 0.2126 * on(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
    + 0.7152 * on(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
    + 0.0722 * on(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}
function contrast(x: Oklch, y: Oklch): number {
  const [hi, lo] = [luminance(x), luminance(y)].sort((a, b) => b - a) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
assert.equal(Math.round(contrast([1, 0, 0], [0, 0, 0])), 21);

const css = readFileSync(new URL("../src/console/app.css", import.meta.url), "utf8");
const tokens = (block: RegExp): Record<string, Oklch> => Object.fromEntries(
  [...css.match(block)![0].matchAll(/--([a-z-]+): oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)].map((m) => [m[1]!, [Number(m[2]), Number(m[3]), Number(m[4])]]),
);
const light = tokens(/:root \{[^}]*--bg[^}]*\}/);
const themes = { light, dark: { ...light, ...tokens(/\.dark \{[^}]*--bg[^}]*\}/) } };

const SURFACES = ["bg", "panel", "muted"];
const low: string[] = [];
for (const [theme, t] of Object.entries(themes)) {
  for (const k of Object.keys(t).filter((k) => ![...SURFACES, "border", "nav", "on-primary"].includes(k))) {
    for (const s of SURFACES) {
      const c = contrast(t[k]!, t[s]!);
      if (c < 4.5) low.push(`${theme}: ${k} on ${s} is ${c.toFixed(2)}`);
    }
  }
  const c = contrast(t["on-primary"]!, t.accent!);
  if (c < 4.5) low.push(`${theme}: a primary button's words are ${c.toFixed(2)}`);
}
assert.deepEqual(low, []);

console.log("contrast.test.ts ok");
