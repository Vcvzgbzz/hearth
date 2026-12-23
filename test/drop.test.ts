/**
 * A backend's `drop`: request fields it is never sent. The failures worth catching:
 *
 *   - a field named under `drop` reaching the backend, set to a value or to null
 *   - a field not named there going missing
 *   - a backend without `drop` losing a field
 *   - `model` or `messages` accepted under `drop`
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { parse } from "yaml";

import { parseConfig } from "../src/config/config.js";
import { ConfigError } from "../src/config/read.js";
import { silentLogger } from "../src/observe/log.js";
import { createNode } from "../src/server.js";

// An API that refuses a field it does not know, as some providers' OpenAI-compatible endpoints do.
const got: Record<string, unknown>[] = [];
const strict = createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const say = (status: number, o: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.url === "/v1/models") return say(200, { data: [{ id: "strict-model" }, { id: "plain-model" }] });
  const sent = JSON.parse(body) as Record<string, unknown>;
  got.push(sent);
  if (sent.model === "strict-model" && "store" in sent) return say(400, { error: { message: "unknown field: store" } });
  say(200, { choices: [{ message: { role: "assistant", content: "ok" } }] });
});
await new Promise<void>((r) => strict.listen(0, "127.0.0.1", r));
const there = `http://127.0.0.1:${(strict.address() as AddressInfo).port}`;

const file = (drop: string) => `name: node-under-test
backends:
  strict: {url: "${there}", kind: none, serves: [strict-model], drop: ${drop}}
  plain: {url: "${there}", kind: none, serves: [plain-model]}
flows:
  rest: {inputs: ["*"], steps: [{to: {asked: true}}]}
`;

for (const k of ["model", "messages"]) {
  assert.throws(() => parseConfig(parse(file(`[store, ${k}]`))), (e) => e instanceof ConfigError && e.path === "backends.strict.drop", `${k} cannot be dropped`);
}
const cfg = parseConfig(parse(file("[store, metadata]")));
assert.deepEqual(cfg.backends.map((b) => b.drop), [["store", "metadata"], []], "a backend drops nothing unless told to");

const node = createNode(cfg, silentLogger);
node.start();
await new Promise<void>((r) => node.server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(node.server.address() as AddressInfo).port}`;
const ask = (model: string, more: Record<string, unknown>) => fetch(`${url}/v1/chat/completions`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }], ...more }),
});

try {
  const kept = await ask("strict-model", { store: false, metadata: { a: "b" }, temperature: 0.5 });
  assert.equal(kept.status, 200, await kept.clone().text());
  assert.deepEqual(Object.keys(got.at(-1)!).sort(), ["messages", "model", "temperature"], "the dropped fields are gone and the rest arrive");
  assert.equal(got.at(-1)!.temperature, 0.5);

  const nulled = await ask("strict-model", { store: null });
  assert.equal(nulled.status, 200, "a dropped field set to null is taken off too");
  assert.ok(!("store" in got.at(-1)!));

  const other = await ask("plain-model", { store: false });
  assert.equal(other.status, 200);
  assert.equal(got.at(-1)!.store, false, "a backend without drop is sent the request as it came");
} finally {
  await node.close();
  strict.close();
}
console.log("drop.test.ts ok");
