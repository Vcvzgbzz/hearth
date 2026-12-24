/** hearth console 2.0: a sidebar of pages over one live store, the topology first. */
import { Activity as ActivityIcon, AlertTriangle, Boxes, CheckCircle2, FileCog, Flame, Globe, Handshake, BarChart3, KeyRound, ListOrdered, LogOut, Moon, Network, Puzzle, ScrollText, Sparkles, Split, Sun, XCircle } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";

import { Boundary } from "./Boundary.js";
import { Config } from "./config.js";
import { Logs } from "./logs.js";
import { Keys } from "./Keys.js";
import { Replay, Requests } from "./Requests.js";
import { Usage } from "./Usage.js";
import { CanaryAlert, Inspector, KeyOnce, Models } from "./pages.js";
import { Scheduler } from "./Scheduler.js";
import { switchFor } from "./season.js";
import { artOf, dressed } from "./seasons/index.js";
import { setChoice, useChoice, useSeason, useToday } from "./seasonStore.js";
import { NodeSmoke } from "./Smoke.js";
import { Palette } from "./Palette.js";
import type { UiData } from "../observe/uidata.js";
import { followLink, go, login, logout, openPlugin, restartNode, select, useStore, type Page } from "./store.js";
import { EditBar, EditRail, Menu, Picker, TryStrip, VersionsHere } from "./editor.js";
import { changed, useEdit } from "./editStore.js";
import { changes as configChanges, useConfig } from "./configStore.js";
import { changes, useSched } from "./schedStore.js";
import { Plugins } from "./Plugins.js";
import { Routing } from "./Routing.js";
import { MessageSquare } from "lucide-react";
import { Playground } from "./Playground.js";
import { Lending } from "./Lending.js";
import { Topology } from "./Topology.js";
import { Button, Card, cx, Dialog, Pill } from "./ui.js";

const PAGES: { id: Page; label: string; icon: typeof Network }[] = [
  { id: "topology", label: "Topology", icon: Network },
  { id: "routing", label: "Routing", icon: Split },
  { id: "playground", label: "Playground", icon: MessageSquare },
  { id: "plugins", label: "Plugins", icon: Puzzle },
  { id: "models", label: "Models", icon: Boxes },
  { id: "lending", label: "Lending", icon: Handshake },
  { id: "keys", label: "Keys", icon: KeyRound },
  { id: "usage", label: "Usage", icon: BarChart3 },
  { id: "scheduler", label: "Scheduler", icon: ListOrdered },
  { id: "logs", label: "Logs", icon: ScrollText },
  { id: "requests", label: "Requests", icon: ActivityIcon },
  { id: "config", label: "Config", icon: FileCog },
];

/** In the week of a holiday the console dresses for, or while one is held on as a preview: the seasonal touches, on or off. */
function SeasonSwitch() {
  const sw = switchFor(useChoice(), dressed(useToday()));
  if (!sw) return null;
  const title = sw.state === "preview" ? "previewing a holiday · click to end the preview"
    : sw.state === "on" ? "seasonal touches are on · click to turn them off" : "seasonal touches are off · click to turn them on";
  // The button goes when there is nothing left to switch; whoever got here by keyboard goes on from the control beside it.
  const click = (e: MouseEvent<HTMLButtonElement>) => {
    const button = e.currentTarget, beside = button.nextElementSibling, focused = document.activeElement === button;
    setChoice(sw.next);
    requestAnimationFrame(() => { if (focused && !button.isConnected && beside instanceof HTMLElement) beside.focus(); });
  };
  const preview = sw.state === "preview";
  return (
    <button onClick={click} aria-label={preview ? "end the holiday preview" : "seasonal touches"} aria-pressed={preview ? undefined : sw.state === "on"} title={title}
            className={cx("hover:text-fg", sw.state === "off" ? "text-dim" : "text-accent")}>
      <Sparkles size={16} />
    </button>
  );
}

function useTheme(): [boolean, () => void] {
  const saved = (() => { try { return localStorage.getItem("hearth.theme"); } catch { return null; } })();
  const [dark, setDark] = useState(saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  return [dark, () => setDark((d) => {
    try { localStorage.setItem("hearth.theme", d ? "light" : "dark"); } catch { /* per-browser nicety only */ }
    return !d;
  })];
}

/** One address to copy, with what speaks to it. */
function Address({ name, url, says }: { name: string; url: string; says: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium">{name}</div>
        <div className="select-all break-all font-mono text-[12px]">{url}</div>
        <div className="text-[12px] text-dim">{says}</div>
      </div>
      {/* A page served over plain http off this machine has no clipboard; the text is selectable either way. */}
      {navigator.clipboard && <Button onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})}>{copied ? "copied" : "copy"}</Button>}
    </div>
  );
}

/** Where to point an app: this node's addresses, whether it wants a key, and a setup to paste. */
function Endpoints({ onClose }: { onClose: () => void }) {
  const d = useStore((s) => s.data)!;
  const [tab, setTab] = useState<"curl" | "claude">("curl");
  // The console is served from the node's own port, so its origin is the address apps use.
  const base = location.origin;
  const keyed = (d.keys ?? []).length > 0;
  const model = d.catalog[0] ?? "my-model";
  const key = keyed ? "$HEARTH_KEY" : "";
  const snippet = tab === "curl"
    ? `curl ${base}/v1/chat/completions \\\n${keyed ? `  -H "Authorization: Bearer ${key}" \\\n` : ""}  -H "Content-Type: application/json" \\\n  -d '{"model":"${model}","messages":[{"role":"user","content":"hi"}]}'`
    : `export ANTHROPIC_BASE_URL=${base}\nexport ANTHROPIC_AUTH_TOKEN=${keyed ? key : "<a key from the Keys page>"}\nexport ANTHROPIC_MODEL=${model}\nclaude`;
  return (
    <Dialog title="Point your apps here" onClose={onClose}>
      <div className="flex flex-col gap-3 p-4">
        <p className="text-[12px] text-dim">The same address whichever backend or peer ends up answering.</p>
        <div>
          <Address name="OpenAI-compatible" url={`${base}/v1`} says="chat completions and models, streaming included" />
          <Address name="Anthropic Messages" url={base} says="the base URL for Claude Code and other Messages clients" />
        </div>
        <div className="rounded-md bg-warn/10 px-3 py-2 text-[12px]">
          {keyed
            ? <>This node has API keys, so every app needs one{tab === "claude" ? ", Claude Code included" : ""}. <button className="underline" onClick={() => { onClose(); go("keys"); }}>Make one on Keys.</button></>
            : <>This node has no API keys, so apps on this machine call it without one. Claude Code always sends a key, so it needs one, but once the first key exists every app here needs a key too: give it to them as well. <button className="underline" onClick={() => { onClose(); go("keys"); }}>Make a key on Keys.</button></>}
        </div>
        <div className="flex gap-1" role="tablist" aria-label="example setup">
          {(["curl", "claude"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                    className={cx("h-7 rounded-md border px-2.5 text-[12px]", tab === t ? "border-accent bg-accent/10 text-accent" : "border-line hover:bg-muted")}>{t === "curl" ? "curl" : "Claude Code"}</button>
          ))}
        </div>
        <pre className="overflow-x-auto rounded-md border border-line bg-bg p-3 font-mono text-[12px] leading-5">{snippet}</pre>
      </div>
    </Dialog>
  );
}

function ConfigPill() {
  const c = useStore((s) => s.data?.config);
  // What is on the Routing page and not yet written counts: "saved" is only true of the file.
  const routing = useEdit(changed);
  // The Scheduler page's draft is kept too, so an edit made there is unsaved however far the reader walks.
  const scheduler = useSched(changes);
  const config = useConfig(configChanges);
  const unsaved = routing + scheduler + config;
  if (!c) return null;
  // The count leads the way back to the page that holds the edits: routing's first, since it is the map, then scheduler's.
  if (unsaved > 0 && !c.error) return <button onClick={() => go(routing > 0 ? "routing" : scheduler > 0 ? "scheduler" : "config")}><Pill tone="accent">{unsaved} unsaved</Pill></button>;
  const tone = c.error ? "bad" : c.restartPending.length ? "warn" : "ok";
  const text = c.error ? "config does not load" : c.restartPending.length ? `restart to apply ${c.restartPending.length}` : c.path ? "saved" : "in memory";
  return (
    <span className="flex items-center gap-2">
      <button onClick={() => go("config")} title={c.path ?? undefined}><Pill tone={tone}>{text}</Pill></button>
      {!c.error && c.restartPending.length > 0 && (
        <button className="text-[12px] text-dim hover:text-fg" onClick={() => {
          if (confirm("Restart hearth? Running requests finish first, everyone is signed out, and it only comes back if systemd (or similar) restarts it.")) void restartNode();
        }}>restart</button>
      )}
    </span>
  );
}

type Finding = { tone: "bad" | "warn"; text: string; go: () => void };

/** First time each peer was seen down, so the sentence can say for how long. */
const downSince = new Map<string, number>();
const dur = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)}m`);

/** What needs attention, worst first: a config that will not load, then outages, then backlog, then restarts, then a newer release. */
function findings(d: UiData): Finding[] {
  const out: Finding[] = [];
  const now = Date.now();
  const self = d.net.nodes.find((n) => n.self)!;
  if (d.config.error) out.push({ tone: "bad", text: "hearth.yaml does not load — running the last good config", go: () => go("config") });
  // Before anything else about reachability: a degraded seat is up, loaded and
  // holding its card, so no other finding on this page can see it.
  for (const [id, m] of Object.entries(d.canary?.models ?? {})) {
    if (m.health !== "degraded") continue;
    out.push({
      tone: "bad",
      text: `${id} degraded — ${m.reason ?? "not answering anything"}${m.since ? `, out for ${dur(now - m.since)}` : ""}`,
      go: () => go("models"),
    });
  }
  for (const p of d.net.nodes.filter((n) => !n.self)) {
    if (p.up) { downSince.delete(p.name); continue; }
    const since = downSince.get(p.name) ?? now;
    downSince.set(p.name, since);
    const linked = Object.keys(p.map ?? {});
    out.push({
      tone: "bad",
      text: `${p.name} down${now - since > 5000 ? ` for ${dur(now - since)}` : ""}${linked.length ? ` · ${linked.slice(0, 2).join(", ")} ${linked.length > 2 ? "and more " : ""}cannot go there` : ""}`,
      go: () => { go("topology"); select({ kind: "peer", id: p.name }); },
    });
  }
  // A link to a model the peer no longer lends routes nowhere: every request for it fails or falls back.
  for (const p of d.net.nodes.filter((n) => !n.self && n.up)) {
    const dead = Object.keys(p.map ?? {}).filter((m) => !(p.serves ?? []).includes(m));
    if (dead.length) {
      out.push({
        tone: "warn", text: `${p.name} no longer offers ${dead.slice(0, 2).join(", ")}${dead.length > 2 ? ` and ${dead.length - 2} more` : ""} — relink or remove`,
        go: () => { go("topology"); select({ kind: "peer", id: p.name }); },
      });
    }
  }
  for (const b of self.backends ?? []) {
    if (b.answering === false) out.push({ tone: "bad", text: `${b.name} not answering`, go: () => { go("topology"); select({ kind: "backend", id: b.name }); } });
  }
  const waiting = new Map<string, number[]>();
  for (const j of d.q.jobs) if (j.state === "queued" && j.backend) waiting.set(j.backend, [...(waiting.get(j.backend) ?? []), j.since]);
  for (const [name, since] of waiting) {
    const oldest = now - Math.min(...since);
    if (since.length >= 3 || oldest > 30_000) {
      out.push({
        tone: "warn", text: `${name} backed up — ${since.length} waiting, oldest ${dur(oldest)}`,
        go: () => { go("topology"); select({ kind: "backend", id: name }); },
      });
    }
  }
  for (const p of d.plugins?.plugins ?? []) {
    if (p.state === "failed") out.push({ tone: "bad", text: `plugin ${p.name} did not start`, go: () => openPlugin(p.name) });
    else if (p.pausedUntil > now) out.push({ tone: "bad", text: `plugin ${p.name} is resting after repeated failures`, go: () => openPlugin(p.name) });
  }
  if (d.config.restartPending.length) out.push({ tone: "warn", text: `restart to apply ${d.config.restartPending.join(", ")}`, go: () => go("config") });
  if (d.update) out.push({ tone: "warn", text: `hearth ${d.update} is out`, go: () => { window.open("https://github.com/Vcvzgbzz/hearth/releases", "_blank", "noopener"); } });
  return out;
}

/** The findings past the worst one, listed on a click, each going where it is fixed. */
function MoreFindings({ rest }: { rest: Finding[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("click", close);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("click", close); window.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <>
      <button aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
              className="shrink-0 rounded-md px-1.5 py-0.5 text-[12px] text-dim hover:bg-muted hover:text-fg">+{rest.length} more</button>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-30 mt-1 w-max max-w-[min(32rem,90vw)] rounded-lg border border-line bg-panel py-1 shadow-lg">
          {rest.map((x) => (
            <button key={x.text} role="menuitem" onClick={x.go}
                    className={cx("flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-muted", x.tone === "bad" ? "text-bad" : "text-warn")}>
              {x.tone === "bad" ? <XCircle size={13} className="shrink-0" /> : <AlertTriangle size={13} className="shrink-0" />}{x.text}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** One sentence answering "is anything wrong?": the worst finding, or what is working when nothing is. */
function Health() {
  const d = useStore((s) => s.data);
  const worst0 = d ? findings(d)[0]?.text : undefined;
  useEffect(() => { document.title = worst0 === undefined ? "hearth" : `(!) ${worst0} — hearth`; }, [worst0]);
  if (!d) return null;
  const f = findings(d);
  if (f.length === 0) {
    const cards = (d.net.resources ?? []).filter((r) => !r.shared && r.holder).length;
    const queued = d.q.jobs.filter((j) => j.state === "queued").length;
    return (
      <span className="flex items-center gap-2 text-[12px] text-dim">
        <CheckCircle2 size={14} className="text-ok" />
        <span className="text-fg">All clear</span>
        <span>· {cards === 0 ? "cards idle" : `${cards} card${cards === 1 ? "" : "s"} working`}</span>
        <span>· {queued === 0 ? "nothing waiting" : `${queued} waiting`}</span>
      </span>
    );
  }
  const [worst, ...rest] = f;
  const Icon = worst!.tone === "bad" ? XCircle : AlertTriangle;
  return (
    <span className="relative flex min-w-0 items-center gap-1">
      <button onClick={worst!.go} title={worst!.text}
              className={cx("flex min-w-0 items-center gap-2 rounded-md px-1.5 py-0.5 text-[12px] hover:bg-muted", worst!.tone === "bad" ? "text-bad" : "text-warn")}>
        <Icon size={14} className="shrink-0" />
        <span className="truncate">{worst!.text}</span>
      </button>
      {rest.length > 0 && <MoreFindings rest={rest} />}
    </span>
  );
}

const WINDOW_MS = 10 * 60_000;

/**
 * The last ten minutes as a pulse: every finished request a tick (height by how long it ran,
 * red if it failed), queue depth a soft area behind. Rhythm and trend, which counts cannot show.
 */
function Activity() {
  const hist = useStore((s) => s.data!.hist);
  const calls = useStore((s) => s.data!.calls ?? []);
  const now = Date.now();
  const W = 1000;
  const H = 48;
  const x = (t: number) => ((t - (now - WINDOW_MS)) / WINDOW_MS) * W;
  const recent = calls.filter((c) => c.t > now - WINDOW_MS);
  const longest = Math.max(1000, ...recent.map((c) => c.ms));
  const depth = hist.filter((h) => h.t > now - WINDOW_MS);
  const peak = Math.max(4, ...depth.map((h) => h.queued));
  const area = depth.length > 1
    ? `M${x(depth[0]!.t)},${H} ` + depth.map((h) => `L${x(h.t)},${H - (h.queued / peak) * (H - 6)}`).join(" ") + ` L${x(depth[depth.length - 1]!.t)},${H} Z`
    : "";
  const failed = recent.filter((c) => !c.ok).length;
  return (
    <div className="flex items-end gap-4">
      <div className="min-w-0 flex-1">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-12 w-full" aria-label="requests over the last ten minutes">
          {area && <path d={area} fill="var(--warn)" opacity={0.12} />}
          <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} stroke="var(--border)" />
          {recent.map((c, i) => {
            const h = 4 + Math.sqrt(c.ms / longest) * (H - 8);
            return <rect key={i} x={x(c.t) - 0.75} y={H - h} width={1.5} height={h} rx={0.75}
                         fill={c.ok ? "var(--ok)" : "var(--bad)"} opacity={c.ok ? 0.75 : 1} />;
          })}
        </svg>
        <div className="mt-1 flex justify-between text-[10px] text-dim"><span>10 min ago</span><span>now</span></div>
      </div>
      <div className="shrink-0 pb-4 text-right text-[11px] leading-4 text-dim">
        <div><b className="tabular font-semibold text-fg">{recent.length}</b> requests</div>
        <div className={failed ? "text-bad" : undefined}><b className="tabular font-semibold">{failed}</b> failed</div>
      </div>
    </div>
  );
}

function LoginCard() {
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const setup = useStore((s) => s.setupRequired);
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const msg = setup && pass !== confirm ? "the passwords do not match" : await login(user, pass, setup);
    setBusy(false);
    if (msg !== null) setErr(msg);
  };
  return (
    <div className="grid flex-1 place-items-center p-5">
      <Card className="w-full max-w-sm p-5">
        <form onSubmit={submit}>
          <div className="flex items-center gap-2 text-base font-semibold">
            <Flame size={16} className="text-accent" />
            {setup ? "set up hearth" : "log in to hearth"}
          </div>
          <p className="mt-1 text-dim">{setup
            ? "This node has no operator yet. Create the login that opens the whole console — status, config, controls — from anywhere on your network."
            : "From another machine this page needs a login. It opens the whole console — status, config, controls — from anywhere on your network."}</p>
          <input autoFocus value={user} onChange={(e) => setUser(e.target.value)} placeholder="username" aria-label="username" autoComplete="username"
                 className="mt-3 h-9 w-full rounded-lg border border-line bg-bg px-3 text-sm focus:border-accent focus:outline-none" />
          <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="password" aria-label="password" autoComplete={setup ? "new-password" : "current-password"}
                 className="mt-2 h-9 w-full rounded-lg border border-line bg-bg px-3 text-sm focus:border-accent focus:outline-none" />
          {setup && (
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="password again" aria-label="password again" autoComplete="new-password"
                   className="mt-2 h-9 w-full rounded-lg border border-line bg-bg px-3 text-sm focus:border-accent focus:outline-none" />
          )}
          {err !== null && <div className="mt-2 text-sm text-bad">{err}</div>}
          <div className="mt-4 flex justify-end">
            <Button tone="primary" type="submit" disabled={busy || user === "" || pass === ""}>
              {busy ? "signing in…" : setup ? "create login" : "log in"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

function KeyDialog() {
  const ask = useStore((s) => s.askKey);
  const [key, setKey] = useState("");
  if (!ask) return null;
  const done = (k: string | null) => { ask(k); setKey(""); };
  return (
    <Dialog title="This node needs a key" size="sm" onClose={() => done(null)}>
        <form className="p-4" onSubmit={(e) => { e.preventDefault(); done(key); }}>
          <p className="text-dim">Reading is open; changing something needs one of the node's apiKeys. It is kept in this browser only.</p>
          <input autoFocus type="password" value={key} onChange={(e) => setKey(e.target.value)} aria-label="api key"
                 className="mt-3 h-9 w-full rounded-lg border border-line bg-bg px-3 font-mono focus:border-accent focus:outline-none" />
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => done(null)}>cancel</Button>
            <Button tone="primary" type="submit">use key</Button>
          </div>
        </form>
    </Dialog>
  );
}

function Toast() {
  const t = useStore((s) => s.toast);
  if (!t) return null;
  return (
    <div role="status" className={cx(
      "fixed bottom-4 right-4 z-40 max-w-md rounded-lg border bg-panel px-4 py-2.5 shadow-lg",
      t.tone === "ok" ? "border-line" : "border-bad text-bad",
    )}>{t.text}</div>
  );
}

export default function App() {
  const data = useStore((s) => s.data);
  const live = useStore((s) => s.live);
  const dead = useStore((s) => s.dead);
  const polling = useStore((s) => s.polling);
  const loginRequired = useStore((s) => s.loginRequired);
  const page = useStore((s) => s.page);
  const [dark, toggleTheme] = useTheme();
  const Logo = artOf(useSeason())?.Logo;
  const [endpoints, setEndpoints] = useState(false);

  useEffect(() => {
    // `go` has already moved the page and may have picked something on it since: only a page change that came from the address clears the selection.
    addEventListener("hashchange", followLink);
    return () => removeEventListener("hashchange", followLink);
  }, []);

  // Signed out, nothing else works: the card is the whole page.
  if (loginRequired) return <div className="flex h-full"><LoginCard /></div>;

  const self = data?.net.nodes.find((n) => n.self);
  return (
    <div className="flex h-full">
      <nav className="flex w-52 shrink-0 flex-col border-r border-line bg-panel px-3 py-4 max-md:w-14 max-md:px-2">
        <div className="mb-6 flex items-center gap-2 px-2">
          {/* Hovering the flame stokes the whole hearth: the flame flickers and every smoke on the page glows and sparks. */}
          <span className="flame relative inline-flex" onPointerEnter={() => window.dispatchEvent(new Event("hearth-stoke"))}>
            <Flame size={18} className="text-accent" />
            {Logo && <Logo />}
          </span>
          <span className="font-semibold tracking-tight max-md:hidden">hearth</span>
        </div>
        {PAGES.map((p) => (
          <button key={p.id} onClick={() => go(p.id)} aria-current={page === p.id ? "page" : undefined} aria-label={p.label} title={p.label}
                  className={cx("mb-0.5 flex h-8 items-center gap-2.5 rounded-lg px-2 text-left transition-colors",
                    page === p.id ? "bg-muted font-medium text-fg" : "text-dim hover:bg-muted/60 hover:text-fg")}>
            <p.icon size={15} />
            <span className="max-md:hidden">{p.label}</span>
          </button>
        ))}
        {/* The maps have no smoke of their own, so beside them it rises in the sidebar's empty stretch, down to
            the bottom edge; the jump hint floats on it in a bubble of its own, so no text sits over the glyphs. */}
        <div className="relative flex min-h-0 flex-1 flex-col justify-end">
          {(page === "topology" || page === "routing") && <NodeSmoke />}
          <div className="relative mx-1 self-start rounded-lg border border-line bg-panel px-2 py-1 text-[11px] text-dim max-md:hidden">
            <kbd className="rounded border border-line px-1">⌘K</kbd> to jump
          </div>
        </div>
      </nav>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-5">
          <span className="shrink-0 font-semibold">{self?.name ?? "…"}</span>
          {dead
            ? <span title="This node is not answering. The page shows what it last said, and keeps trying."><Pill tone="bad">unreachable</Pill></span>
            : <span title={live ? "Updates are pushed as they happen." : polling ? "The live stream is not getting through, so the page asks every few seconds." : "Waiting for the live stream."}><Pill tone={live ? "ok" : "warn"} pulse={live}>{live ? "live" : polling ? "polling" : "reconnecting…"}</Pill></span>}
          {data?.operator && <span className="max-sm:hidden"><Pill tone="ok">signed in as {data.operator}</Pill></span>}
          <div className="ml-2 min-w-0 flex-1"><Health /></div>
          <div className="flex shrink-0 items-center gap-3">
            {data && <button onClick={() => setEndpoints(true)} className="flex items-center gap-1.5 text-[12px] text-dim hover:text-fg" title="the addresses to point apps at"><Globe size={14} /> endpoints</button>}
            {data?.operator && (
              <button onClick={() => { void logout(); }} className="flex items-center gap-1.5 text-[12px] text-dim hover:text-fg" title="end this browser's session">
                <LogOut size={14} /> sign out
              </button>
            )}
            <ConfigPill />
            <SeasonSwitch />
            <button onClick={toggleTheme} aria-label="toggle theme" className="text-dim hover:text-fg">
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>

        {/* Above the page, because a degraded seat is a fact about the node, not
            about the tab you happen to be looking at. */}
        {data && <CanaryAlert />}
        {endpoints && data && <Endpoints onClose={() => setEndpoints(false)} />}

        {/* Keyed by page, so walking to another page leaves a failed one behind. */}
        <Boundary key={page}>
        {!data ? (
          <div className="grid flex-1 place-items-center text-dim">{dead ? "hearth is not answering" : "connecting…"}</div>
        ) : page === "topology" ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-5">
            <Activity />
            <Card className="relative flex min-h-[420px] flex-1 overflow-hidden">
              {/* A panel sits beside the picture from xl up; narrower, it lies over the map's right side so the map keeps its width. */}
              <div className="relative min-w-0 flex-1"><Topology /></div>
              <Inspector />
            </Card>
          </div>
        ) : page === "routing" ? (
          <div className="flex min-h-0 flex-1 flex-col p-5">
            <Card className="flex min-h-[420px] flex-1 flex-col overflow-hidden">
              <div className="flex min-h-0 flex-1">
                {/* The strip stands over the map, not on it: nothing drawn is ever under it. */}
                <div className="flex min-w-0 flex-1 flex-col">
                  <EditBar />
                  <Replay />
                  <div className="relative min-h-0 flex-1">
                    {/* Its own instance: the two pictures share nothing but the node they draw. */}
                    <Routing />
                  </div>
                  <Picker />
                  <Menu />
                </div>
                <EditRail />
              </div>
              <TryStrip />
            </Card>
          </div>
        ) : page === "playground" ? (<div className="flex min-h-0 flex-1 flex-col p-5"><Playground /></div>
        ) : page === "logs" ? (
          <div className="flex min-h-0 flex-1 flex-col p-5"><Logs /></div>
        ) : page === "requests" ? (
          <div className="flex min-h-0 flex-1 flex-col p-5"><Requests /></div>
        ) : (
          // The smoke fills the page behind the cards and stays put while they scroll; Config is a form, read without it.
          <div className="relative flex min-h-0 flex-1 flex-col">
            {page !== "config" && <NodeSmoke />}
            <div className="relative min-h-0 flex-1 overflow-auto p-5" data-smoke="floor">
              {page === "plugins" && <Plugins />}
              {page === "models" && <Models />}
              {page === "lending" && <Lending />}
              {page === "keys" && <Keys />}
              {page === "usage" && <Usage />}
              {page === "scheduler" && <Scheduler />}
              {/* What has been published, and the way back to it, wherever the file is edited. */}
              {page === "config" && <Config versions={<VersionsHere />} />}
            </div>
          </div>
        )}
        </Boundary>
      </main>

      {/* A key made from any other page is shown over it, once; the keys page shows it in place. */}
      {page !== "keys" && <KeyOnce />}
      <Palette />
      <KeyDialog />
      <Toast />
    </div>
  );
}
