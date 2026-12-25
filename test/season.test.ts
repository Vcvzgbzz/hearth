/**
 * The console's holidays: whose week a date falls in and whether it is the day
 * itself, by the browser's own calendar, with nothing on an ordinary day.
 */
import assert from "node:assert/strict";

import { SMOKES, type SmokeArt } from "../src/console/seasons/smokes.js";
import { DECL, faultOf, MAIN, spliceDensity, spliceGlyph } from "../src/console/seasons/splice.js";
import { claim, spotUniform, type Spot } from "../src/console/seasons/spots.js";
import { sprite } from "../src/console/seasons/sprite.js";
import { choiceOf, dayOf, held, HOLIDAYS, hourOf, seasonOn, showing, storedOf, switchFor, untilMidnight, type Choice } from "../src/console/season.js";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day, 12);

// --- the fixed days and both edges of their weeks ------------------------------------
{
  assert.deepEqual(seasonOn(d(2026, 12, 25)), { holiday: "christmas", day: true });
  assert.deepEqual(seasonOn(d(2026, 12, 19)), { holiday: "christmas", day: false });
  assert.equal(seasonOn(d(2026, 12, 18)), null);
  assert.deepEqual(seasonOn(d(2026, 12, 26)), { holiday: "new-year", day: false });
  assert.deepEqual(seasonOn(d(2026, 12, 31)), { holiday: "new-year", day: false });
  assert.deepEqual(seasonOn(d(2027, 1, 1)), { holiday: "new-year", day: true });
  assert.equal(seasonOn(d(2027, 1, 2)), null);
  assert.deepEqual(seasonOn(d(2027, 2, 8)), { holiday: "valentine", day: false });
  assert.deepEqual(seasonOn(d(2027, 2, 14)), { holiday: "valentine", day: true });
  assert.deepEqual(seasonOn(d(2027, 3, 17)), { holiday: "st-patrick", day: true });
  assert.deepEqual(seasonOn(d(2027, 7, 4)), { holiday: "independence", day: true });
  assert.deepEqual(seasonOn(d(2027, 6, 28)), { holiday: "independence", day: false });
  assert.deepEqual(seasonOn(d(2027, 10, 25)), { holiday: "halloween", day: false });
  assert.deepEqual(seasonOn(d(2027, 10, 31)), { holiday: "halloween", day: true });
  assert.equal(seasonOn(d(2027, 11, 1)), null);
}

// --- the computed days ---------------------------------------------------------------
{
  assert.deepEqual(dayOf("easter", 2025), [4, 20]);
  assert.deepEqual(dayOf("easter", 2026), [4, 5]);
  assert.deepEqual(dayOf("easter", 2027), [3, 28]);
  assert.deepEqual(dayOf("easter", 2038), [4, 25]);
  assert.deepEqual(dayOf("thanksgiving", 2026), [11, 26]);
  assert.deepEqual(dayOf("thanksgiving", 2027), [11, 25]);
  assert.deepEqual(dayOf("thanksgiving", 2029), [11, 22]);
  assert.deepEqual(seasonOn(d(2027, 3, 22)), { holiday: "easter", day: false });
  assert.deepEqual(seasonOn(d(2027, 11, 19)), { holiday: "thanksgiving", day: false });
  assert.equal(seasonOn(d(2027, 11, 26)), null);
}

// --- when two weeks collide the earlier day shows until it has passed ----------------
{
  // Easter 2008 is Mar 23: its week would start on St. Patrick's own day.
  assert.deepEqual(dayOf("easter", 2008), [3, 23]);
  assert.deepEqual(seasonOn(d(2008, 3, 17)), { holiday: "st-patrick", day: true });
  assert.deepEqual(seasonOn(d(2008, 3, 18)), { holiday: "easter", day: false });
}

// --- ordinary days, a leap day and a date that is not one ----------------------------
{
  assert.equal(seasonOn(d(2027, 5, 15)), null);
  assert.equal(seasonOn(d(2028, 2, 29)), null);
  assert.equal(seasonOn(new Date(Number.NaN)), null);
}

// --- every holiday has its day every year, and the list is whole ---------------------
{
  assert.equal(HOLIDAYS.length, 8);
  for (let y = 2024; y <= 2060; y++) {
    for (const h of HOLIDAYS) assert.deepEqual(seasonOn(d(y, ...dayOf(h, y))), { holiday: h, day: true }, `${h} ${y}`);
  }
}

// --- the stored choice: junk reads as automatic --------------------------------------
{
  assert.equal(choiceOf(null), "auto");
  assert.equal(choiceOf(undefined), "auto");
  assert.equal(choiceOf(""), "auto");
  assert.equal(choiceOf("xmas"), "auto");
  assert.equal(choiceOf("christmas:"), "auto");
  assert.equal(choiceOf("christmas:night"), "auto");
  assert.equal(choiceOf("off"), "off");
  assert.deepEqual(choiceOf("christmas"), { holiday: "christmas", day: false });
  assert.deepEqual(choiceOf("halloween:day"), { holiday: "halloween", day: true });
  const all: Choice[] = ["auto", "off", { holiday: "easter", day: true }, { holiday: "easter", day: false }];
  for (const c of all) assert.deepEqual(choiceOf(storedOf(c)), c);
  assert.equal(storedOf("auto"), null, "automatic stores nothing");
}

// --- what shows: nothing when off, the preview when forced, else the calendar --------
{
  assert.equal(showing("off", d(2026, 12, 25)), null);
  assert.deepEqual(showing("auto", d(2026, 12, 25)), { holiday: "christmas", day: true });
  assert.equal(showing("auto", d(2027, 5, 15)), null);
  assert.deepEqual(showing({ holiday: "halloween", day: true }, d(2027, 5, 15)), { holiday: "halloween", day: true });
}

// --- only what the operator keeps: the calendar passes over the rest, and so does a preview ----
{
  assert.equal(seasonOn(d(2026, 12, 25), []), null);
  assert.equal(seasonOn(d(2026, 12, 25), ["halloween"]), null);
  assert.deepEqual(seasonOn(d(2026, 12, 25), ["christmas"]), { holiday: "christmas", day: true });
  // Where two weeks overlap, the one that is kept has them both: Easter 2008 is Mar 23.
  assert.deepEqual(seasonOn(d(2008, 3, 17), ["easter"]), { holiday: "easter", day: false });
  const preview: Choice = { holiday: "easter", day: true };
  assert.equal(held(preview, ["easter"]), preview);
  assert.equal(held(preview, ["christmas"]), "auto");
  assert.equal(held("off", []), "off");
  assert.equal(held("auto", ["christmas"]), "auto");
  assert.deepEqual(showing(preview, d(2026, 12, 25), ["christmas"]), { holiday: "christmas", day: true }, "the calendar's answer in its place");
  assert.equal(showing("auto", d(2026, 12, 25), ["easter"]), null);
}

// --- the wait for midnight is never shorter than a second ----------------------------
{
  assert.equal(untilMidnight(new Date(2027, 4, 15, 23, 59, 30)), 30_000);
  assert.equal(untilMidnight(new Date(2027, 4, 15, 0, 0, 0)), 86_400_000);
  assert.equal(untilMidnight(new Date(2027, 4, 15, 23, 59, 59, 900)), 1000);
}

// --- with no holiday the smoke's shaders are the ones that ship ----------------------
const base = `#version 300 es\nuniform float uT;\n${DECL}\nvoid main(){\n  float ember=0.0;\n  ${MAIN}\n}`;
const art: SmokeArt = {
  glyphs: "·*",
  kinds: [{ from: 0, count: 2, tone: 0 }],
  tones: [{ light: "#789", dark: "#fff" }],
  glsl: "void season(vec2 c,float t,inout float b,inout float age,inout float kind){b=0.0;}",
};
{
  assert.equal(spliceDensity(base), base);
  assert.equal(spliceGlyph(base), base);
}

// --- with one, its code is declared once, before main, and called once ---------------
{
  const spliced = spliceDensity(base, art);
  const at = spliced.indexOf("uniform float uDay;");
  assert.ok(at > 0 && at < spliced.indexOf("void main()"), "uDay is declared before main");
  assert.equal(spliced.split("void season(").length, 2, "declared once");
  assert.equal(spliced.split("season(c,").length, 2, "called once");
  assert.ok(spliced.indexOf("season(c,") > spliced.indexOf("void main()"), "called in main");
  assert.ok(!spliced.includes(DECL) && !spliced.includes(MAIN), "no marker is left");
  const glyph = spliceGlyph(base, art);
  assert.ok(glyph.includes("uSeasonAt") && glyph.includes("uKind") && glyph.includes("uTone"));
  assert.ok(!glyph.includes(DECL) && !glyph.includes(MAIN), "no marker is left");
}

// --- an art that cannot work is named, not compiled ----------------------------------
{
  const k = art.kinds[0]!;
  assert.equal(faultOf(art), null);
  assert.match(faultOf({ ...art, kinds: [] })!, /kind/);
  assert.match(faultOf({ ...art, kinds: [k, k, k, k] })!, /kind/);
  assert.match(faultOf({ ...art, kinds: [{ from: 1, count: 2, tone: 0 }] })!, /glyph/);
  assert.match(faultOf({ ...art, kinds: [{ from: 0, count: 0, tone: 0 }] })!, /glyph/);
  assert.match(faultOf({ ...art, kinds: [{ from: 0, count: 2, tone: 1 }] })!, /tone/);
  assert.equal(faultOf({ ...art, fallbacks: { "·": "." } }), null);
  assert.match(faultOf({ ...art, fallbacks: { "x": "." } })!, /fallback.*does not have/);
  for (const bad of ["", "ab"]) assert.match(faultOf({ ...art, fallbacks: { "·": bad } })!, /fallback.*one character/);
  assert.match(faultOf({ ...art, glsl: "void other(){}" })!, /season/);
  assert.match(faultOf({ ...art, glsl: "#version 300 es\n" + art.glsl })!, /version/);
  assert.match(faultOf({ ...art, glsl: art.glsl + "\nvoid main(){}" })!, /main/);
}

// --- a holiday with something in the smoke has a name to be previewed by ----------------
{
  // By a path the test's own compile does not follow: the entries hold browser code.
  const path = "../src/console/seasons/index.js";
  const { SEASONS } = await import(path) as { SEASONS: Record<string, { label: string }> };
  for (const name of Object.keys(SMOKES)) assert.ok(SEASONS[name]?.label, `${name} is in SEASONS, with a label`);
}

// --- the header's switch: shown when there is something to switch, and it never strands --
{
  const preview: Choice = { holiday: "christmas", day: false };
  assert.equal(switchFor("auto", false), null, "an ordinary day has no switch");
  assert.equal(switchFor("off", false), null, "off, out of season, has no switch");
  assert.deepEqual(switchFor("auto", true), { state: "on", next: "off" });
  assert.deepEqual(switchFor("off", true), { state: "off", next: "auto" });
  // Ending a preview goes back to automatic, so it cannot leave the touches off for good.
  assert.deepEqual(switchFor(preview, false), { state: "preview", next: "auto" });
  assert.deepEqual(switchFor(preview, true), { state: "preview", next: "auto" });
}

// --- a browser that refuses storage gets the calendar, and can still choose ----------
{
  const refuse = () => { throw new Error("storage is off"); };
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: refuse, setItem: refuse, removeItem: refuse }, configurable: true });
  // By a path the test's own compile does not follow: the store is browser code.
  const path = "../src/console/seasonStore.js";
  const store = await import(path) as { getChoice(): Choice; setChoice(c: Choice): void; getSeason(): unknown };
  assert.equal(store.getChoice(), "auto");
  store.setChoice("off");
  assert.equal(store.getChoice(), "off", "the choice holds for this page even when it cannot be kept");
  assert.equal(store.getSeason(), null);
}

// --- what a holiday can tell the time by ----------------------------------------------
{
  assert.equal(hourOf(new Date(2027, 9, 31, 18, 30, 0), "auto"), 18.5);
  assert.equal(hourOf(new Date(2027, 9, 31, 0, 0, 36), "auto"), 0.01);
  // To the millisecond: an effect born at the stroke of six neither comes early nor blinks out.
  assert.equal(hourOf(new Date(2027, 9, 31, 18, 0, 0, 900), "auto"), 18.00025);
  assert.ok(Math.abs(hourOf(new Date(2027, 9, 31, 23, 59, 59, 999), "auto") - 24) < 1e-6);
  // A preview is looked at whenever it suits: it is always evening there.
  assert.equal(hourOf(new Date(2027, 4, 15, 9, 0, 0), { holiday: "halloween", day: true }), 21);
  assert.equal(hourOf(new Date(Number.NaN), "auto"), 12, "a date that is not one is midday");
  const spliced = spliceDensity(base, art);
  for (const u of ["uDay", "uHour", "uDayAt", "uPreviewAt", "uStill", "uStokeAt"]) assert.ok(spliced.includes(`uniform float ${u};`), `${u} is declared for the holiday`);
  // A holiday draws its lots with roll(), declared for it once, ahead of its own code.
  assert.equal(spliced.split("float roll(").length, 2);
  assert.ok(spliced.indexOf("float roll(") < spliced.indexOf("void season("));
  assert.equal(spliceDensity(base).includes("roll("), false, "and not at all with no holiday");
}

// --- a picture becomes the tables a holiday's shader reads ---------------------------
{
  const s = sprite([" o/", "/| "], ["  r", "   "], "/", "o/|");
  assert.equal(s.wide, 3);
  assert.deepEqual(s.rows, ["int[3](0,11,1)", "int[3](12,13,0)"], "0 nothing, 1.. a marked glyph, 11.. a plain one");
  assert.throws(() => sprite(["ab"], ["  "], "", "a"), /"b"/, "a glyph its sets do not have is named");
  assert.throws(() => sprite(["ab", "a"], ["  ", " "], "", "ab"), /width/);
  assert.throws(() => sprite(["a"], [" "], "0123456789x", "a"), /ten/);
}

// --- a click claims the nearest spot it reaches, once, and a claimed spot stays claimed ---
{
  const spots: Spot[] = [{ x: 10, y: 40, r: 3 }, { x: 14, y: 40, r: 3 }, { x: 60, y: 42, r: 2 }];
  const taken: (number | undefined)[] = [];
  assert.equal(claim(spots, taken, 11, 40), 0, "the nearer of two in reach");
  assert.equal(claim(spots, taken, 13.5, 41), 1);
  assert.equal(claim(spots, taken, 30, 40), -1, "a click that reaches none claims none");
  assert.equal(claim(spots, taken, 60, 45), -1, "just out of reach");
  taken[0] = 12.5;
  assert.equal(claim(spots, taken, 11, 40), 1, "a claimed spot is passed over for the next in reach");
  taken[1] = 13;
  assert.equal(claim(spots, taken, 11, 40), -1);
  // What the shader is handed: eight of (x, y, when it was claimed or -1, whether it is there).
  const u = spotUniform(spots, taken);
  assert.equal(u.length, 32);
  assert.deepEqual([...u.slice(0, 12)], [10, 40, 12.5, 1, 14, 40, 13, 1, 60, 42, -1, 1]);
  assert.deepEqual([...u.slice(12)], new Array(20).fill(0), "the rest are not there");
  // Under reduced motion time is held at one moment, which a claim may be later than: it reads as long gone.
  assert.deepEqual([...spotUniform(spots, taken, true).slice(0, 12)], [10, 40, 0, 1, 14, 40, 0, 1, 60, 42, -1, 1]);
  assert.equal(spotUniform(Array.from({ length: 12 }, (_, i) => ({ x: i, y: 0, r: 1 })), []).length, 32, "never more than eight");
  const spliced = spliceDensity(base, art);
  assert.ok(spliced.includes("uniform vec4 uSpot[8];") && spliced.includes("uniform vec4 uStokeTimes;"));
}

console.log("season: ok");
