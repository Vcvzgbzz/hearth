/**
 * The `/v1/messages` door. The failures worth catching:
 *
 *   - a Messages request the backend cannot read: system prompt, tool calls and their results
 *     out of order, images, tool choice
 *   - an answer a Messages client cannot read: content blocks, stop reason, usage
 *   - a stream whose events are out of order, lose a delta, or never end
 *   - an error answered in the chat completion envelope, which a Messages client does not parse
 *   - a backend that speaks the Messages API itself asked through a chat completion and back:
 *     thinking, cache marks and fields this node does not know are lost on the way
 */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { parseConfig } from "../src/config/config.js";
import { silentLogger } from "../src/observe/log.js";
import { chatOf, messageOf } from "../src/wire/messages.js";
import { createNode } from "../src/server.js";
import { parseV1 } from "./v1.js";

type Doc = Record<string, unknown>;

// The request, on its own.
{
  const chat = chatOf({
    model: "chat", max_tokens: 100, system: [{ type: "text", text: "be brief", cache_control: { type: "ephemeral" } }],
    stop_sequences: ["END"], tool_choice: { type: "any" },
    tools: [{ name: "look", description: "looks", input_schema: { type: "object", properties: { q: { type: "string" } } } }],
    messages: [
      { role: "user", content: [{ type: "text", text: "find it" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }] },
      { role: "assistant", content: [{ type: "thinking", thinking: "hm", signature: "s" }, { type: "tool_use", id: "tu_1", name: "look", input: { q: "x" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: [{ type: "text", text: "found" }] }, { type: "text", text: "and?" }] },
    ],
  }) as { messages: Doc[]; tools: Doc[]; tool_choice: unknown; stop: string[]; max_tokens: number };
  assert.deepEqual(chat.messages, [
    { role: "system", content: "be brief" },
    { role: "user", content: [{ type: "text", text: "find it" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] },
    { role: "assistant", content: "", tool_calls: [{ id: "tu_1", type: "function", function: { name: "look", arguments: "{\"q\":\"x\"}" } }] },
    { role: "tool", tool_call_id: "tu_1", content: "found" },
    { role: "user", content: "and?" },
  ], "a tool's result follows the call it answers, and comes before what the user says next");
  assert.deepEqual(chat.tools, [{ type: "function", function: { name: "look", description: "looks", parameters: { type: "object", properties: { q: { type: "string" } } } } }]);
  assert.equal(chat.tool_choice, "required");
  assert.deepEqual(chat.stop, ["END"]);
  assert.equal(chat.max_tokens, 100);
  assert.deepEqual((chatOf({ model: "m", stream: true, messages: [] }) as Doc).stream_options, { include_usage: true }, "a stream asks for the usage its last event reports");
}

// The answer, on its own.
{
  const msg = messageOf({
    id: "chatcmpl-abc",
    choices: [{ message: { role: "assistant", content: "here", reasoning_content: "thinking", tool_calls: [{ id: "call_1", type: "function", function: { name: "look", arguments: "{\"q\":\"y\"}" } }] }, finish_reason: "tool_calls" }],
    usage: { prompt_tokens: 12, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 2 } },
  }, "chat");
  assert.deepEqual(msg, {
    id: "msg_abc", type: "message", role: "assistant", model: "chat",
    content: [{ type: "thinking", thinking: "thinking", signature: "" }, { type: "text", text: "here" }, { type: "tool_use", id: "call_1", name: "look", input: { q: "y" } }],
    stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2 },
  });
  // Input written to a cache is reported apart too, as the Messages API reports it.
  const wrote = messageOf({ id: "chatcmpl-w", choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 2, cache_write_tokens: 7 } } }, "chat") as Doc;
  assert.deepEqual(wrote.usage, { input_tokens: 3, output_tokens: 5, cache_read_input_tokens: 2, cache_creation_input_tokens: 7 });
}

// Through a node.
const asked: Doc[] = [];
const backend: Server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += String(c); });
  req.on("end", () => {
    if (req.method !== "POST") return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ data: [{ id: "the-weights" }] }));
    const body = JSON.parse(raw) as Doc;
    asked.push(body);
    if (body.stream !== true) {
      return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
        id: "chatcmpl-1", choices: [{ message: { role: "assistant", content: "hello" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 },
      }));
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (d: unknown) => res.write(`data: ${JSON.stringify(d)}\n\n`);
    send({ id: "chatcmpl-2", choices: [{ index: 0, delta: { role: "assistant", content: "" } }] });
    send({ id: "chatcmpl-2", choices: [{ index: 0, delta: { content: "Hel" } }] });
    send({ id: "chatcmpl-2", choices: [{ index: 0, delta: { content: "lo" } }] });
    send({ id: "chatcmpl-2", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_9", type: "function", function: { name: "look", arguments: "{\"q\":" } }] } }] });
    send({ id: "chatcmpl-2", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: "\"z\"}" } }] } }] });
    send({ id: "chatcmpl-2", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
    send({ id: "chatcmpl-2", choices: [], usage: { prompt_tokens: 7, completion_tokens: 4 } });
    res.end("data: [DONE]\n\n");
  });
});
await new Promise<void>((r) => backend.listen(0, "127.0.0.1", r));
const node = createNode(parseV1({ backend: { url: `http://127.0.0.1:${(backend.address() as AddressInfo).port}`, serves: ["chat"] } }), silentLogger);
await new Promise<void>((r) => node.server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(node.server.address() as AddressInfo).port}`;
const post = (body: unknown) => fetch(`${url}/v1/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

{
  const r = await post({ model: "chat", max_tokens: 50, messages: [{ role: "user", content: "hi" }] });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    id: "msg_1", type: "message", role: "assistant", model: "chat", content: [{ type: "text", text: "hello" }],
    stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0 },
  });
  assert.deepEqual(asked.at(-1)!.messages, [{ role: "user", content: "hi" }], "the backend is asked in chat completion shapes");
}

{
  const r = await post({ model: "chat", max_tokens: 50, stream: true, messages: [{ role: "user", content: "hi" }] });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") ?? "", /text\/event-stream/);
  const events = (await r.text()).trim().split("\n\n").map((e) => {
    const [name, data] = e.split("\n");
    const parsed = JSON.parse(data!.slice("data: ".length)) as Doc;
    assert.equal(name, `event: ${String(parsed.type)}`, "each event is named as its data says");
    return parsed;
  });
  assert.deepEqual(events.map((e) => e.type), [
    "message_start",
    "content_block_start", "content_block_delta", "content_block_delta", "content_block_stop",
    "content_block_start", "content_block_delta", "content_block_delta", "content_block_stop",
    "message_delta", "message_stop",
  ]);
  assert.deepEqual(events[1], { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  assert.deepEqual(events.slice(2, 4).map((e) => (e.delta as Doc).text), ["Hel", "lo"]);
  assert.deepEqual(events[5], { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "call_9", name: "look", input: {} } });
  assert.equal(events.slice(6, 8).map((e) => (e.delta as Doc).partial_json).join(""), "{\"q\":\"z\"}");
  assert.deepEqual(events[9], { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { input_tokens: 7, output_tokens: 4, cache_read_input_tokens: 0 } });
}

{
  const r = await post({ model: "nothing-here", max_tokens: 50, messages: [{ role: "user", content: "hi" }] });
  assert.equal(r.status, 404);
  const body = (await r.json()) as { type: string; error: { type: string; message: string } };
  assert.equal(body.type, "error");
  assert.equal(body.error.type, "not_found_error", "a refusal comes in the Messages error shape");
  assert.match(body.error.message, /nothing-here/);
}

{
  const r = await fetch(`${url}/v1/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "not json" });
  assert.equal(r.status, 400);
  assert.equal(((await r.json()) as { error: { type: string } }).error.type, "invalid_request_error");
}

// A backend that speaks the Messages API is asked as the caller asked, and answers the caller itself.
{
  const got: { beta: unknown; body: Doc }[] = [];
  const answer = {
    id: "msg_own", type: "message", role: "assistant", model: "their-model", stop_reason: "tool_use", stop_sequence: null,
    content: [{ type: "thinking", thinking: "let me look", signature: "sig-1" }, { type: "text", text: "looking" }, { type: "server_tool_use", id: "st_1", name: "web_search", input: { query: "x" } }, { type: "tool_use", id: "tu_1", name: "look", input: { q: "x" } }],
    usage: { input_tokens: 3, cache_read_input_tokens: 40, cache_creation_input_tokens: 2, output_tokens: 6, service_tier: "standard" },
  };
  const events = [
    `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_s","type":"message","role":"assistant","model":"their-model","content":[],"usage":{"input_tokens":3,"cache_read_input_tokens":40,"output_tokens":1}}}\n\n`,
    `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}\n\n`,
    `event: ping\ndata: {"type": "ping"}\n\n`,
    `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hm é✓"}}\n\n`,
    `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-2"}}\n\n`,
    `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n`,
    `event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n`,
    `event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"done"}}\n\n`,
    `event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n`,
    `event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":6},"context_management":{"applied_edits":[]}}\n\n`,
    `event: message_stop\ndata: {"type":"message_stop"}\n\n`,
  ];
  // A stream that breaks after these: at once, inside the next event, or after the backend's own word on what went wrong.
  const begun = [
    events[0]!,
    `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
    `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"par"}}\n\n`,
  ];
  const theirs = `event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n`;
  const breaks: Record<number, string> = { 2: "", 3: `event: content_block_delta\ndata: {"type":"content_block_del`, 4: theirs };
  const provider: Server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    if (req.method !== "POST") return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ data: [{ id: "their-model" }, { id: "their-other" }, { id: "their-lean" }] }));
    const body = JSON.parse(raw) as Doc;
    got.push({ beta: req.headers["anthropic-beta"], body });
    if (body.max_tokens === 1) return void res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "max_tokens: too small" }, request_id: "req_1" }));
    if (body.stream !== true) return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(answer));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const last = breaks[Number(body.max_tokens)];
    if (last !== undefined) return void res.write(begun.join("") + last, () => setTimeout(() => req.socket.destroy(), 30));
    // Cut where no event ends, as a network does.
    const all = Buffer.from(events.join(""));
    for (let at = 0; at < all.length; at += 37) res.write(all.subarray(at, at + 37));
    res.end();
  });
  await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));
  const there = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  const own = createNode(parseConfig({
    name: "node-under-test",
    backends: {
      away: { url: there, cloud: true, format: "anthropic", promptCache: false, serves: ["their-model"] },
      marking: { url: there, cloud: true, format: "anthropic", serves: ["their-other"] },
      lean: { url: there, cloud: true, format: "anthropic", promptCache: false, serves: ["their-lean"], drop: ["thinking", "metadata"] },
    },
    models: {
      big: { backend: "away", as: "their-model" },
      told: { backend: "away", as: "their-model", system: "answer in French" },
      kept: { backend: "marking", as: "their-other" },
      spare: { backend: "lean", as: "their-lean" },
    },
    flows: { rest: { inputs: ["*"], steps: [{ to: { asked: true } }] } },
    apiKeys: [{ key: "ours-secret", label: "app" }],
  }), silentLogger);
  own.start();
  await new Promise<void>((r) => own.server.listen(0, "127.0.0.1", r));
  const at = `http://127.0.0.1:${(own.server.address() as AddressInfo).port}`;
  const ours = { Authorization: "Bearer ours-secret", "Content-Type": "application/json" };
  const ask = (body: unknown, more: Record<string, string> = {}) => fetch(`${at}/v1/messages`, { method: "POST", headers: { ...ours, ...more }, body: JSON.stringify(body) });
  const request = {
    model: "big", max_tokens: 50, system: [{ type: "text", text: "be brief", cache_control: { type: "ephemeral" } }],
    thinking: { type: "adaptive" }, metadata: { user_id: "u1" }, a_field_from_next_year: { on: true },
    tools: [{ name: "look", description: "looks", input_schema: { type: "object", properties: { q: { type: "string" } } } }, { type: "web_search_20260209", name: "web_search" }],
    messages: [
      { role: "user", content: "find it" },
      { role: "assistant", content: [{ type: "thinking", thinking: "hm", signature: "sig-0" }, { type: "tool_use", id: "tu_0", name: "look", input: { q: "x" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_0", content: [{ type: "text", text: "found" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }] }] },
    ],
  };

  try {
    const r = await ask(request, { "anthropic-beta": "a-beta-2026-01-01" });
    assert.equal(r.status, 200);
    assert.deepEqual(got.at(-1)!.body, { ...request, model: "their-model" }, "the backend reads the caller's own request: its thinking, its cache marks and what this node does not know, under the backend's name for the model");
    assert.equal(got.at(-1)!.beta, "a-beta-2026-01-01", "and the betas the caller's request was written for");
    assert.deepEqual(await r.json(), { ...answer, model: "big" }, "the caller reads the backend's own answer, signature and all, under the name it asked for");

    const s = await ask({ ...request, stream: true });
    assert.equal(s.status, 200);
    assert.match(s.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.deepEqual(got.at(-1)!.body, { ...request, stream: true, model: "their-model" });
    const text = await s.text();
    const [first, ...rest] = events;
    assert.equal(text.slice(text.indexOf("\n\n") + 2), rest.join(""), "every event after the first comes as the backend wrote it, byte for byte");
    const start = JSON.parse(text.slice(0, text.indexOf("\n\n")).split("\n")[1]!.slice("data: ".length)) as { message: Doc };
    assert.deepEqual(start.message, { ...(JSON.parse(first!.split("\n")[1]!.slice("data: ".length)) as { message: Doc }).message, model: "big" }, "and the first names the model as the caller asked for it");

    const bad = await ask({ ...request, max_tokens: 1 });
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { type: "error", error: { type: "invalid_request_error", message: "max_tokens: too small" }, request_id: "req_1" }, "the backend's refusal is the caller's to read whole");

    const used = ((await (await fetch(`${at}/usage?days=1`, { headers: ours })).json()) as { usage: Record<string, Record<string, Record<string, Doc>>> }).usage;
    assert.deepEqual(Object.values(used)[0]!["key:app"]!["big"], { requests: 3, failed: 1, in: 88, out: 12, cached: 80, written: 2 }, "what passed through is counted like any other answer");

    // What this node adds to a request is carried only by the request it writes itself.
    await ask({ ...request, model: "told" });
    const system = got.at(-1)!.body.system as Doc[];
    assert.deepEqual(system.map((b) => b.text), ["answer in French\n\nbe brief"], "a model with a system prompt of its own is asked through the rewrite, which carries it");
    assert.equal(got.at(-1)!.body.a_field_from_next_year, undefined);

    // The cache marks this node adds for a caller that sets none; a caller's own are left as they are.
    await ask({ model: "kept", max_tokens: 50, system: "be brief", tools: [request.tools[0]], messages: [{ role: "user", content: "hi" }] });
    assert.deepEqual(got.at(-1)!.body, {
      model: "their-other", max_tokens: 50, system: [{ type: "text", text: "be brief", cache_control: { type: "ephemeral" } }],
      tools: [{ ...request.tools[0], cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: [{ type: "text", text: "hi", cache_control: { type: "ephemeral" } }] }],
    });
    await ask({ ...request, model: "kept" });
    assert.deepEqual(got.at(-1)!.body, { ...request, model: "their-other" });

    // A field the backend is never sent is one this node takes away, though the rewrite never carried it.
    await ask({ ...request, model: "spare" });
    assert.equal(got.at(-1)!.body.model, "their-lean");
    assert.equal(got.at(-1)!.body.thinking, undefined, "a dropped field does not reach the backend in the caller's own request");
    assert.equal(got.at(-1)!.body.metadata, undefined);
    const { thinking: _t, metadata: _m, ...plain } = request;
    await ask({ ...plain, model: "spare" });
    assert.deepEqual(got.at(-1)!.body, { ...plain, model: "their-lean" }, "a request with none of them is still the caller's own");

    // A stream that breaks ends with the reason, whichever way it was being answered.
    const after = async (model: string, max: number): Promise<string> => {
      const text = await (await ask({ ...request, model, stream: true, max_tokens: max })).text();
      return text.slice(text.indexOf("\n\n") + 2);
    };
    const rewritten = await after("told", 2);
    const why = rewritten.slice(rewritten.lastIndexOf("event: error"));
    assert.match(why, /^event: error\ndata: \{"type":"error","error":\{"type":"api_error","message":"[^"]+"\}\}\n\n$/);
    assert.equal(await after("big", 2), begun.slice(1).join("") + why, "a passed stream that breaks says so as the rewrite does, after what the backend sent");
    assert.equal(await after("big", 3), begun.slice(1).join("") + why, "the event the break cut short is left out, so the reason can be read");
    assert.equal(await after("big", 4), begun.slice(1).join("") + theirs, "what the backend said went wrong is said once, as it said it");
  } finally {
    await own.close();
    provider.close();
  }
}

await node.close();
backend.close();
console.log("messages.test.ts ok");
