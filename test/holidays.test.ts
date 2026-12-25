/**
 * `holidays:`, the operator's say in which holidays the console dresses for:
 * read from the file, sent to the page, and followed without a restart.
 */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadConfig, parseConfig } from "../src/config/config.js";
import { ConfigError } from "../src/config/read.js";
import { HOLIDAYS } from "../src/console/season.js";
import { silentLogger } from "../src/observe/log.js";
import { createNode } from "../src/server.js";

const kept = (holidays?: unknown) => parseConfig({ backends: { main: { url: "http://127.0.0.1:1", kind: "none" } }, ...(holidays === undefined ? {} : { holidays }) }).holidays;

// --- all of them unless the file says otherwise ----------------------------------------
{
  assert.deepEqual(kept(), HOLIDAYS);
  assert.deepEqual(kept(true), HOLIDAYS);
  assert.deepEqual(kept(false), []);
  assert.deepEqual(kept(["halloween", "christmas"]), ["halloween", "christmas"]);
  assert.deepEqual(kept([]), [], "a list of none keeps none");
}

// --- anything else is refused, by name ----------------------------------------------------
{
  const refused = (v: unknown, why: RegExp) => assert.throws(() => kept(v), (e: unknown) => e instanceof ConfigError && e.path === "holidays" && why.test(e.message), String(v));
  for (const v of ["off", "christmas", 1, null, { christmas: true }, ["christmas", 3]]) refused(v, /true, false or a list of holidays/);
  refused(["cristmas"], /"cristmas".*did you mean christmas\?/);
  refused(["christmas", "boxing-day-sales"], /"boxing-day-sales".*new-year, valentine, st-patrick, easter, independence, halloween, thanksgiving, christmas/);
}

// --- the page is told, and told again when the file changes -----------------------------------
{
  const path = join(mkdtempSync(join(tmpdir(), "hearth-holidays-")), "hearth.yaml");
  writeFileSync(path, "backends:\n  main: { url: \"http://127.0.0.1:1\", kind: none }\nflows:\n  rest: { inputs: [\"*\"], steps: [{ to: { asked: true } }] }\nholidays: [christmas]\n");
  const node = createNode(loadConfig(path), silentLogger);
  node.start();
  await new Promise<void>((r) => node.server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(node.server.address() as AddressInfo).port}`;
  const told = async () => ((await (await fetch(`${url}/ui/data`)).json()) as { holidays: string[] }).holidays;
  assert.deepEqual(await told(), ["christmas"]);
  const { hash } = await (await fetch(`${url}/config`)).json() as { hash: string };
  const r = await fetch(`${url}/config`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseHash: hash, ops: [{ path: ["holidays"], value: false }] }) });
  const after = await r.json() as { restartPending?: string[] };
  assert.equal(r.status, 200, JSON.stringify(after));
  assert.deepEqual(after.restartPending ?? [], [], "without a restart");
  assert.deepEqual(await told(), []);
  await node.close();
}

console.log("holidays: ok");
