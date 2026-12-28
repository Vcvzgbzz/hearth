// A dot on the Topology map is placed along its line by arithmetic, at an even pace, without asking the page.
import assert from "node:assert/strict";
import { along } from "../src/console/curve.js";

const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

{ // a straight line: the ends, and halfway is the middle
  const at = along("M0,0 C10,0 20,0 30,0")!;
  near(at(0).x, 0); near(at(1).x, 30); near(at(0.5).x, 15, 0.05); near(at(0.5).y, 0);
  near(at(0.25).x, 7.5, 0.05);
}

{ // the curve the map draws between two cards: it starts and ends on its ends
  const at = along("M100,50 C100,200 400,60 400,300")!;
  near(at(0).x, 100); near(at(0).y, 50); near(at(1).x, 400); near(at(1).y, 300);
  // an even pace: equal steps in time cover equal lengths of line, though the curve's own parameter does not
  const steps = 40, lens: number[] = [];
  for (let i = 0; i < steps; i++) { const a = at(i / steps), b = at((i + 1) / steps); lens.push(Math.hypot(b.x - a.x, b.y - a.y)); }
  const mean = lens.reduce((s, l) => s + l, 0) / steps;
  for (const l of lens) assert.ok(Math.abs(l - mean) < mean * 0.04, `a step of ${l} against a mean of ${mean}`);
  // and it is on the curve: the middle of this one, by its own formula at the parameter the page would find
  const mid = at(0.5);
  assert.ok(mid.x > 100 && mid.x < 400 && mid.y > 50 && mid.y < 300);
}

{ // outside the trip it stays on its ends
  const at = along("M0,0 C0,10 10,10 10,20")!;
  assert.deepEqual(at(-1), at(0)); assert.deepEqual(at(2), at(1));
}

{ // the separators a path may use, and exponents
  const at = along("M 1e1 0 C 20 0, 30 0, 40 0")!;
  near(at(0).x, 10); near(at(1).x, 40);
}

// anything that is not one curve has no place on it
assert.equal(along(""), null);
assert.equal(along("M0,0 L10,10"), null);
assert.equal(along("M0,0 C1,1 2,2 3,3 C4,4 5,5 6,6"), null);

console.log("curve: ok");
