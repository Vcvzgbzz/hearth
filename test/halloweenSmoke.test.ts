/**
 * When Halloween's bat and ghost show themselves, by the arithmetic of the
 * shader's own text: seldom by the calendar, soon in a preview, the ghost only
 * where its whole visit fits between six in the evening and midnight, and
 * neither while the frame is held still.
 */
import assert from "node:assert/strict";

import { halloweenSmoke } from "../src/console/seasons/halloweenSmoke.js";

const NONE = -1e6;
const part = (name: string): string => {
  const from = halloweenSmoke.glsl.indexOf(`void ${name}(`);
  assert.ok(from >= 0, name);
  return halloweenSmoke.glsl.slice(from).split("\n}")[0]!;
};
const num = (name: string) => Number(new RegExp(`\\b${name}=([\\d.]+);`).exec(halloweenSmoke.glsl)![1]);
/** The shader's `float <name>=...;` in `body`, as a function; what is left of it is plain arithmetic in both languages. */
const line = (body: string, name: string, ...args: string[]) => {
  const m = new RegExp(`float ${name}=([^;]+);`).exec(body);
  assert.ok(m, name);
  return new Function(...args, `const max=Math.max; return ${m[1]};`) as (...v: unknown[]) => number;
};
type Now = { preview?: number; day?: number };
/** How far into its timetable a thing is, on a node whose seeds are all `seed`. */
const clockOf = (name: string) => {
  const at = line(part(name), "at", "t", "uPreviewAt", "uDayAt", "uSeed");
  return (t: number, seed: number, { preview = NONE, day = NONE }: Now = {}) => at(t, preview, day, { x: seed, y: seed });
};
const near = (got: number, want: number) => assert.ok(Math.abs(got - want) < 1e-6, `${got}, not ${want}`);

// --- by the calendar the first comes 90 to 300 seconds after the page opened ------------------
for (const name of ["bat", "ghost"]) {
  const at = clockOf(name);
  near(at(90, 0), 0);
  near(at(300, 1), 0);
}
// A page open at midnight counts from the day: its first turn is long over by the evening.
near(clockOf("ghost")(5090, 0, { day: 5000 }), 0);

// --- in a preview, 10 to 20 seconds after it came up, however long the page was open ----------
for (const name of ["bat", "ghost"]) for (const up of [0, 3, 5000]) for (const day of [NONE, up]) {
  const at = clockOf(name), first = (seed: number) => -at(up, seed, { preview: up, day });
  assert.ok(first(0) >= 10 && first(1) <= 20 && first(1) > first(0), `${name}: ${first(0)} to ${first(1)}`);
}

// --- and then the same rhythm: three to seven minutes from one to the next --------------------
for (const [every, late, lasts] of [["BAT_EVERY", "BAT_LATE", 60], ["GHOST_EVERY", "GHOST_LATE", num("GHOST_LIFE")]] as const) {
  assert.equal(num(every), 300);
  assert.equal(num(late), 120);
  assert.ok(num(late) + lasts < num(every), "the latest is done before the next turn begins");
}

// --- the ghost comes only where its whole visit fits between six and midnight ------------------
{
  const body = part("ghost"), began = line(body, "began", "uHour", "on"), gate = /if\((began[^;]+)\) return;/.exec(body);
  assert.ok(gate);
  const refused = new Function("began", "GHOST_LIFE", `return ${gate[1]};`) as (began: number, life: number) => boolean;
  const LIFE = num("GHOST_LIFE");
  /** Whether it shows in each of a visit's frames, born `secs` after `hour`. */
  const shows = (hour: number, secs: number) => {
    const seen = Array.from({ length: LIFE * 30 }, (_, i) => i / 30).map((on) => !refused(began(hour + (secs + on) / 3600, on), LIFE));
    assert.ok(seen.every((s) => s === seen[0]), "all of it or none");
    return seen[0];
  };
  assert.equal(shows(18, -0.05), false);
  assert.equal(shows(18, 0.05), true);
  assert.equal(shows(24, -LIFE - 0.05), true);
  assert.equal(shows(24, -LIFE + 0.05), false);
  assert.equal(shows(12, 0), false);
}

// --- nothing of it hangs in the air of a frame held still ---------------------------------------
assert.match(halloweenSmoke.glsl, /void season\([^)]*\)\{\s*if\(uStill>0\.5\) return;/);

console.log("halloweenSmoke: ok");
