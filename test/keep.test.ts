// What the map is given on an update: a card or line that says what it said before is the object it was, so it is not drawn again.
import assert from "node:assert/strict";
import { carried, kept, same } from "../src/console/keep.js";

// same: by what a thing says, through lists and objects; a function is only itself
const icon = (size: number) => ({ $$typeof: Symbol.for("react.transitional.element"), type: "svg", key: null, props: { size } });
const run = () => {};
assert.ok(same({ a: 1, b: [1, { c: "x" }], i: icon(14), f: run }, { a: 1, b: [1, { c: "x" }], i: icon(14), f: run }));
assert.ok(!same({ a: 1 }, { a: 2 }));
assert.ok(!same({ a: 1 }, { a: 1, b: undefined }));
assert.ok(!same([1, 2], [1, 2, 3]));
assert.ok(!same({ i: icon(14) }, { i: icon(13) }));
assert.ok(!same({ f: () => {} }, { f: () => {} }));
assert.ok(!same([1], { 0: 1 }));
assert.ok(same(null, null) && !same(null, {}) && !same(undefined, null) && same(NaN, NaN));

// kept: each unchanged item is the old object; a changed, new or moved one is the fresh one
type Card = { id: string; position: { x: number; y: number }; data: { title: string; sub: string; icon: unknown }; measured?: { width: number; height: number }; selected?: boolean };
const card = (id: string, sub: string, x = 0): Card => ({ id, position: { x, y: 0 }, data: { title: id, sub, icon: icon(14) } });
const before = [card("a", "idle"), card("b", "idle"), card("c", "idle")];
const after = kept([card("a", "idle"), card("b", "1 running"), card("d", "idle")], before);
assert.equal(after[0], before[0]);
assert.notEqual(after[1], before[1]);
assert.equal(after[1]!.data.sub, "1 running");
assert.equal(after[2]!.id, "d");
// nothing changed at all: the list itself is the old list
assert.equal(kept([card("a", "idle"), card("b", "idle"), card("c", "idle")], before), before);
// one fewer, or another order, is another list
assert.notEqual(kept([card("a", "idle"), card("b", "idle")], before), before);
assert.notEqual(kept([card("b", "idle"), card("a", "idle"), card("c", "idle")], before), before);
assert.equal(kept([card("a", "idle", 5)], before)[0]!.position.x, 5);

// carried: what is on the page keeps its measured size; an unchanged card is the very object on the page
const laid = [card("a", "idle"), card("b", "idle")];
const first = carried(laid, [], null);
assert.deepEqual(first, laid);
const measured = first.map((n) => ({ ...n, measured: { width: 100, height: 40 } }));
const second = carried(laid, measured, null);
assert.deepEqual(second[0]!.measured, { width: 100, height: 40 });
assert.equal(second[0]!.data, laid[0]!.data);
// the same layout again: nothing is new, and neither is the list
const third = carried(laid, second, null);
assert.equal(third, second);
// one card changed: only that one is new, and it keeps its size
const relaid = kept([card("a", "idle"), card("b", "2 running")], laid);
const fourth = carried(relaid, third, null);
assert.equal(fourth[0], third[0]);
assert.notEqual(fourth[1], third[1]);
assert.deepEqual(fourth[1]!.measured, { width: 100, height: 40 });
assert.equal(fourth[1]!.data.sub, "2 running");
// a card being dragged stays where the pointer has it, and goes back when it is let go
const dragged = fourth.map((n) => (n.id === "a" ? { ...n, position: { x: 50, y: 60 } } : n));
const during = carried(relaid, dragged, "a");
assert.deepEqual(during[0]!.position, { x: 50, y: 60 });
assert.equal(carried(relaid, during, "a"), during);
assert.deepEqual(carried(relaid, during, null)[0]!.position, { x: 0, y: 0 });
// what the page changed about a card other than its place and size (React Flow marks one selected) does not outlive a new layout of it, as before
assert.equal("selected" in carried(kept([card("a", "busy")], laid), [{ ...laid[0]!, selected: true }], null)[0]!, false);

console.log("keep: ok");
