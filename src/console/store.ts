/**
 * Live state: /ui/events pushes a snapshot then top-level patches; /ui/data is polled if the
 * stream never delivers. Components select narrow slices, so one tick re-renders only what moved.
 */
import { useEffect } from "react";
import { create } from "zustand";

import { linkOf, parseLink, type Page } from "./link.js";
import { keepHolidays } from "./seasonStore.js";
import type { UiData } from "../observe/uidata.js";

const KEY_STORE = "hearth.apikey";
const storedKey = (): string | null => {
  try { return localStorage.getItem(KEY_STORE); } catch { return null; }
};
const rememberKey = (key: string): void => {
  try { localStorage.setItem(KEY_STORE, key.trim()); } catch { /* private mode */ }
};
/** Forget a key only on a 401; a 403 is the cross-origin guard, not a bad key. */
const forgetKey = (): void => {
  try { localStorage.removeItem(KEY_STORE); } catch { /* private mode */ }
};

export { PAGE_IDS, type Page } from "./link.js";
/** The page the address names, an old `#queue` link included; anything else is the first one. */
export const pageOf = (): Page => parseLink(location.hash).page;
const linkNow = (): string[] | null => { const { rest } = parseLink(location.hash); return rest.length ? rest : null; };
export type Sel = { kind: "self" | "peer" | "backend" | "resource" | "machine"; id: string } | null;
type Toast = { tone: "ok" | "bad"; text: string; id: number } | null;

interface State {
  data: UiData | null;
  live: boolean;
  /** The stream is not delivering and /ui/data is being asked instead. */
  polling: boolean;
  dead: boolean;
  /** The data stream refused this address and this browser holds no session: the login card shows. */
  loginRequired: boolean;
  /** No operator exists yet: the login card creates the first one instead. */
  setupRequired: boolean;
  page: Page;
  sel: Sel;
  toast: Toast;
  /** A pending key request from a write, resolved by the key dialog. */
  askKey: ((key: string | null) => void) | null;
  /** The plugin open on the Plugins page. */
  plugin: string | null;
  /** A key the Config page opens on in the hearth.yaml tab, as its path, until it has been shown. */
  yamlAt: string[] | null;
  /** A key just minted or rotated: its plaintext, to be shown once and then let go. */
  fresh: { label: string; key: string; rotated?: boolean } | null;
  /** What the address names past its page, until that page has applied it. */
  link: string[] | null;
}

export const useStore = create<State>(() => ({
  data: null,
  live: false,
  polling: false,
  dead: false,
  loginRequired: false,
  setupRequired: false,
  page: pageOf(),
  sel: null,
  plugin: null,
  yamlAt: null,
  fresh: null,
  link: linkNow(),
  toast: null,
  askKey: null,
}));

useStore.subscribe(({ data }) => { if (data) keepHolidays(data.holidays); });

/** The address the app last wrote or applied; a `hashchange` that finds it unchanged is the app's own. */
let known = location.hash;
export const go = (page: Page) => {
  location.hash = page;
  known = location.hash;
  useStore.setState({ page, sel: null, link: null });
};
/** Change page with something selected on it, as following a link would. */
export const goLink = (page: Page, ...rest: string[]) => {
  location.hash = linkOf(page, ...rest);
  known = location.hash;
  useStore.setState({ page, sel: null, link: rest });
};
/** Back, Forward or a pasted link: a new page clears the selection, and what the address names is applied by its page. */
export const followLink = () => {
  if (location.hash === known) return;
  known = location.hash;
  const { rest } = parseLink(location.hash);
  useStore.setState(pageOf() !== useStore.getState().page ? { page: pageOf(), sel: null, link: linkNow() } : { link: rest });
};
/** Name what is selected on this page in the address, without a history entry. */
const mark = (rest: string[]) => {
  const at = linkOf(useStore.getState().page, ...rest);
  if (location.hash !== at) history.replaceState(history.state, "", at);
  known = location.hash;
};
/**
 * Keep the address naming `here`, what the page has selected, and once `ready` hand a link to this page to
 * `apply`, which selects what it names if that exists; the address is then rewritten to what is selected.
 */
export function useLink(here: string[], ready: boolean, apply: (rest: string[]) => void): void {
  const link = useStore((s) => s.link);
  const at = JSON.stringify(here);
  useEffect(() => {
    if (link) {
      if (!ready) return;
      useStore.setState({ link: null });
      apply(link);
    }
    mark(here);
  }, [link, ready, at]);
}
/** Copy this page's address, which names what is selected on it. */
export const copyLink = () => void navigator.clipboard.writeText(location.href).then(() => toast("ok", "link copied"), () => {});
export const select = (sel: Sel) => useStore.setState({ sel });
/** Open a plugin on the Plugins page, from wherever it was named. */
export const openPlugin = (name: string) => { go("plugins"); useStore.setState({ plugin: name }); };
/** Open hearth.yaml on the Config page with this key's lines picked out, for settings that have no form there. */
export const openYaml = (path: string[]) => { go("config"); useStore.setState({ yamlAt: path }); };

let toastSeq = 0;
export function toast(tone: "ok" | "bad", text: string): void {
  const id = ++toastSeq;
  useStore.setState({ toast: { tone, text, id } });
  setTimeout(() => {
    if (useStore.getState().toast?.id === id) useStore.setState({ toast: null });
  }, tone === "ok" ? 2200 : 6000);
}

/** Open the stream, falling back to polling if no snapshot arrives; reconnects are the browser's. */
let es: EventSource | null = null;
let poll: number | null = null;
let fallback: number | null = null;

function disconnect(): void {
  es?.close();
  es = null;
  if (fallback !== null) clearTimeout(fallback);
  fallback = null;
  if (poll !== null) {
    clearInterval(poll);
    poll = null;
    useStore.setState({ polling: false });
  }
}

// A tab nobody is looking at gives its stream back and takes it up again when it is looked at: a browser
// allows a handful of connections to one site, and a stream per open tab would leave none for anything else.
let wanted = false;
document.addEventListener("visibilitychange", () => {
  if (!wanted) return;
  if (document.hidden) disconnect();
  else if (es === null) connect();
});

/** A node restarted into another build serves another page: take it, rather than draw new data with old code. */
function take(next: UiData): void {
  const was = useStore.getState().data?.build;
  if (was !== undefined && next.build !== undefined && was !== next.build) { location.reload(); return; }
  useStore.setState({ data: next, dead: false });
}

/** Ask the node for the page's data now: what a save changed shows at once, stream or no stream. */
export async function refresh(): Promise<void> {
  try {
    const r = await fetch("/ui/data", { cache: "no-store" });
    if (r.ok) take((await r.json()) as UiData);
  } catch {
    // The stream, or the next look at the node, says what became of it.
  }
}

export function connect(): void {
  disconnect();
  wanted = true;
  let gotSnapshot = false;
  const load = async () => {
    try {
      const r = await fetch("/ui/data", { cache: "no-store" });
      // 401/403 is not "dead": the node is up, it simply does not know this browser yet.
      if (r.status === 401 || r.status === 403) {
        const s = (await (await fetch("/setup")).json().catch(() => ({}))) as { needed?: boolean };
        useStore.setState({ loginRequired: true, setupRequired: s.needed === true, dead: false });
        return;
      }
      if (!r.ok) throw new Error(String(r.status));
      take((await r.json()) as UiData);
      useStore.setState({ loginRequired: false });
    } catch {
      useStore.setState({ dead: true });
    }
  };
  // An immediate probe, so a login is offered at once rather than after the 4s fallback.
  void load();
  // Opened in the background, a tab has what it needs to draw and takes its stream when it is first looked at.
  if (document.hidden) return;
  es = new EventSource("/ui/events");
  es.addEventListener("snapshot", (e) => {
    gotSnapshot = true;
    if (poll !== null) clearInterval(poll);
    poll = null;
    take(JSON.parse((e as MessageEvent).data) as UiData);
    useStore.setState({ live: true, polling: false });
  });
  es.addEventListener("patch", (e) => {
    const cur = useStore.getState().data;
    if (!cur) return;
    const p = JSON.parse((e as MessageEvent).data) as { set?: Partial<UiData>; add?: { hist: UiData["hist"] } };
    const next = { ...cur, ...p.set } as UiData;
    if (p.add) {
      const keep = (cur as { histKeep?: number }).histKeep ?? 120;
      next.hist = [...cur.hist, ...p.add.hist].slice(-keep);
    }
    useStore.setState({ data: next, live: true });
  });
  const startPoll = (): void => {
    if (poll !== null) return;
    void load();
    poll = window.setInterval(() => { if (!document.hidden) void load(); }, 3000);
    useStore.setState({ polling: true });
  };
  const stream = es;
  es.onerror = () => {
    useStore.setState({ live: false });
    // A refused stream is closed for good and the browser will not try it again: ask the node
    // directly, which is also what finds out that this browser has been signed out.
    if (stream.readyState === EventSource.CLOSED) startPoll();
    else void load();
  };
  fallback = window.setTimeout(() => {
    fallback = null;
    if (!gotSnapshot) startPoll();
  }, 4000);
}

/** Sign in: the cookie the server sets is then sent with every request by the browser itself. */
export async function login(user: string, pass: string, setup = false): Promise<string | null> {
  let r: Response;
  try {
    r = await fetch(setup ? "/setup" : "/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user, pass }),
    });
  } catch {
    return "cannot reach this node";
  }
  const d = (await r.json().catch(() => ({}))) as { error?: string };
  // Someone else finished setup first: the card turns back into a login.
  if (r.status === 409 && setup) useStore.setState({ setupRequired: false });
  if (!r.ok) return d.error ?? `login failed (${r.status})`;
  useStore.setState({ loginRequired: false, setupRequired: false, dead: false });
  connect();
  return null;
}

/** Drop this browser's session and come back clean. */
export async function logout(): Promise<void> {
  try {
    await fetch("/logout", { method: "POST" });
  } catch { /* the reload is the point anyway */ }
  location.reload();
}

/** Ask a model to be resident: the same request chat makes, minus the generation. */
export async function warm(model: string): Promise<void> {
  try {
    const d = await request<{ note?: string }>("POST", "/v1/warm", { model });
    toast("ok", d.note ?? `${model} is warm`);
  } catch (e) {
    toast("bad", (e as Error).message);
  }
}

/** Drop a model off the card that serves it; the server declines what it must not. */
export async function evict(model: string): Promise<void> {
  try {
    const d = await request<{ backend: string; via: "model" | "card" }>("POST", "/v1/evict", { model });
    toast("ok", `${model} is off ${d.backend}${d.via === "card" ? " (whole card)" : ""}`);
  } catch (e) {
    toast("bad", (e as Error).message);
  }
}

/** Mint a key into hearth.yaml. The plaintext comes back once, in this result. */
export async function mintKey(label: string, models: string[] | null, more: { expires?: string; limits?: { requestsPerMinute?: number; tokensPerDay?: number; dollarsPerDay?: number }; router?: string } = {}): Promise<string | null> {
  try {
    const d = await request<{ key: string }>("POST", "/keys/mint", { label, ...(models !== null && models.length > 0 ? { models } : {}), ...more });
    useStore.setState({ fresh: { label, key: d.key } });
    toast("ok", `key for ${label} minted — it is shown once`);
    return d.key;
  } catch (e) {
    toast("bad", (e as Error).message);
    return null;
  }
}

/** Give a key a new secret and keep the rest of it; the old secret stops authenticating at once. */
export async function rotateKey(label: string): Promise<string | null> {
  try {
    const d = await request<{ key: string }>("POST", "/keys/rotate", { label });
    useStore.setState({ fresh: { label, key: d.key, rotated: true } });
    toast("ok", `${label} rotated — the new key is shown once`);
    return d.key;
  } catch (e) {
    toast("bad", (e as Error).message);
    return null;
  }
}
/** Let go of the key that was being shown. */
export const doneWithKey = () => useStore.setState({ fresh: null });

/** Change a key's router, lane or limits. The file judges them, and a refusal says why. */
export async function updateKey(label: string, set: Record<string, unknown>, done: string): Promise<void> {
  try {
    await request("POST", "/keys/update", { label, ...set });
    toast("ok", done);
    await refresh();
  } catch (e) {
    toast("bad", (e as Error).message);
  }
}

/** Revoke a key by label; it stops authenticating at once. */
export async function revokeKey(label: string): Promise<void> {
  try {
    await request("POST", "/keys/revoke", { label });
    toast("ok", `${label} revoked`);
  } catch (e) {
    toast("bad", (e as Error).message);
  }
}

function askForKey(): Promise<string | null> {
  return new Promise((resolve) => useStore.setState({ askKey: resolve }));
}

/**
 * A request the node may want a key for. Sends first — a live operator session rides the
 * cookie and needs no key at all — and only asks for a key when the node answers 401 and
 * none is stored yet. Errors come back as `{message, path}` so a form can place them.
 */
export async function request<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await authed(method, path, body);
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) {
    const err = (d.error ?? {}) as { message?: string; path?: string | null };
    throw new RequestError(err.message ?? (typeof d.error === "string" ? d.error : `failed (${r.status})`), err.path ?? null);
  }
  return d as T;
}

/** The node's answer with whatever credential it takes, asking for a key as `request` does; a 401 that stands is thrown. The body is left unread, so it can be streamed. */
export async function authed(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const doFetch = (k: string): Promise<Response> => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (k) headers.Authorization = `Bearer ${k}`;
    return fetch(path, { method, headers, signal, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  };
  let key = storedKey() ?? "";
  let r = await doFetch(key);
  if (r.status === 401 && key === "") {
    const mode = useStore.getState().data?.control;
    if (mode === "key") {
      const entered = await askForKey();
      useStore.setState({ askKey: null });
      if (!entered) throw new RequestError("a key is needed to change anything here", null);
      key = entered.trim();
      rememberKey(key);
      r = await doFetch(key);
    }
  }
  if (r.status === 401) {
    // With no key in play the session is what was refused: the next look at the node offers the login.
    if (key === "") {
      connect();
      throw new RequestError("this browser is no longer signed in", null);
    }
    forgetKey();
    throw new RequestError("key rejected — try again to re-enter it", null);
  }
  return r;
}

/** Where a sent request ran, as the node's own log line for it says. */
export interface Ran { ok: boolean; ms: number; text: string; model?: string; backend?: string; peer?: string; target?: string }

/** Send one small real request for `model` and say how it went: the answer, the time, and where the node ran it. */
export async function sendTest(model: string): Promise<Ran> {
  const t0 = performance.now();
  const r = await authed("POST", "/v1/chat/completions", { model, max_tokens: 24, messages: [{ role: "user", content: "Say hello in a few words." }] });
  const ms = Math.round(performance.now() - t0);
  const d = (await r.json().catch(() => ({}))) as { choices?: { message?: { content?: unknown } }[]; error?: { message?: string } };
  const text = r.ok ? String(d.choices?.[0]?.message?.content ?? "") : d.error?.message ?? `failed (${r.status})`;
  const out: Ran = { ok: r.ok, ms, text, model: r.headers.get("x-hearth-model") ?? undefined };
  // The request's own line in the node's log names the backend or peer; the log is loopback or a session only, so it may be out of reach.
  const id = r.headers.get("x-request-id");
  try {
    const logs = (await (await fetch("/ui/logs", { cache: "no-store" })).json()) as { entries: { msg: string; fields: Record<string, unknown> }[] };
    const f = [...logs.entries].reverse().find((e) => e.msg === "request" && e.fields.id === id)?.fields;
    if (f) Object.assign(out, { model: String(f.model ?? out.model ?? ""), backend: f.backend as string | undefined, peer: f.peer as string | undefined, target: f.target as string | undefined });
  } catch { /* the answer and the time still stand */ }
  return out;
}

/** Save `hearth report` from the node: the versions, the config with its secrets replaced, and the node's health, network and recent logs. */
export async function downloadReport(): Promise<void> {
  try {
    const r = await authed("GET", "/report");
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? `failed (${r.status})`);
    const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "hearth-report.md";
    const url = URL.createObjectURL(await r.blob());
    Object.assign(document.createElement("a"), { href: url, download: name }).click();
    // Revoked after the click has handed the file over, or some browsers save nothing.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("ok", `${name} saved: secrets are replaced, but read it before attaching it to an issue`);
  } catch (e) {
    toast("bad", (e as Error).message);
  }
}

/** Ask the node to restart, then reload once it answers again; a restart ends every session. */
export async function restartNode(): Promise<void> {
  try {
    await request("POST", "/restart");
  } catch (e) {
    toast("bad", (e as Error).message);
    return;
  }
  toast("ok", "restarting…");
  disconnect();
  const deadline = Date.now() + 120_000;
  // Wait for it to go down first, so the old process answering is not taken for the new one.
  let wentDown = false;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000));
    const up = await fetch("/healthz", { cache: "no-store" }).then(() => true, () => false);
    if (!up) wentDown = true;
    else if (wentDown) return location.reload();
  }
  toast("bad", "hearth did not come back — check its supervisor");
}

export class RequestError extends Error {
  constructor(message: string, readonly path: string | null) {
    super(message);
  }
}

/** A /control change that saves itself: toast on success, toast with the reason on failure. */
export async function control(body: Record<string, unknown>, done: string): Promise<boolean> {
  try {
    await request("POST", "/control", body);
    toast("ok", done);
    return true;
  } catch (e) {
    toast("bad", e instanceof Error ? e.message : String(e));
    return false;
  }
}

/** Pause or resume a plugin until the next restart. */
export async function pausePlugin(name: string, paused: boolean): Promise<void> {
  try {
    await request("POST", "/plugins", { name, paused });
    await refresh();
    toast("ok", paused ? `${name} paused until resumed or restarted` : `${name} resumed`);
  } catch (e) {
    toast("bad", e instanceof Error ? e.message : String(e));
  }
}
