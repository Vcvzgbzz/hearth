/**
 * What the request log says when a backend refuses a request. The failures worth catching:
 *
 *   - a relayed 4xx logged with its status and nothing of what the backend said
 *   - the body reaching the caller changed, or cut short, by being read for the log
 *   - a long error body logged whole
 *   - a refusal with no body logged as anything but its status
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { parse } from "yaml";

import { parseConfig } from "../src/config/config.js";
import { silentLogger, type Logger } from "../src/observe/log.js";
import { createNode } from "../src/server.js";

const refusal = JSON.stringify({ error: { message: 'Unknown name "store":\n  Cannot find field.' } }, null, 2);
const long = JSON.stringify({ error: { message: "x".repeat(4000) } });
const backend = createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const say = (status: number, text: string) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(text); };
  if (req.url === "/v1/models") return say(200, JSON.stringify({ data: [{ id: "picky" }, { id: "wordy" }, { id: "mute" }] }));
  const model = (JSON.parse(body) as { model: string }).model;
  if (model === "picky") return say(400, refusal);
  if (model === "wordy") return say(422, long);
  say(400, "");
});
await new Promise<void>((r) => backend.listen(0, "127.0.0.1", r));

const lines: Record<string, unknown>[] = [];
const logger: Logger = { ...silentLogger, info: (msg, fields) => { if (msg === "request") lines.push(fields ?? {}); } };
const node = createNode(parseConfig(parse(`name: node-under-test
backends:
  main: {url: "http://127.0.0.1:${(backend.address() as AddressInfo).port}", kind: none, serves: [picky, wordy, mute]}
flows:
  rest: {inputs: ["*"], steps: [{to: {asked: true}}]}
`)), logger);
node.start();
await new Promise<void>((r) => node.server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(node.server.address() as AddressInfo).port}`;
const ask = (model: string) => fetch(`${url}/v1/chat/completions`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }] }),
});
/** The line is written once the answer has gone out, which the caller may see first. */
const logged = async (model: string): Promise<Record<string, unknown>> => {
  for (let i = 0; i < 100 && !lines.some((l) => l.model === model); i++) await new Promise((r) => setTimeout(r, 10));
  return lines.find((l) => l.model === model)!;
};

try {
  const picky = await ask("picky");
  assert.equal(picky.status, 400);
  assert.equal(await picky.text(), refusal, "the caller is sent the backend's body as it was");
  const line = await logged("picky");
  assert.deepEqual([line.ok, line.status], [false, 400]);
  assert.equal(line.error, 'backend answered 400: { "error": { "message": "Unknown name \\"store\\":\\n Cannot find field." } }', "the log says what the backend said, on one line");

  const wordy = await ask("wordy");
  assert.equal((await wordy.text()).length, long.length, "a long body still arrives whole");
  const cut = String((await logged("wordy")).error);
  assert.ok(cut.startsWith('backend answered 422: {"error":{"message":"xxx'), cut);
  assert.ok(cut.length <= 200, "only the opening of a long body is logged");

  await (await ask("mute")).text();
  assert.equal((await logged("mute")).error, "backend answered 400", "a refusal that says nothing is logged by its status");
} finally {
  await node.close();
  backend.close();
}
console.log("backend-error-log.test.ts ok");
