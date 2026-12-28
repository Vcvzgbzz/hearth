// The requests strip: what each column counts, that a request keeps its column as time passes, and what a picked stretch says.
import assert from "node:assert/strict";
import { columns, moment } from "../src/console/strip.js";

// Ten columns of one second, ending at 10s.
const calls = [
  { t: 2500, ms: 1000, ok: true },
  { t: 2600, ms: 100, ok: false },
  { t: 9000, ms: 3000, ok: true },
];
const depth = [{ t: 1500, queued: 2 }, { t: 5500, queued: 0 }];
const a = columns(calls, depth, 10_000, 10_000, 10);
assert.equal(a.each, 1000);
assert.equal(a.end, 10_000);
assert.deepEqual(a.done, [0, 0, 2, 0, 0, 0, 0, 0, 0, 1], "a request counts where it finished, and on an edge in the column that starts there");
assert.deepEqual(a.failed, [0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
assert.deepEqual(a.running.map((x) => Math.round(x * 100) / 100), [0, 0.5, 0.6, 0, 0, 0, 1, 1, 1, 0], "running is the share of the column a request ran through");
assert.deepEqual(a.waiting, [0, 2, 2, 2, 2, 0, 0, 0, 0, 0], "a reading holds until the next one");

// Within a column nothing moves; a column later everything has moved by one.
const same = columns(calls, depth, 9_200, 10_000, 10);
assert.deepEqual(same, a);
const next = columns(calls, depth, 10_100, 10_000, 10);
assert.deepEqual(next.done.slice(0, 9), a.done.slice(1));
assert.deepEqual(next.running.slice(0, 9), a.running.slice(1));

// A request that ended before the window is gone, and one that started before it counts only for what is inside.
assert.deepEqual(columns([{ t: 500, ms: 400, ok: true }], [], 20_000, 10_000, 10).done, new Array(10).fill(0));
assert.equal(columns([{ t: 10_500, ms: 9_000, ok: true }], [], 20_000, 10_000, 10).running[0], 0.5);

// A picked stretch: its end is not in it, and what was waiting as it began counts.
assert.deepEqual(moment(calls, depth, [2000, 9000]), { done: 2, failed: 1, waiting: 2, slowest: calls[0] });
assert.deepEqual(moment(calls, depth, [6000, 7000]), { done: 0, failed: 0, waiting: 0, slowest: null });

console.log("strip: ok");
