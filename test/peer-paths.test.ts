/**
 * Work that is not chat goes to a peer as chat does. A borrower sends `/v1/embeddings`, `/v1/rerank`,
 * `/v1/audio/speech`, `/v1/audio/transcriptions` and any path the lender declares for a lent model to
 * the peer its flow names, under the peer's id for the model and on its own token; the lender runs them
 * for a model it lends that peer and for no other, falling back as its route says. A peer that lists
 * no such path is sent none, and a peer that fails is passed over for what runs here.
 */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { parseConfig } from "../src/config/config.js";
import { silentLogger } from "../src/observe/log.js";
import { createNode } from "../src/server.js";

const listen = async (s: Server) => { await new Promise<void>((r) => s.listen(0, "127.0.0.1", r)); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; };
const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
const bodyOf = (req: IncomingMessage) => new Promise<Buffer>((r) => { const parts: Buffer[] = []; req.on("data", (c: Buffer) => parts.push(c)); req.on("end", () => r(Buffer.concat(parts))); });

// The lender's backend: says what reached it, and answers each path in that path's shape.
const seen: { path: string; auth: string | undefined; body: string }[] = [];
const backend = createServer(async (req, res) => {
  const body = (await bodyOf(req)).toString();
  seen.push({ path: req.url ?? "", auth: req.headers.authorization, body });
  if (req.url === "/v1/embeddings") return json(res, 200, { data: [{ embedding: [0.5] }], usage: { prompt_tokens: 3, total_tokens: 3 } });
  if (req.url === "/v1/audio/speech") { res.writeHead(200, { "Content-Type": "audio/wav" }); return void res.end(Buffer.from("RIFF")); }
  json(res, 200, { ok: req.url });
});

// A backend of the lender's that is up and cannot take the work: its route's fallback can.
let busyAsked = 0;
const busy = createServer((req, res) => { req.resume(); req.on("end", () => { busyAsked++; json(res, 503, { error: { message: "busy" } }); }); });

const lender = createNode(parseConfig({
  name: "lender",
  backends: {
    card: {
      url: await listen(backend), kind: "single", serves: ["their-embed", "their-private", "their-tagger", "their-voice-spare"],
      routes: [{ path: "/upstream/their-tagger/v1/tags", model: "their-tagger" }, { path: "/upstream/their-private/v1/tags", model: "their-private" }],
    },
    gpu: {
      url: await listen(busy), kind: "single", serves: ["their-voice"],
      routes: [{ path: "/v1/audio/speech", model: "their-voice", fallback: { backend: "card", model: "their-voice-spare" } }],
    },
  },
  lending: { models: ["their-embed", "their-tagger", "their-voice"] },
  peers: { near: { accept: "from-near" } },
}), silentLogger);
const lenderUrl = await listen(lender.server);

// A peer of an older hearth: healthy to poll, lists no paths, and would refuse the work with 401.
let oldAsked = 0;
const old = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    if (req.url === "/peer/state" || req.url === "/peer/hello") return json(res, 200, { free: 4, slots: 4, queued: {}, resident: null, loaded: ["theirs"], serves: ["theirs"] });
    oldAsked++;
    json(res, 401, { error: { message: "unauthorized" } });
  });
});

// What runs here when a peer cannot take it.
let homeAsked = 0;
const home = createServer((req, res) => { req.resume(); req.on("end", () => { homeAsked++; json(res, 200, { data: [{ embedding: [0.25] }] }); }); });

const borrower = createNode(parseConfig({
  name: "near",
  // Nothing listens at the first backend: a request that strays to it is refused by the socket.
  backends: { none: { url: "http://127.0.0.1:1", kind: "single", serves: ["nothing"] }, spare: { url: await listen(home), kind: "single", serves: ["here"] } },
  peers: {
    far: { url: lenderUrl, token: "from-near", models: { embed: "their-embed", secret: "their-private", tagger: "their-tagger", voice: "their-voice" } },
    aged: { url: await listen(old), token: "t", models: { "old-embed": "theirs", "old-only": "theirs" } },
  },
  flows: {
    embed: { inputs: ["embed"], steps: [{ to: { peer: "far" } }] },
    secret: { inputs: ["secret"], steps: [{ to: { peer: "far" } }] },
    tagger: { inputs: ["tagger"], steps: [{ to: { peer: "far" } }] },
    voice: { inputs: ["voice"], steps: [{ to: { peer: "far" } }] },
    "old-embed": { inputs: ["old-embed"], steps: [{ to: { peer: "aged" } }, { to: "here" }] },
    "old-only": { inputs: ["old-only"], steps: [{ to: { peer: "aged" } }] },
  },
}), silentLogger);
const url = await listen(borrower.server);
borrower.peers.start();

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${url}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

try {
  // Until the first reading, a peer is not a candidate; wait for both.
  for (let i = 0; i < 200 && !(borrower.peers.isUp("far") && borrower.peers.isUp("aged")); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(borrower.peers.isUp("far") && borrower.peers.isUp("aged"), "both peers were read");
  assert.ok(borrower.peers.takes("far", "/v1/embeddings"), "a lender says which paths it takes");
  assert.ok(!borrower.peers.takes("aged", "/v1/embeddings"), "and one that says nothing takes none");
  assert.ok(borrower.peers.takes("far", "/upstream/their-tagger/v1/tags"), "a path a backend declares for a lent model is listed");
  assert.ok(!borrower.peers.takes("far", "/upstream/their-private/v1/tags"), "and one for a model that is not lent is not");

  // Embeddings: the peer's answer, under the peer's id, with no token of ours reaching its backend.
  const emb = await post("/v1/embeddings", { model: "embed", input: "hi" });
  assert.equal(emb.status, 200, await emb.clone().text());
  assert.deepEqual(((await emb.json()) as { data: unknown }).data, [{ embedding: [0.5] }], "the lender's backend answered");
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.path, "/v1/embeddings");
  assert.equal((JSON.parse(seen[0]!.body) as { model: string }).model, "their-embed", "asked for by the lender's id");
  assert.equal(seen[0]!.auth, undefined, "the borrower's peer token stops at the lender");

  // The other lent paths go the same way.
  for (const path of ["/v1/rerank", "/v1/audio/speech"]) {
    const r = await post(path, { model: "embed", input: "hi", query: "q", documents: ["d"] });
    assert.equal(r.status, 200, `${path}: ${r.status}`);
    assert.equal(seen.at(-1)!.path, path, `${path} reached the lender's backend`);
    await r.arrayBuffer();
  }

  // A form names its model in a field, which is renamed as a JSON body's is.
  const form = new FormData();
  form.set("model", "embed");
  form.set("file", new Blob([Buffer.from("sound")]), "a.wav");
  const heard = await fetch(`${url}/v1/audio/transcriptions`, { method: "POST", body: form });
  assert.equal(heard.status, 200, await heard.clone().text());
  assert.match(seen.at(-1)!.body, /name="model"\r\n\r\ntheir-embed\r\n/, "the form's model field carries the lender's id");
  assert.match(seen.at(-1)!.body, /sound/, "and the file is untouched");

  // A path the lender declares carries the model in it: it goes out under the lender's id, body untouched.
  const tags = await post("/upstream/tagger/v1/tags", { input: "hi" });
  assert.equal(tags.status, 200, await tags.clone().text());
  await tags.arrayBuffer();
  assert.equal(seen.at(-1)!.path, "/upstream/their-tagger/v1/tags", "the path names the lender's id");
  assert.deepEqual(JSON.parse(seen.at(-1)!.body), { input: "hi" }, "and a body that named no model is sent as it came");
  // The same path for a model that is not lent is refused by the lender.
  const shut = await post("/upstream/secret/v1/tags", { input: "hi" });
  assert.equal(shut.status, 503, "a path the peer does not list is not sent to it");
  assert.match(await shut.text(), /does not take \/upstream\/their-private\/v1\/tags/);
  const forced = await fetch(`${lenderUrl}/upstream/their-private/v1/tags`, { method: "POST", headers: { Authorization: "Bearer from-near", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(forced.status, 403, "and a peer that asks anyway is told it is not shared");
  await forced.arrayBuffer();

  // A lender's backend that cannot take the work: the route's fallback runs it, as for the lender's own callers.
  const spoken = await post("/v1/audio/speech", { model: "voice", input: "hi" });
  assert.equal(spoken.status, 200, await spoken.clone().text());
  await spoken.arrayBuffer();
  assert.equal(busyAsked, 1, "the backend that declares the path was tried");
  assert.equal((JSON.parse(seen.at(-1)!.body) as { model: string }).model, "their-voice-spare", "and the fallback ran it under its own id");

  // Borrowed work is recorded as the peer's on both sides.
  const filed = async (at: string, caller: string) => ((await (await fetch(`${at}/ui/requests?caller=${encodeURIComponent(caller)}`)).json()) as { requests: { ok: boolean; target?: string; peer?: string }[] }).requests;
  const lent = await filed(lenderUrl, "peer:near");
  assert.equal(lent.filter((r) => r.ok).length, 6, "the lender files each under the borrower");
  const borrowed = await filed(url, "local");
  assert.equal(borrowed.filter((r) => r.peer === "far" && r.ok).length, 6, "and the borrower under the peer that ran it");

  // A model the lender serves but does not lend is refused by the lender, in its own words.
  const before = seen.length;
  const priv = await post("/v1/embeddings", { model: "secret", input: "hi" });
  assert.equal(priv.status, 403, "the lender's refusal reaches the caller");
  assert.match(await priv.text(), /does not share/);
  assert.equal(seen.length, before, "and its backend never saw it");

  // A peer's token on a path that is not lent is no credential at all.
  const control = await fetch(`${lenderUrl}/v1/completions`, { method: "POST", headers: { Authorization: "Bearer from-near", "Content-Type": "application/json" }, body: JSON.stringify({ model: "their-embed", prompt: "hi" }) });
  assert.equal(control.status, 401, "only the lent paths open to a peer");
  // And a request from a peer that names no model is turned away before it is queued.
  const nameless = await fetch(`${lenderUrl}/v1/rerank`, { method: "POST", headers: { Authorization: "Bearer from-near", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(nameless.status, 400);

  // A peer that lists no paths is not sent the work: what runs here answers instead.
  const kept = await post("/v1/embeddings", { model: "old-embed", input: "hi" });
  assert.equal(kept.status, 200, await kept.clone().text());
  await kept.arrayBuffer();
  assert.equal(oldAsked, 0, "the older peer was never asked");
  assert.equal(homeAsked, 1, "the flow's next line ran here");

  // With nowhere here to run it, the caller is told why, not handed a refused socket.
  const none = await post("/v1/embeddings", { model: "old-only", input: "hi" });
  assert.equal(none.status, 503);
  assert.match(await none.text(), /aged, which does not take \/v1\/embeddings from a peer/);
  assert.equal(oldAsked, 0);

  console.log("peer-paths.test.ts ok");
} finally {
  await borrower.close();
  await lender.close();
  backend.close(); busy.close(); old.close(); home.close();
}
