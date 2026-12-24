/**
 * The clock the clover and the rainbow share: neither ever crosses the other,
 * the day's first of each comes when it should however the day began, and a
 * clover is drawn whole or not at all. Read from the shader's own text.
 */
import assert from "node:assert/strict";

import { SMOKES } from "../src/console/seasons/smokes.js";
import { BOW_AT, BOW_FIRST, BOW_LIFE, CLOVER_LATE, CLOVER_LIFE, SOON, TURN, WEEK_FIRST } from "../src/console/seasons/stPatrickSmoke.js";

const GLSL = SMOKES["st-patrick"]!.glsl;

const NEVER = -1e6;

/** The shader's functions of plain numbers, run as script. `third` stands for a division by three, which a GPU may round. */
function shader({ day = false, dayAt = NEVER, previewAt = NEVER, still = false, third = "/3.0" } = {}) {
  const consts = [...GLSL.matchAll(/const (?:float|int) (\w+)=([\d.]+);/g)].map((m) => `const ${m[1]}=${m[2]};`).join("");
  const body = (name: string) => {
    const m = new RegExp(`(?:float|bool) ${name}\\(([^)]*)\\)\\{([^}]*)\\}`).exec(GLSL);
    assert.ok(m, `the shader has ${name}()`);
    return `const ${name}=(${m[1]!.replace(/float /g, "")})=>{${m[2]!.replace(/float (\w+)=/g, "let $1=").replaceAll("float(CW)", "CW").replaceAll("/3.0", third)}};`;
  };
  const names = ["since", "turns", "bowClock", "bowTurn", "cloverFits", "cloverLeft"];
  return new Function("uDay", "uDayAt", "uPreviewAt", "uStill", "floor", `${consts}${names.map(body).join("")}return {${names.join(",")},CW};`)(day ? 1 : 0, dayAt, previewAt, still ? 1 : 0, Math.floor) as {
    since(t: number): number; turns(t: number): number; bowClock(t: number): number; bowTurn(turn: number, lot: number): boolean;
    cloverFits(room: number): boolean; cloverLeft(from: number, room: number, lot: number, sway: number): number; CW: number;
  };
}

// --- a turn has room for every clover, and then for a rainbow ----------------------------
assert.ok(CLOVER_LATE + CLOVER_LIFE + BOW_LIFE < TURN);
assert.ok(BOW_AT > CLOVER_LATE + CLOVER_LIFE && BOW_AT + BOW_LIFE <= TURN);
for (const clock of [{}, { dayAt: 500 }, { previewAt: 40 }, { dayAt: 40, previewAt: 40 }]) {
  const s = shader({ day: true, ...clock });
  let clovers = 0, bows = 0;
  for (let t = 0; t < 500 + 4 * TURN; t += 0.05) {
    const at = s.turns(t), bow = s.bowClock(t);
    const clover = at >= 0 && at % TURN <= CLOVER_LATE + CLOVER_LIFE, bowed = bow >= 0 && bow % TURN <= BOW_LIFE;
    assert.ok(!(clover && bowed), `both at ${t}`);
    clovers += +clover;
    bows += +bowed;
  }
  assert.ok(clovers > 0 && bows > 0);
}

// --- by the calendar the first of each is a while coming; the day counts from its start, if it was seen --
assert.ok(WEEK_FIRST >= 60 && TURN > 110 && BOW_FIRST >= 90 && BOW_FIRST <= 300);
assert.equal(shader().turns(WEEK_FIRST), 0, "in the week a clover");
for (const [dayAt, from] of [[NEVER, 0], [500, 500]] as const) {
  const s = shader({ day: true, dayAt });
  assert.ok(Math.abs(s.bowClock(from + BOW_FIRST)) < 1e-9, `a rainbow, the day having begun at ${dayAt}`);
  assert.ok(s.turns(from + BOW_FIRST + BOW_LIFE) < 0 && s.turns(from + BOW_FIRST + BOW_LIFE + 3) > 0, "and once it has gone, a clover");
}

// --- in a preview it comes soon after that came up, picked or held, and then keeps the same turns --
assert.ok(SOON >= 10 && SOON <= 20);
assert.equal(shader({ previewAt: 300 }).turns(300 + SOON), 0);
for (const dayAt of [NEVER, 300]) assert.ok(Math.abs(shader({ day: true, dayAt, previewAt: 300 }).bowClock(300 + SOON)) < 1e-9);

// --- where nothing moves, the week's clover is on its way and the day's rainbow fully lit --
for (const t of [40, 5000]) {
  const clover = shader({ still: true }).turns(t), bow = shader({ day: true, still: true }).bowClock(t);
  assert.ok(clover > 0.12 * CLOVER_LIFE && clover < 0.7 * CLOVER_LIFE, `${clover} s in`);
  assert.ok(bow >= 5.5 && bow <= 10, `${bow} s in`);
}

// --- one rainbow in every three turns, also where a third is rounded down -----------------
for (const third of ["/3.0", `*${1 / 3 - 2 ** -25}`]) {
  const s = shader({ day: true, third });
  assert.ok(s.bowTurn(0, 0) && s.bowTurn(0, 0.9), "the first turn has one");
  for (const lot of [0.2, 0.8]) for (let three = 1; three < 300; three++) {
    const has = [0, 1, 2].filter((i) => s.bowTurn(three * 3 + i, lot));
    assert.deepEqual(has, [lot < 0.5 ? 1 : 0], `turns from ${three * 3}, a third as ${third}`);
  }
}

// --- a clover is inside its own place, or the place is too narrow and has none ------------
{
  const s = shader();
  assert.match(GLSL, /if\(!cloverFits\(room\)\) return;/);
  assert.ok(!s.cloverFits(7) && s.cloverFits(26));
  for (let room = 1; room <= 140; room += 0.5) {
    if (!s.cloverFits(room)) continue;
    for (let lot = 0; lot < 1; lot += 0.01) for (const sway of [-1, 0, 1]) {
      const left = s.cloverLeft(0, room, lot, sway);
      assert.ok(left >= 0 && left + s.CW <= room, `${left} in ${room}`);
    }
  }
}

console.log("stPatrickSmoke: ok");
