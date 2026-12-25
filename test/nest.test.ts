/**
 * Eggs in the smoke: a few on the day and none in the week, low by the coals,
 * none over another or under the sidebar's hint, and each the same egg on
 * every page, so one that is popped is popped on all of them.
 */
import assert from "node:assert/strict";

import { seedOf } from "../src/console/fire.js";
import { easterSmoke, EGG } from "../src/console/seasons/easterSmoke.js";
import { nest, NEST_H, NEST_W } from "../src/console/seasons/nest.js";
import { claim, SPOTS, type Spot } from "../src/console/seasons/spots.js";

const seeds = Array.from({ length: 400 }, (_, i) => seedOf(`node-${i}`));
const left = (s: Spot) => s.x - NEST_W / 2, top = (s: Spot) => s.y - NEST_H / 2;

// --- its size is the picture's, and the smoke is given its places ---------------------
{
  assert.deepEqual([NEST_W, NEST_H], [[...EGG[0]!].length, EGG.length]);
  assert.equal(easterSmoke.spots, nest);
}

// --- none in the week, three to five on the day, the same every time ------------------
{
  const counts = new Set<number>();
  for (const seed of seeds) {
    assert.deepEqual(nest(seed, 137, 68, false), []);
    const eggs = nest(seed, 137, 68, true);
    counts.add(eggs.length);
    assert.deepEqual(eggs, nest(seed, 137, 68, true));
  }
  assert.deepEqual([...counts].sort(), [3, 4, 5]);
  assert.notDeepEqual(nest(seeds[0]!, 137, 68, true), nest(seeds[1]!, 137, 68, true), "each node hides its own");
}

// --- on every size of smoke: on whole cells, low, inside it, clear of the hint and of each other --
{
  for (const seed of seeds) for (const cols of [5, 7, 13, 23, 26, 60, 137, 320]) for (const rows of [16, 30, 68, 118]) {
    const eggs = nest(seed, cols, rows, true), where = `${cols}x${rows}`;
    assert.ok(eggs.length >= 1 && eggs.length <= SPOTS, where);
    eggs.forEach((s, i) => {
      assert.ok(Number.isInteger(left(s)) && Number.isInteger(top(s)), `${where}: on whole cells`);
      assert.ok(left(s) >= 0 && left(s) + NEST_W <= cols, `${where}: inside across`);
      assert.ok(top(s) >= rows / 2 && top(s) + NEST_H <= rows - 3, `${where}: low, and above the hint`);
      if (i > 0) assert.ok(left(eggs[i - 1]!) + NEST_W <= left(s), `${where}: beside the last, not on it`);
      if (i > 0 && rows >= 30 && left(s) - left(eggs[i - 1]!) < 14) assert.ok(Math.abs(top(s) - top(eggs[i - 1]!)) >= 2, `${where}: two close together are not in a row`);
    });
  }
  assert.equal(nest(seeds[0]!, 7, 60, true).length, 1, "a strip one egg wide has one");
  assert.deepEqual(nest(seeds[0]!, 4, 60, true), [], "one with no width for an egg has none");
  assert.deepEqual(nest(seeds[0]!, 60, 6, true), [], "nor one with no height");
}

// --- a click anywhere on an egg claims that egg, and one well away claims none ---------
{
  for (const seed of seeds) for (const cols of [7, 13, 21, 23, 26, 35, 60, 137]) for (const rows of [16, 30, 68]) {
    const eggs = nest(seed, cols, rows, true);
    eggs.forEach((s, i) => {
      assert.equal(claim(eggs, [], s.x, s.y), i);
      for (const [dx, dy] of [[0.1, 0.1], [4.9, 0.1], [0.1, 3.9], [4.9, 3.9]] as const) {
        const x = left(s) + dx, y = top(s) + dy, taken: number[] = [];
        assert.equal(claim(eggs, taken, x, y), i, "the egg it is on, not one beside it");
        taken[i] = 1;
        assert.equal(claim(eggs, taken, x, y), -1, "and a second click there finds no other");
      }
      assert.equal(claim(eggs, [], s.x, top(s) - 8), -1);
    });
  }
}

// --- a burst is asked for as far out as its specks go ------------------------------------
{
  const num = (re: RegExp) => { const m = re.exec(easterSmoke.glsl); assert.ok(m, `${re}`); return m.slice(1).map(Number); };
  const [pop] = num(/float POP=([\d.]+);/), [bx, by] = num(/abs\(d\.x-2\.0\)>([\d.]+)\|\|abs\(d\.y-1\.5\)>([\d.]+)/);
  const [near, more, slow] = num(/far=\(([\d.]+)\+([\d.]+)\*roll\(f,e,6u\)\)\*\(1\.0-exp\(-([\d.]+)\*since\)\)/);
  const [flat, sink] = num(/vec2\(cos\(ang\),-([\d.]+)\*sin\(ang\)\)\*far\+vec2\(0\.0,([\d.]+)\*since\*since\)/);
  for (let s = 0; s <= pop!; s += pop! / 100) {
    const far = (near! + more!) * (1 - Math.exp(-slow! * s)), down = flat! * far + sink! * s * s, up = sink! * s * s - flat! * far;
    for (const x of [far, -far]) assert.ok(Math.abs(Math.floor(NEST_W / 2 + x) - 2) <= bx!, `across, ${s} s in`);
    for (const y of [down, up]) assert.ok(Math.abs(Math.floor(NEST_H / 2 + y) - 1.5) <= by!, `up and down, ${s} s in`);
  }
}

console.log("nest: ok");
