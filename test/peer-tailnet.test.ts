/**
 * `peers.<name>.tailnet`: a peer's token is honoured only from the machine it is bound to, as the
 * local tailscaled names the caller. A stand-in tailscaled answers whois on a socket, and a stand-in
 * `tailscale` command answers it where the socket is not asked. Asserted:
 * the bound machine gets in, any other machine and an off-tailnet address get 403 even with the
 * right token, a tailscaled that cannot be asked fails closed, and a peer without `tailnet` keeps
 * the token-only door it always had; and an invite redeemed from a bound machine joins that
 * peer's entry instead of adding a second one.
 *
 *     npx tsx test/peer-tailnet.test.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadConfig, parseConfig } from "../src/config/config.js";
import { ConfigError } from "../src/config/read.js";
import { silentLogger } from "../src/observe/log.js";
import { createNode } from "../src/server.js";
import { tailscaleCliWhois, tailscaleWhois } from "../src/peers/tailscale.js";

const socket = process.platform === "win32"
  ? `\\\\.\\pipe\\hearth-tailnet-test-${process.pid}`
  : join(tmpdir(), `hearth-tailnet-test-${process.pid}.sock`);

// What the stand-in says is at every address: a node id, null for "not on the tailnet", or "fail".
let answer: string | null | "fail" = "n-friend";
const asked: string[] = [];
const tailscaled = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://local-tailscaled.sock");
  asked.push(`${req.headers.host} ${url.pathname} ${url.searchParams.get("addr")}`);
  if (answer === "fail") {
    res.writeHead(500);
    return res.end("broken");
  }
  if (answer === null) {
    res.writeHead(404);
    return res.end("no match for IP:port");
  }
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ Node: { StableID: answer, Name: `${answer}.example.ts.net.` }, UserProfile: { LoginName: "someone@example" } }));
});
await new Promise<void>((r) => tailscaled.listen(socket, r));

// --- the helper on its own ---------------------------------------------------
{
  const who = tailscaleWhois(socket);
  answer = "n-friend";
  assert.deepEqual(await who("100.64.0.1", 41641), { id: "n-friend", name: "n-friend.example.ts.net", login: "someone@example" });
  assert.equal(asked.at(-1), "local-tailscaled.sock /localapi/v0/whois 100.64.0.1:41641", "asks with ip:port and the Host tailscaled expects");
  await who("::ffff:100.64.0.2", 1);
  assert.equal(asked.at(-1)?.split(" ").at(-1), "100.64.0.2:1", "an IPv4-mapped address is asked as IPv4");
  await who("fd7a::1", 2);
  assert.equal(asked.at(-1)?.split(" ").at(-1), "[fd7a::1]:2", "IPv6 is bracketed");
  answer = null;
  assert.equal(await who("192.0.2.1", 3), null, "off the tailnet is null, not an error");
  answer = "fail";
  await assert.rejects(who("100.64.0.1", 4), /500/, "a broken answer is an error, never a guess");
  await assert.rejects(tailscaleWhois(socket + "-missing")("100.64.0.1", 5), "no tailscaled is an error");
}

// --- the same question through the `tailscale` command ---------------------------
// The stand-in is a script run by its shebang, which Windows does not do.
if (process.platform !== "win32") {
  const cli = join(tmpdir(), `hearth-tailnet-test-${process.pid}-tailscale`);
  writeFileSync(
    cli,
    `#!/usr/bin/env node
const [verb, flag, addr] = process.argv.slice(2);
if (addr.startsWith("192.0.2.")) { console.error("peer not found"); process.exit(1); }
if (addr.startsWith("198.51.100.")) { console.error("failed to connect to local tailscaled"); process.exit(1); }
if (addr.startsWith("203.0.113.")) { console.log("not json"); process.exit(0); }
console.log(JSON.stringify({ Node: { StableID: "n-friend", Name: "n-friend.example.ts.net." }, UserProfile: { LoginName: verb + " " + flag + " " + addr } }));
`,
    { mode: 0o755 },
  );
  try {
    const who = tailscaleCliWhois(cli);
    assert.deepEqual(await who("100.64.0.1", 41641), { id: "n-friend", name: "n-friend.example.ts.net", login: "whois --json 100.64.0.1:41641" }, "asks whois --json with ip:port");
    assert.equal((await who("::ffff:100.64.0.2", 1))?.login, "whois --json 100.64.0.2:1", "an IPv4-mapped address is asked as IPv4");
    assert.equal((await who("fd7a::1", 2))?.login, "whois --json [fd7a::1]:2", "IPv6 is bracketed");
    assert.equal(await who("192.0.2.1", 3), null, "off the tailnet is null, not an error");
    await assert.rejects(who("198.51.100.1", 4), /failed to connect/, "a tailscaled that cannot be asked is an error, in its own words");
    await assert.rejects(who("203.0.113.1", 5), /not JSON/, "a broken answer is an error, never a guess");
    await assert.rejects(tailscaleCliWhois(cli + "-missing")("100.64.0.1", 6), "no command is an error");
  } finally {
    rmSync(cli, { force: true });
  }
}

// --- config ---------------------------------------------------------------------
const base = {
  name: "lender",
  backends: { gpu: { url: "http://127.0.0.1:9", kind: "none", serves: ["my-model"] } },
  flows: { "anything-else": { inputs: ["*"], steps: [{ to: { asked: true } }] } },
};
assert.throws(() => parseConfig({ ...base, peers: { friend: { url: "http://127.0.0.1:9", tailnet: "n-friend" } } }), ConfigError, "tailnet without accept binds nothing");
assert.deepEqual(parseConfig({ ...base, peers: { friend: { accept: "t", tailnet: "" } } }).peerTailnet, {}, "an empty tailnet is unset, as a new setting starts");
assert.equal(parseConfig(base).tailscaleSocket, "/var/run/tailscale/tailscaled.sock", "the Linux default when unset");
assert.equal(parseConfig({ ...base, tailscaleCli: "/opt/tailscale" }).tailscaleCli, "/opt/tailscale", "a named command is the one asked");
assert.equal(parseConfig({ ...base, tailscaleSocket: "/run/ts.sock" }).tailscaleCli, "", "a named socket is asked, on any platform");
if (process.platform === "win32") assert.match(parseConfig(base).tailscaleCli, /\\Tailscale\\tailscale\.exe$/, "Windows asks the installed command when nothing is set");
else assert.equal(parseConfig(base).tailscaleCli, "", "elsewhere the socket is asked when nothing is set");

// --- the gate -------------------------------------------------------------------
const node = createNode(
  parseConfig({
    ...base,
    tailscaleSocket: socket,
    peers: {
      friend: { accept: "friend-token", tailnet: "n-friend" },
      other: { accept: "other-token" },
    },
  }),
  silentLogger,
);
await new Promise<void>((r) => node.server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(node.server.address() as AddressInfo).port}`;
const hello = async (token: string) => (await fetch(`${url}/peer/hello`, { headers: { Authorization: `Bearer ${token}` } })).status;

answer = "n-friend";
assert.equal(await hello("friend-token"), 200, "the bound machine with its token gets in");
answer = "n-somewhere-else";
assert.equal(await hello("friend-token"), 403, "the right token from another machine does not");
answer = null;
assert.equal(await hello("friend-token"), 403, "nor from an address off the tailnet");
answer = "fail";
assert.equal(await hello("friend-token"), 403, "a tailscaled that cannot answer fails closed");
const before = asked.length;
assert.equal(await hello("other-token"), 200, "a peer without tailnet keeps the token-only door");
assert.equal(asked.length, before, "and tailscaled is never asked about it");
assert.equal(await hello("wrong"), 401, "an unknown token is still a 401, before any machine check");
const chat = await fetch(`${url}/v1/chat/completions`, {
  method: "POST",
  headers: { Authorization: "Bearer friend-token", "content-type": "application/json" },
  body: JSON.stringify({ model: "my-model", messages: [] }),
});
assert.equal(chat.status, 403, "the check covers work a peer sends, not only the peer protocol");

// --- the machine a peer calls from, for the console to offer a binding ----------
{
  type Machine = { peer: string; bound: string | null; seen: { ip: string; node: { id: string; name: string } | null; error?: string } | null };
  const machine = async (peer: string) => {
    const r = await fetch(`${url}/peers/machine?peer=${peer}`);
    return { status: r.status, body: (await r.json()) as Machine };
  };
  assert.equal((await machine("stranger")).status, 404, "only a peer that borrows from this node");
  answer = "n-other";
  assert.equal(await hello("other-token"), 200);
  const other = (await machine("other")).body;
  assert.equal(other.bound, null, "not bound yet");
  assert.equal(other.seen?.ip, "127.0.0.1", "the address it last called from");
  assert.equal(other.seen?.node?.id, "n-other", "and the machine tailscaled says that is");
  assert.equal((await machine("friend")).body.bound, "n-friend", "a bound peer says what it is bound to");
  answer = "fail";
  assert.match((await machine("other")).body.seen?.error ?? "", /500/, "a tailscaled that cannot answer is said, not guessed");
  answer = "n-friend";
}

await node.close();

// --- a peer added by a live edit is bound from its first request -----------------
// The token applies without a restart, so the binding must too, or the new peer gets in from anywhere.
{
  const path = join(mkdtempSync(join(tmpdir(), "hearth-tailnet-")), "hearth.yaml");
  const yaml = `name: lender
tailscaleSocket: ${JSON.stringify(socket)}
backends:
  gpu: {url: "http://127.0.0.1:9", kind: none, serves: [my-model]}
flows:
  anything-else: {inputs: ["*"], steps: [{to: {asked: true}}]}
peers:
  other: {accept: other-token}
`;
  writeFileSync(path, yaml);
  const live = createNode(loadConfig(path), silentLogger);
  await new Promise<void>((r) => live.server.listen(0, "127.0.0.1", r));
  const at = `http://127.0.0.1:${(live.server.address() as AddressInfo).port}`;
  const edit = await fetch(`${at}/config`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: `${yaml}  friend: {accept: friend-token, tailnet: n-friend}\n` }),
  });
  assert.deepEqual(((await edit.json()) as { restartPending: string[] }).restartPending, [], "the binding needs no restart");
  answer = "n-somewhere-else";
  assert.equal((await fetch(`${at}/peer/hello`, { headers: { Authorization: "Bearer friend-token" } })).status, 403, "a peer added live is checked from its first request");
  answer = "n-friend";
  assert.equal((await fetch(`${at}/peer/hello`, { headers: { Authorization: "Bearer friend-token" } })).status, 200);
  await live.close();
}

// --- an invite redeemed from a bound machine joins that peer's entry ----------------
// The joiner shares no token with the inviter, but tailscaled says it is the machine `friend` is bound to.
{
  const dir = mkdtempSync(join(tmpdir(), "hearth-tailnet-"));
  const boot = async (name: string, extra: string) => {
    const path = join(dir, `${name}.yaml`);
    writeFileSync(path, `name: ${name}
${extra}backends:
  gpu: {url: "http://127.0.0.1:9", kind: none, serves: [my-model]}
flows:
  anything-else: {inputs: ["*"], steps: [{to: {asked: true}}]}
`);
    const n = createNode(loadConfig(path), silentLogger);
    await new Promise<void>((r) => n.server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(n.server.address() as AddressInfo).port}`;
    const post = async (route: string, body: unknown) =>
      (await fetch(`${url}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status;
    return { node: n, url, path, post };
  };
  const inviter = await boot("inviter", `tailscaleSocket: ${JSON.stringify(socket)}\npeers:\n  friend: {accept: friend-token, tailnet: n-friend}\n`);
  const joiner = await boot("joiner", "");
  const invite = async () => ((await (await fetch(`${inviter.url}/peers/invite`, { method: "POST", body: JSON.stringify({ url: inviter.url }) })).json()) as { code: string }).code;

  answer = "n-friend";
  assert.equal(await joiner.post("/peers/join", { code: await invite() }), 200);
  assert.deepEqual(Object.keys(loadConfig(inviter.path).peerTokens), ["friend"], "the bound machine joins its own entry, not a new one");
  assert.deepEqual(loadConfig(joiner.path).peers.map((p) => [p.name, p.token]), [["inviter", "friend-token"]], "and is handed the token that entry accepts");

  answer = "n-somewhere-else";
  const other = await boot("other", "");
  assert.equal(await other.post("/peers/join", { code: await invite() }), 200);
  assert.deepEqual(Object.keys(loadConfig(inviter.path).peerTokens), ["friend", "other"], "any other machine is a new peer");

  // Two joins racing on one code while tailscaled is asked who each is: exactly one gets in.
  const secret = (JSON.parse(Buffer.from((await invite()).slice("hearth-invite:".length), "base64url").toString()) as { s: string }).s;
  const race = await Promise.all(["racer-a", "racer-b"].map((name) => inviter.post("/peer/join", { secret, name })));
  assert.deepEqual(race.sort(), [200, 403], "the first join spends the code before the lookup answers");
  assert.deepEqual(Object.keys(loadConfig(inviter.path).peerTokens).length, 3, "and only one peer is added");
  for (const n of [inviter, joiner, other]) await n.node.close();
}
tailscaled.close();
console.log("peer-tailnet.test.ts ok");
