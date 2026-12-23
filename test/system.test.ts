/**
 * `models.<id>.system`: a system prompt this node puts on a chat. The failures worth catching:
 *
 *   - the prompt missing, doubled or in a second system message on one of the ways a chat is sent
 *   - the prompt lost when a rule or a failure runs the request as another model
 *   - a prompt kept from peers reaching one, or an answer made without it kept for a request that has it
 *   - a second name for a model taking the model itself out of the catalog
 *   - the prompt in a probe, a trace or a bug report
 */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadConfig, parseConfig } from "../src/config/config.js";
import { withoutPrompts } from "../src/config/configfile.js";
import { ConfigError } from "../src/config/read.js";
import { silentLogger } from "../src/observe/log.js";
import { bugReport } from "../src/observe/report.js";
import type { RequestTrace } from "../src/observe/uidata.js";
import { withPrompt } from "../src/queue/models.js";
import { createNode } from "../src/server.js";

type Body = Record<string, unknown>;
const TOKEN = "a-token-for-the-two-nodes";
const user = { role: "user", content: "hi" };
const sys = (content: unknown) => ({ role: "system", content });
const rest = { rest: { inputs: ["*"], steps: [{ to: { asked: true } }] } };
const closing: (() => unknown)[] = [];

/** A backend that keeps what it was sent and answers with its own name, or 500 while `down`. */
async function fake(name: string, ids: string[]) {
  const it = { name, down: false, seen: [] as { path: string; body: Body }[], url: "", last: () => it.seen.at(-1)!.body };
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const send = (status: number, body: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/v1/models") return send(200, { data: ids.map((id) => ({ id })) });
    if (req.method !== "POST") return send(404, {});
    if (it.down) return send(500, { error: "down" });
    it.seen.push({ path: req.url!, body: JSON.parse(raw || "{}") as Body });
    if (req.url === "/v1/messages") return send(200, { id: "x", type: "message", role: "assistant", content: [{ type: "text", text: name }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });
    return send(200, { choices: [{ message: { role: "assistant", content: name } }] });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  it.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  closing.push(() => { server.closeAllConnections(); server.close(); });
  return it;
}

async function up(raw: Body | null, file = "") {
  const node = createNode(raw === null ? loadConfig(file) : parseConfig({ flows: rest, ...raw }), silentLogger);
  await new Promise<void>((r) => node.server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(node.server.address() as AddressInfo).port}`;
  closing.push(() => node.close());
  const ask = async (body: Body, headers: Record<string, string> = {}, path = "/v1/chat/completions") => {
    const r = await fetch(`${url}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ messages: [user], ...body }) });
    const text = await r.text();
    const trace = async () => (await (await fetch(`${url}/ui/requests/${r.headers.get("x-request-id")}`)).json()) as RequestTrace;
    return { status: r.status, text, hit: r.headers.get("x-hearth-cache") === "hit", trace };
  };
  const ids = async () => ((await (await fetch(`${url}/v1/models`)).json()) as { data: { id: string }[] }).data.map((m) => m.id).sort();
  return { node, url, ask, ids };
}

try {
  // Merging: one system message, the caller's object untouched.
  {
    const body = { messages: [sys("theirs"), user] };
    assert.deepEqual(withPrompt(body, "ours").messages, [sys("ours\n\ntheirs"), user]);
    assert.deepEqual(body.messages, [sys("theirs"), user], "the caller's messages are not edited in place");
    assert.deepEqual(withPrompt({ messages: [user] }, "ours").messages, [sys("ours"), user]);
    assert.deepEqual(withPrompt({ messages: [] }, "ours").messages, [sys("ours")]);
    assert.deepEqual(withPrompt({ messages: [{ role: "developer", content: "theirs" }] }, "ours").messages, [{ role: "developer", content: "ours\n\ntheirs" }]);
    assert.deepEqual(withPrompt({ messages: [sys([{ type: "text", text: "theirs" }])] }, "ours").messages, [sys([{ type: "text", text: "ours" }, { type: "text", text: "theirs" }])]);
    assert.deepEqual(withPrompt({ messages: [sys("")] }, "ours").messages, [sys("ours")]);
    const odd = { messages: "not a list" };
    assert.equal(withPrompt(odd, "ours"), odd, "a body with no list of messages is the backend's to refuse");
  }

  // Config.
  {
    const of = (m: Body) => parseConfig({ backends: { main: { url: "http://127.0.0.1:1" } }, flows: rest, models: { m } }).models.m!;
    assert.equal(of({ system: "  two\nlines\n" }).system, "two\nlines");
    assert.equal(of({ system: " \n" }).system, undefined, "blank is unset");
    assert.equal(of({ system: "x" }).systemToPeers, undefined, "sent to peers unless it says not to");
    assert.equal(of({ system: "x", systemToPeers: false }).systemToPeers, false);
    assert.throws(() => of({ system: 5 }), ConfigError);
    assert.throws(() => of({ kind: "embeddings", system: "x" }), (e: unknown) => e instanceof ConfigError && /chat model/.test(e.message));
  }

  const main = await fake("main", ["base", "hosted"]);
  const spare = await fake("spare", ["backup"]);
  const far = await fake("far", ["theirs"]);
  const lender = await up({ name: "lender", backends: { x: { url: far.url, serves: ["theirs"] } }, peers: { me: { accept: TOKEN } }, lending: { models: ["theirs"] }, models: { theirs: { system: "LENDER" } } });
  const mine = (persona: Body = {}) => up({
    name: "me",
    backends: { main: { url: main.url, serves: ["base"] }, spare: { url: spare.url, serves: ["backup"] }, cloud: { url: main.url, format: "anthropic", serves: ["hosted"] } },
    peers: { friend: { url: lender.url, token: TOKEN, models: { persona: "theirs" } } },
    models: { base: { backend: "main" }, persona: { as: "base", system: "PERSONA", ...persona }, plain: { as: "base" }, "hosted-persona": { as: "hosted", system: "PERSONA" } },
    flows: {
      ...rest,
      persona: { inputs: ["persona"], steps: [{ when: { header: { "x-far": [] } }, to: { peer: "friend" } }, { to: "persona" }, { to: "backup" }] },
      routed: { inputs: ["base"], steps: [{ to: "base" }] },
    },
  });
  const toPeer = { "x-far": "1" };

  // Every way a chat is sent.
  {
    const n = await mine();
    const a = await n.ask({ model: "persona" });
    assert.deepEqual([main.last().model, main.last().messages], ["base", [sys("PERSONA"), user]]);
    const t = await a.trace();
    assert.deepEqual(t.system, { from: "persona" }, "the trace names whose prompt it was");
    assert.ok(!JSON.stringify(t).includes("PERSONA"), "and never carries it");

    await n.ask({ model: "persona", messages: [sys("theirs"), user] });
    assert.deepEqual(main.last().messages, [sys("PERSONA\n\ntheirs"), user]);
    await n.ask({ model: "persona", max_tokens: 5, system: "theirs" }, {}, "/v1/messages");
    assert.deepEqual(main.last().messages, [sys("PERSONA\n\ntheirs"), user], "the Messages door");
    await n.ask({ model: "hosted-persona" });
    assert.equal(main.seen.at(-1)!.path, "/v1/messages");
    assert.match(JSON.stringify(main.last().system), /PERSONA/, "a backend that speaks the Messages API");

    for (const model of ["base", "plain"]) {
      const r = await n.ask({ model });
      assert.deepEqual(main.last().messages, [user], `${model} has no prompt, so nothing is added`);
      assert.equal((await r.trace()).system, undefined);
    }

    const p = await n.ask({ model: "persona" }, toPeer);
    assert.match(p.text, /far/);
    assert.deepEqual(far.last().messages, [sys("LENDER\n\nPERSONA"), user], "to a peer, whose own prompt for the model it lends goes first");
    assert.deepEqual((await p.trace()).system, { from: "persona" });

    far.down = true;
    const home = await n.ask({ model: "persona" }, toPeer);
    far.down = false;
    assert.match(home.text, /main/);
    assert.deepEqual(main.last().messages, [sys("PERSONA"), user], "a peer that fails leaves one prompt on the request run at home");

    main.down = true;
    const moved = await n.ask({ model: "persona" });
    main.down = false;
    assert.match(moved.text, /spare/);
    assert.deepEqual([spare.last().model, spare.last().messages], ["backup", [sys("PERSONA"), user]], "the prompt follows the name asked for to another model");

    assert.deepEqual(n.node.pool.models.outboundBody("persona", { messages: [user] }).messages, [user], "a canary probe, built from this, carries no prompt");
  }

  // A rule that runs the name as its base model keeps the prompt; a base model's own is not its aliases'.
  {
    const n = await up({ backends: { main: { url: main.url, serves: ["base"] } }, models: { base: { system: "BASE" }, persona: { as: "base", system: "PERSONA" }, plain: { as: "base" } },
      flows: { ...rest, one: { inputs: ["persona", "either"], steps: [{ to: "base" }] } } });
    await n.ask({ model: "persona" });
    assert.deepEqual(main.last().messages, [sys("PERSONA"), user]);
    await n.ask({ model: "either" });
    assert.deepEqual(main.last().messages, [sys("BASE"), user], "a name with no prompt of its own takes the model's it runs as");
    await n.ask({ model: "plain" });
    assert.deepEqual(main.last().messages, [user], "an alias does not take its base's");
  }

  // Kept from peers, and answers kept.
  {
    const n = await mine({ systemToPeers: false, cacheMs: 60_000 });
    const p = await n.ask({ model: "persona" }, toPeer);
    assert.match(p.text, /far/);
    assert.deepEqual(far.last().messages, [sys("LENDER"), user], "the peer runs it without the prompt");
    assert.deepEqual((await p.trace()).system, { from: "persona", held: true });
    const home = await n.ask({ model: "persona" });
    assert.deepEqual([home.hit, /main/.test(home.text)], [false, true], "an answer made without the prompt is not given to a request that has it");
    assert.equal((await n.ask({ model: "persona" })).hit, true, "one made with it is kept");
    assert.equal((await n.ask({ model: "persona" }, toPeer)).hit, false);
    far.down = true;
    assert.match((await n.ask({ model: "persona", seed: 1 }, toPeer)).text, /main/);
    far.down = false;
    assert.deepEqual((({ hit, text }) => [hit, /far/.test(text)])(await n.ask({ model: "persona", seed: 1 }, toPeer)), [false, true], "nor is one made at home after the peer failed given to a request bound for it");
  }

  // Edited through the console's route: in force at once, line breaks kept, and no answer from before the edit.
  {
    const path = join(mkdtempSync(join(tmpdir(), "hearth-system-")), "hearth.yaml");
    writeFileSync(path, `backends:\n  main: {url: "${main.url}", kind: none, serves: [base]}\nmodels:\n  base: {cacheMs: 60000, system: before}\nflows:\n  rest: {inputs: ["*"], steps: [{to: {asked: true}}]}\n`);
    const n = await up(null, path);
    await n.ask({ model: "base" });
    assert.equal((await n.ask({ model: "base" })).hit, true);
    const { hash } = (await (await fetch(`${n.url}/config`)).json()) as { hash: string };
    const saved = await fetch(`${n.url}/config`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseHash: hash, ops: [{ path: ["models", "base", "system"], value: "after\nthe edit" }] }) });
    assert.equal(saved.status, 200, await saved.clone().text());
    assert.deepEqual(((await saved.json()) as { restartPending: string[] }).restartPending, []);
    assert.equal((await n.ask({ model: "base" })).hit, false, "an edited prompt is another request");
    assert.deepEqual(main.last().messages, [sys("after\nthe edit"), user]);
  }

  // Its size counts.
  {
    const long = "word ".repeat(400);
    const n = await up({ backends: { main: { url: main.url, serves: ["base"] } }, models: { base: { stats: { context: 300 } }, persona: { as: "base", system: long, stats: { context: 300 } } } });
    assert.equal((await n.ask({ model: "base" })).status, 200);
    const r = await n.ask({ model: "persona" });
    assert.equal(r.status, 400);
    assert.match(r.text, /context length exceeded/);
  }

  // A second name leaves the model where it was, whether or not `models:` says anything else of it.
  for (const base of [undefined, { note: "for agents" }]) {
    const n = await up({ backends: { main: { url: main.url, serves: ["base"] } }, models: { ...(base ? { base } : {}), persona: { as: "base", system: "PERSONA" } } });
    assert.deepEqual(await n.ids(), ["base", "persona"]);
    assert.equal(n.node.pool.models.advertised("base"), "base", "and it keeps its own name");
  }
  {
    const n = await up({ backends: { main: { url: main.url, serves: ["base"] } }, models: { nice: { as: "base" }, persona: { as: "base", system: "PERSONA" } } });
    assert.deepEqual(await n.ids(), ["nice", "persona"], "a rename still hides the id it renames");
  }

  // A bug report says there is a prompt and not what it is, however it is written.
  {
    const yaml = `listen: {host: 127.0.0.1, port: 1}
backends:
  main: {url: "http://127.0.0.1:1", kind: none, serves: [base]}
models:
  block:
    as: base
    system: |
      You keep a first secret.

      And a second secret.
    lane: chat
  quoted: {as: base, system: "a third secret"}
  shared: {as: base, system: &p a fourth secret}
  again: {as: base, system: *p}
flows:
  rest: {inputs: ["*"], steps: [{to: {asked: true}}]}
`;
    const path = join(mkdtempSync(join(tmpdir(), "hearth-system-")), "hearth.yaml");
    writeFileSync(path, yaml);
    const report = await bugReport(path, "9.9.9", async () => ({ ok: true, text: "{}" }));
    assert.match(report, /loads: ok/);
    assert.ok(!/secret\.|\w+ secret\b(?!s)/.test(report.slice(report.indexOf("```yaml"))), report);
    assert.match(report, /system: "<system prompt, \d+ characters>"\n {4}lane: chat/, "and the rest of the file is as it was");
    assert.equal(withoutPrompts("models: ["), "models: [", "a file that does not parse comes back");
  }
  console.log("system.test.ts ok");
} finally {
  for (const f of closing.reverse()) await f();
}
