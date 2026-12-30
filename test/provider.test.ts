/**
 * A provider asked again for its models: nothing offered now may be dropped, or moved, without being unticked;
 * and its ids read as names, each keeping the id a request must use.
 */
import assert from "node:assert/strict";

import { grouped, listed, named, repicked } from "../src/console/provider.js";

const had = ["large", "alias", "small"];
assert.deepEqual(listed(had, ["fresh", "large", "small"]), { models: ["large", "alias", "small", "fresh"], unlisted: ["alias"] },
  "a name the provider does not list stays, and is said to be missing");
assert.deepEqual(listed([], ["a", "b"]), { models: ["a", "b"], unlisted: [] });

assert.deepEqual(repicked(had, ["fresh", "small", "large"]), ["large", "small", "fresh"], "the file's order stands and additions follow");
assert.deepEqual(repicked(had, ["alias", "small", "large"]), had, "unticked and ticked again is no change");

const says = (id: string) => { const n = named(id); return [n.family, n.label]; };
assert.deepEqual(says("acme-large-4-5"), ["Acme Large", "4.5"], "a version written with dashes");
assert.deepEqual(says("acme-large-4-5-20250131"), ["Acme Large", "4.5 · 2025-01-31"], "a dated build is told from its alias");
assert.deepEqual(says("acme-4o-mini-2025-01-31"), ["Acme", "4o Mini · 2025-01-31"]);
assert.deepEqual(says("gpt-4.1-nano"), ["GPT", "4.1 Nano"]);
assert.deepEqual(says("gpt-4-0613"), ["GPT", "4 0613"], "a build number is not part of the version");
assert.deepEqual(says("models/gemini-2.5-flash"), ["Gemini", "2.5 Flash"], "a path before the name is dropped");
assert.deepEqual(says("maker/model3-32b"), ["Model", "3 32B"]);
assert.deepEqual(says("deepseek-v3-pro"), ["DeepSeek", "V3 Pro"]);
assert.deepEqual(says("deepseek-chat"), ["DeepSeek", "Chat"], "no version at all");
assert.deepEqual(says("o3-mini"), ["o3", "Mini"]);
assert.deepEqual(says("o3"), ["o3", "o3"]);
assert.deepEqual(says("accounts/host/models/llama-v3p1-70b-instruct"), ["Llama", "V3.1 70B Instruct"], "a point written as p, under folders");
assert.deepEqual(says("maker/model-3.3:free"), ["Model", "3.3 · free"]);
assert.deepEqual(["maker/model-1", "models/model-1", "accounts/host/models/model-1", "x-ai/model-1", "model-1"].map((id) => named(id).maker), ["Maker", "", "", "xAI", ""], "a folder is not a maker");
for (const odd of ["", "/", "---", "4", "a/b/c", "models/"]) assert.equal(typeof named(odd).label, "string", `"${odd}" does not throw`);

const shape = (ids: string[]) => grouped(ids).map((g) => [g.title, g.models.map((m) => m.name)]);
assert.deepEqual(shape(["acme-small-4", "acme-large-4", "acme-large-4-10", "acme-large-4-9"]), [["Acme Large", ["4.10", "4.9", "4"]], ["Acme Small", ["4"]]], "newest first, 4.10 before 4.9");
assert.deepEqual(shape(["b/two-1", "a/one-1", "a/one-2", "a/zed-9"]), [["A", ["One 2", "One 1", "Zed 9"]], ["B", ["Two 1"]]], "by maker, each with its whole name");
assert.deepEqual(shape(["m-4-mini", "m-4:batch", "m-4-mini-0101", "m-5-pro", "m-4", "m-4-mini-0202"]), [["M", ["5 Pro", "4", "4 · batch", "4 Mini", "4 Mini 0202", "4 Mini 0101"]]], "a model before its variants, a later build before an earlier one");
const many = ["pair-1", "pair-2", "bee-1", "cat-1", "dog-1", "eel-1", "fox-1", "gnu-1"];
assert.deepEqual(shape(many), [["Pair", ["2", "1"]], ["Other", ["Bee 1", "Cat 1", "Dog 1", "Eel 1", "Fox 1", "Gnu 1"]]], "single models share a group once there are many");
assert.deepEqual(grouped(many).flatMap((g) => g.models.map((m) => m.id)).sort(), [...many].sort(), "every id is there once, unchanged");

console.log("provider: ok");
