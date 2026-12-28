/** The Models page puts each name in one section, by who answers it. */
import assert from "node:assert/strict";

import { modelGroups } from "../src/console/groups.js";

const rules = new Set(["chat", "shared"]), hosted = new Set(["cloud-model"]), here = new Set(["b-model", "a-model", "cloud-model", "chat", "shared"]);
assert.deepEqual(modelGroups(["shared", "b-model", "a-model", "cloud-model", "their-model", "chat"], rules, hosted, here), [
  { title: "On this machine", ids: ["a-model", "b-model"] },
  { title: "Hosted by a provider", ids: ["cloud-model"] },
  { title: "Borrowed from a peer", ids: ["their-model"] },
  { title: "Names a routing rule answers", ids: ["chat", "shared"] },
]);
assert.deepEqual(modelGroups(["a-model"], rules, hosted, here), [{ title: "On this machine", ids: ["a-model"] }], "an empty section is left out");
assert.deepEqual(modelGroups([], rules, hosted, here), []);

console.log("groups.test.ts ok");
