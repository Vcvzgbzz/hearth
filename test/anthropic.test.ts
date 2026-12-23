/**
 * A backend with `format: anthropic`. The failures worth catching:
 *
 *   - a request the Messages API would refuse: no max_tokens, a system turn among the messages,
 *     two user turns in a row, a tool result or a tool call in the wrong shape
 *   - cache marks missing, or present when switched off; more marks than the API takes
 *   - a system message said mid-conversation moved to the front, where it changes a cached prefix
 *   - an answer a chat-completions client cannot read: text, tool calls, finish reason, usage
 *   - a stream that loses a delta, never ends, or reports usage to a caller who did not ask
 *   - the key sent as a bearer token, which this API does not read
 *   - thinking lost between the steps of a tool loop: its signature not handed to the caller, or not
 *     sent back with the blocks around it in their own order, so the model works it all out again
 *   - a conversation stuck for good once its history changed under thinking it sends back
 */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fromAnthropic, toAnthropic } from "../src/wire/anthropic.js";
import { loadConfig } from "../src/config/config.js";
import { silentLogger } from "../src/observe/log.js";
import { createNode } from "../src/server.js";

type Doc = Record<string, unknown>;

// The request, on its own.
const tool = { type: "function", function: { name: "look", description: "looks", parameters: { type: "object", properties: { q: { type: "string" } } } } };
const asked = {
  model: "their-model", stream: true, temperature: 0.2, stop: "END", tool_choice: "required", tools: [tool],
  messages: [
    { role: "system", content: "be brief" },
    { role: "user", content: "one" },
    { role: "user", content: [{ type: "text", text: "two" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] },
    { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "look", arguments: "{\"q\":\"x\"}" } }] },
    { role: "tool", tool_call_id: "call_1", content: "found" },
  ],
};
const out = toAnthropic(asked, true) as { max_tokens: number; system: Doc[]; messages: { role: string; content: Doc[] }[]; tools: Doc[]; tool_choice: Doc; stop_sequences: string[]; stream: boolean };
assert.equal(out.max_tokens, 4096, "the API will not choose a limit, so one is always sent");
assert.deepEqual(out.system, [{ type: "text", text: "be brief", cache_control: { type: "ephemeral" } }]);
assert.deepEqual(out.messages.map((m) => m.role), ["user", "assistant", "user"], "turns alternate: two user messages are one turn");
assert.deepEqual(out.messages[0]!.content, [{ type: "text", text: "one" }, { type: "text", text: "two" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }]);
assert.deepEqual(out.messages[1]!.content, [{ type: "tool_use", id: "call_1", name: "look", input: { q: "x" }, cache_control: { type: "ephemeral" } }], "an empty reply beside a tool call sends no empty text");
assert.deepEqual(out.messages[2]!.content, [{ type: "tool_result", tool_use_id: "call_1", content: "found", cache_control: { type: "ephemeral" } }], "the conversation so far ends the cached prefix");
assert.deepEqual(out.tools, [{ name: "look", description: "looks", input_schema: tool.function.parameters, cache_control: { type: "ephemeral" } }]);
assert.deepEqual([out.tool_choice, out.stop_sequences, out.stream], [{ type: "any" }, ["END"], true]);
assert.ok(!JSON.stringify(toAnthropic(asked, false)).includes("cache_control"), "switched off, nothing is marked");
assert.equal((toAnthropic({ ...asked, max_completion_tokens: 50 }, true) as Doc).max_tokens, 50);

// reasoning_effort becomes output_config.effort; none and minimal, which the API has no level for, become its lowest.
const effortOf = (e: unknown): unknown => (toAnthropic({ ...asked, reasoning_effort: e }, false) as Doc).output_config;
assert.deepEqual(effortOf("high"), { effort: "high" });
assert.deepEqual(effortOf("xhigh"), { effort: "xhigh" });
assert.deepEqual(effortOf("max"), { effort: "max" });
assert.deepEqual([effortOf("none"), effortOf("minimal")], [{ effort: "low" }, { effort: "low" }]);
assert.equal(effortOf("turbo"), undefined, "a level the API has no name for is not sent");
assert.equal(effortOf(undefined), undefined, "no effort asked, none sent: the model's own default stands");
assert.ok(!("reasoning_effort" in (toAnthropic({ ...asked, reasoning_effort: "high" }, false) as Doc)), "the chat-completions name does not go out");
// An effort asked for brings back its thinking, summarized; none, minimal and no effort leave thinking to the model.
const thinkingOf = (e: unknown): unknown => (toAnthropic({ ...asked, reasoning_effort: e }, false) as Doc).thinking;
assert.deepEqual(thinkingOf("high"), { type: "adaptive", display: "summarized" });
assert.deepEqual(thinkingOf("low"), { type: "adaptive", display: "summarized" });
assert.deepEqual([thinkingOf("none"), thinkingOf("minimal"), thinkingOf(undefined), thinkingOf("turbo")], [undefined, undefined, undefined, undefined]);

// What a later request reads from the cache is what an earlier one marked, unchanged.
type Sent = { system?: Doc[]; messages: { role: string; content: Doc[] }[]; tools?: Doc[] };
const marks = (v: unknown): number => JSON.stringify(v).split('"cache_control"').length - 1;
const unmarked = (v: unknown): unknown => JSON.parse(JSON.stringify(v), (k, x: unknown) => (k === "cache_control" ? undefined : x));
const talk = [
  { role: "system", content: "be brief" },
  { role: "user", content: "one" },
  { role: "assistant", content: "two" },
  { role: "user", content: "three" },
];
const first = toAnthropic({ model: "m", tools: [tool], messages: talk }, true) as Sent;
assert.equal(marks(first), 4, "tools, system and the last two turns: as many marks as the API takes");
assert.deepEqual(first.messages.map((m) => marks(m)), [0, 1, 1], "the turn before the last is marked too, for a caller that rewrites its newest message");
const later = toAnthropic({ model: "m", tools: [tool], messages: [...talk, { role: "assistant", content: "four" }, { role: "system", content: "now be long" }, { role: "user", content: "five" }] }, true) as Sent;
assert.deepEqual(unmarked(later.system), unmarked(first.system), "a system message said later does not change the system prompt");
assert.deepEqual(unmarked(later.messages.slice(0, 3)), unmarked(first.messages), "nor anything said before it");
assert.deepEqual(later.messages.at(-1), { role: "user", content: [{ type: "text", text: "now be long" }, { type: "text", text: "five", cache_control: { type: "ephemeral" } }] }, "it stays where it was said");
assert.equal(marks(later), 4);
// A system message between a tool call and its result: the result still opens the turn.
const between = toAnthropic({ model: "m", messages: [...asked.messages.slice(0, 4), { role: "system", content: "careful" }, asked.messages[4]] }, false) as Sent;
assert.deepEqual(between.messages.at(-1)!.content, [{ type: "tool_result", tool_use_id: "call_1", content: "found" }, { type: "text", text: "careful" }]);
// The longer lifetime is said on every mark; the default is left for the API to fill in.
const hour = toAnthropic({ model: "m", tools: [tool], messages: talk }, true, "1h") as Sent;
assert.deepEqual(hour.system, [{ type: "text", text: "be brief", cache_control: { type: "ephemeral", ttl: "1h" } }]);
assert.equal(JSON.stringify(hour).split('"ttl":"1h"').length - 1, 4);

// The answer, on its own.
const answer = fromAnthropic({
  id: "msg_1", stop_reason: "tool_use",
  content: [{ type: "thinking", thinking: "hm" }, { type: "text", text: "looking" }, { type: "tool_use", id: "tu_1", name: "look", input: { q: "y" } }],
  usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 5, output_tokens: 7 },
}, "big") as { choices: { message: Doc; finish_reason: string }[]; usage: Doc };
assert.deepEqual(answer.choices[0]!.message, { role: "assistant", content: "looking", reasoning_content: "hm", tool_calls: [{ id: "tu_1", type: "function", function: { name: "look", arguments: "{\"q\":\"y\"}" } }] });
assert.equal(answer.choices[0]!.finish_reason, "tool_calls");
assert.deepEqual(answer.usage, { prompt_tokens: 105, completion_tokens: 7, total_tokens: 112, prompt_tokens_details: { cached_tokens: 90, cache_write_tokens: 5 } }, "input counts the cached part too, and says how much of it was read and how much written");

// The thinking behind an answer comes back with it, sealed, and goes out again where it stood: the model reads it instead of redoing it.
const deep = [
  { type: "thinking", thinking: "first", signature: "sig-1" },
  { type: "text", text: "one é" },
  { type: "thinking", thinking: "", signature: "sig-2" },
  { type: "redacted_thinking", data: "opaque" },
  { type: "text", text: "two" },
  { type: "tool_use", id: "tu_1", name: "look", input: { q: "a" } },
  { type: "tool_use", id: "tu_2", name: "look", input: { q: "b" } },
];
const told = (fromAnthropic({ id: "msg_1", stop_reason: "tool_use", content: deep, usage: {} }, "big") as { choices: { message: Doc }[] }).choices[0]!.message;
assert.equal(told.content, "one étwo");
assert.equal(told.reasoning_content, "first");
const sealed = told.reasoning_details as Doc[];
assert.deepEqual([sealed.length, sealed[0]!.type, typeof sealed[0]!.data], [1, "reasoning.encrypted", "string"], "one opaque entry, of a kind chat clients keep and never merge");
const results = [{ role: "tool", tool_call_id: "tu_1", content: "A" }, { role: "tool", tool_call_id: "tu_2", content: "B" }];
const resent = (turn: Doc): Doc[] => (toAnthropic({ model: "m", messages: [{ role: "user", content: "go" }, turn, ...results] }, false) as Sent).messages[1]!.content;
assert.deepEqual(resent(told), deep, "every block, unchanged and in its own order");
assert.deepEqual(resent({ ...told, content: "edited" }), [deep[0], { type: "text", text: "edited" }, deep[2], deep[3], deep[5], deep[6]], "a caller's own edit of the text stands");
assert.deepEqual(resent({ ...told, tool_calls: (told.tool_calls as Doc[]).slice(1) }), [...deep.slice(0, 5), deep[6]], "a call the caller left out stays out");
assert.deepEqual(resent({ ...told, reasoning_details: undefined }), [{ type: "text", text: "one étwo" }, deep[5], deep[6]], "a caller who keeps none is served as before");
for (const data of ["not json", "{}", "[1]", '[{"type":"tool_result","tool_use_id":"x"}]']) {
  assert.deepEqual(resent({ ...told, reasoning_details: [{ ...sealed[0], data }] }), [{ type: "text", text: "one étwo" }, deep[5], deep[6]], `nothing but thinking is taken from what a caller sends: ${data}`);
}
assert.ok(!("reasoning_details" in (fromAnthropic({ content: [{ type: "text", text: "hi" }] }, "big") as { choices: { message: Doc }[] }).choices[0]!.message), "no thinking, nothing added");
const cut = (fromAnthropic({ content: [...deep.slice(0, 2), { type: "thinking", thinking: "cut o", signature: "" }] }, "big") as { choices: { message: Doc }[] }).choices[0]!.message;
assert.deepEqual(resent(cut), deep.slice(0, 2), "thinking that was cut off before its signature is not sent back");
// The API refuses a cache mark on a thinking block: a turn that ends on one is marked before it.
const ending = (fromAnthropic({ content: [deep[1], deep[0]] }, "big") as { choices: { message: Doc }[] }).choices[0]!.message;
assert.deepEqual((toAnthropic({ model: "m", messages: [{ role: "user", content: "go" }, ending, { role: "user", content: "on" }] }, true) as Sent).messages[1]!.content, [{ ...deep[1], cache_control: { type: "ephemeral" } }, deep[0]]);

// Through a node, against a server that speaks Messages and nothing else.
const got: { path: string; key: unknown; bearer: unknown; version: unknown; beta: unknown; body: Doc }[] = [];
const provider = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const body = (raw ? JSON.parse(raw) : {}) as Doc;
  got.push({ path: req.url ?? "", key: req.headers["x-api-key"], bearer: req.headers.authorization, version: req.headers["anthropic-version"], beta: req.headers["anthropic-beta"], body });
  const say = (status: number, o: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.headers["x-api-key"] !== "provider-secret") return say(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
  if (req.url === "/v1/models") return say(200, { data: [{ id: "their-model" }] });
  if (req.url !== "/v1/messages") return say(404, { type: "error", error: { type: "not_found_error", message: "no" } });
  if (body.max_tokens === 1) return say(400, { type: "error", error: { type: "invalid_request_error", message: "max_tokens: too small" } });
  // Thinking sent back after something before it changed: refused, unless the request says to leave it out.
  const thinks = body.thinking as { block_binding?: Doc } | undefined;
  if (JSON.stringify(body.messages).includes("sig-stale") && thinks?.block_binding?.prefix_mismatch_behavior !== "drop_block") {
    return say(400, { type: "error", error: { type: "invalid_request_error", message: "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. The `system` prompt differs." } });
  }
  const usage = { input_tokens: 3, cache_read_input_tokens: 40, cache_creation_input_tokens: 2, output_tokens: 6 };
  if (!body.stream) return say(200, { id: "msg_2", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "from afar" }], usage });
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const ev = (type: string, data: Doc) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  ev("message_start", { message: { id: "msg_3", usage: { input_tokens: 3, cache_read_input_tokens: 40, cache_creation_input_tokens: 2, output_tokens: 1 } } });
  ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  ev("ping", {});
  for (const text of ["from ", "afar é✓"]) ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
  ev("content_block_stop", { index: 0 });
  ev("content_block_start", { index: 1, content_block: { type: "tool_use", id: "tu_9", name: "look", input: {} } });
  for (const partial_json of ["{\"q\":", "\"z\"}"]) ev("content_block_delta", { index: 1, delta: { type: "input_json_delta", partial_json } });
  ev("content_block_stop", { index: 1 });
  if (body.thinking) {
    ev("content_block_start", { index: 2, content_block: { type: "thinking", thinking: "", signature: "" } });
    for (const thinking of ["hm ", "yes"]) ev("content_block_delta", { index: 2, delta: { type: "thinking_delta", thinking } });
    for (const signature of ["sig-", "live"]) ev("content_block_delta", { index: 2, delta: { type: "signature_delta", signature } });
    ev("content_block_stop", { index: 2 });
  }
  ev("message_delta", { delta: { stop_reason: "tool_use" }, usage: { output_tokens: 6 } });
  ev("message_stop", {});
  res.end();
});
await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));

const cfgPath = join(mkdtempSync(join(tmpdir(), "hearth-anthropic-")), "hearth.yaml");
writeFileSync(cfgPath, `name: node-under-test
backends:
  away:
    url: http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1
    cloud: true
    format: anthropic
    key: provider-secret
    serves: [their-model]
models:
  big: {backend: away, as: their-model, price: {in: 1000000, out: 0, cached: 100000, cacheWrite: 2000000}}
flows:
  rest: {inputs: ["*"], steps: [{to: {asked: true}}]}
apiKeys:
  - {key: ours-secret, label: app}
`);
const hourPath = join(mkdtempSync(join(tmpdir(), "hearth-anthropic-")), "hearth.yaml");
const withTtl = (ttl: string): string => { writeFileSync(hourPath, `name: n
backends:
  away: {url: "http://127.0.0.1:1", cloud: true, format: anthropic, promptCacheTtl: ${ttl}, serves: [their-model]}
flows:
  rest: {inputs: ["*"], steps: [{to: {asked: true}}]}
`); return hourPath; };
assert.equal(loadConfig(withTtl("1h")).backends[0]!.promptCacheTtl, "1h");
assert.throws(() => loadConfig(withTtl("2h")), /promptCacheTtl/, "a lifetime the API does not offer is refused when the file is read");
assert.equal(loadConfig(cfgPath).backends[0]!.promptCacheTtl, "5m");
const node = createNode(loadConfig(cfgPath), silentLogger);
node.start();
await new Promise<void>((r) => node.server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(node.server.address() as AddressInfo).port}`;
const ours = { Authorization: "Bearer ours-secret", "Content-Type": "application/json" };
const chat = (more: Doc = {}) => fetch(`${url}/v1/chat/completions`, { method: "POST", headers: ours, body: JSON.stringify({ model: "big", messages: [{ role: "system", content: "be brief" }, { role: "user", content: "hi" }], ...more }) });

try {
  const plain = await chat();
  assert.equal(plain.status, 200, await plain.clone().text());
  const said = (await plain.json()) as { object: string; choices: { message: Doc; finish_reason: string }[]; usage: Doc };
  assert.deepEqual([said.object, said.choices[0]!.message.content, said.choices[0]!.finish_reason, said.usage.prompt_tokens, said.usage.completion_tokens], ["chat.completion", "from afar", "stop", 45, 6]);
  const sent = got.find((g) => g.path === "/v1/messages")!;
  assert.deepEqual([sent.key, sent.bearer, sent.version], ["provider-secret", undefined, "2023-06-01"], "its key goes in the header this API reads, and ours does not go at all");
  assert.equal(sent.body.model, "their-model");
  assert.deepEqual(sent.body.system, [{ type: "text", text: "be brief", cache_control: { type: "ephemeral" } }]);
  assert.ok(got.some((g) => g.path === "/v1/models" && g.key === "provider-secret"), "the model list is read with the same key");

  const streamed = await (await chat({ stream: true })).text();
  const events = streamed.trim().split("\n\n").map((e) => e.slice(6));
  assert.equal(events.at(-1), "[DONE]");
  const chunks = events.slice(0, -1).map((e) => JSON.parse(e) as { choices: { delta: Doc; finish_reason: string | null }[]; usage?: Doc });
  assert.equal(chunks.map((c) => c.choices[0]?.delta.content ?? "").join(""), "from afar é✓");
  const calls = chunks.flatMap((c) => (c.choices[0]?.delta.tool_calls ?? []) as { index: number; id?: string; function: { name?: string; arguments: string } }[]);
  assert.deepEqual([calls[0]!.id, calls[0]!.function.name, calls.map((c) => c.function.arguments).join(""), new Set(calls.map((c) => c.index)).size], ["tu_9", "look", "{\"q\":\"z\"}", 1]);
  assert.equal(chunks.at(-1)!.choices[0]!.finish_reason, "tool_calls");
  assert.ok(chunks.every((c) => c.choices.length === 1), "a caller who did not ask gets no usage event");

  const withUsage = await (await chat({ stream: true, stream_options: { include_usage: true } })).text();
  assert.match(withUsage, /"choices":\[\],"usage":\{"prompt_tokens":45,"completion_tokens":6/);

  await new Promise((r) => setTimeout(r, 50));
  const used = ((await (await fetch(`${url}/usage?days=1`, { headers: ours })).json()) as { usage: Record<string, Record<string, Record<string, { requests: number; in: number; out: number }>>> }).usage;
  assert.deepEqual(Object.values(used)[0]!["key:app"]!["big"], { requests: 3, failed: 0, in: 135, out: 18, cached: 120, written: 6 }, "all three counted from what the provider said, the stream nobody asked usage of included, and how much was a cache read or write");

  // Priced at a dollar a token in, a tenth of that for a cache read and twice it for a cache write: 9 fresh, 120 read, 6 written.
  const page = (await (await fetch(`${url}/ui/data`, { headers: ours })).json()) as { keys: { label: string; today: { cost: number } }[] };
  assert.equal(page.keys.find((k) => k.label === "app")!.today.cost, 33, "input read from and written to the cache is each priced as such");

  // A stream seals its thinking too, and the next step of the loop carries it back.
  type Chunk = { choices: { delta: Doc }[] };
  const read = async (more: Doc): Promise<Doc[]> => (await (await chat({ stream: true, reasoning_effort: "high", ...more })).text()).trim().split("\n\n").map((e) => e.slice(6)).filter((e) => e !== "[DONE]").map((e) => (JSON.parse(e) as Chunk).choices[0]!.delta);
  const kept = (await read({})).flatMap((d) => (d.reasoning_details ?? []) as Doc[]);
  assert.equal(kept.length, 1);
  const turn = { role: "assistant", content: "from afar é✓", tool_calls: [{ id: "tu_9", type: "function", function: { name: "look", arguments: "{\"q\":\"z\"}" } }], reasoning_details: kept };
  const next = [{ role: "user", content: "hi" }, turn, { role: "tool", tool_call_id: "tu_9", content: "found" }];
  await read({ messages: next });
  const back = got.at(-1)!;
  assert.deepEqual((unmarked(back.body.messages) as { content: Doc[] }[])[1]!.content, [{ type: "text", text: "from afar é✓" }, { type: "tool_use", id: "tu_9", name: "look", input: { q: "z" } }, { type: "thinking", thinking: "hm yes", signature: "sig-live" }]);
  assert.equal(back.beta, undefined, "nothing extra is asked while the history stands");

  // History that changed under its thinking would be refused on every later turn: it is sent once more without what no longer fits.
  const stale = [{ ...kept[0], data: String(kept[0]!.data).replace("sig-live", "sig-stale") }];
  const before = got.length;
  const recovered = await chat({ reasoning_effort: "high", messages: [next[0], { ...turn, reasoning_details: stale }, next[2]] });
  assert.equal(recovered.status, 200, await recovered.clone().text());
  assert.equal(got.length - before, 2);
  assert.deepEqual([got.at(-1)!.beta, got.at(-1)!.body.thinking], ["thinking-binding-controls-2026-08-01", { type: "adaptive", display: "summarized", block_binding: { prefix_mismatch_behavior: "drop_block" } }]);

  const small = await chat({ max_tokens: 1 });
  assert.equal(small.status, 400);
  assert.deepEqual(await small.json(), { error: { message: "max_tokens: too small", type: "invalid_request_error" } }, "its refusal reaches the caller in the shape a chat client reads");
  console.log("anthropic.test.ts ok");
} finally {
  await node.close();
  provider.close();
}
