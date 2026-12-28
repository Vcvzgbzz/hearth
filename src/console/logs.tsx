/**
 * The Logs page: hearth's recent log lines as sentences, newest first, with the raw fields one
 * click away. journald (or wherever stdout goes) stays the full record; this is the readable tail.
 */
import { ChevronRight, Download } from "lucide-react";
import { useEffect, useState } from "react";

import { failed, keysOf, passes, type LogEntry } from "./logfilter.js";
import { openTrace } from "./Requests.js";
import { downloadReport } from "./store.js";
import { Button, Card, cx, Empty, mono, Pill, type Tone } from "./ui.js";

export type { LogEntry };

const ms = (v: unknown) => (typeof v !== "number" ? "?" : v < 1000 ? `${v}ms` : `${(v / 1000).toFixed(v < 10_000 ? 1 : 0)}s`);
const s = (v: unknown) => (v === undefined || v === null ? "?" : String(v));

/** One sentence per kind of line; anything unlisted falls back to its name and fields. */
const SAY: Record<string, (f: Record<string, unknown>) => string> = {
  request: (f) => {
    // Turned away before it ran: there is no lane, wait or run time to tell.
    if (f.target === "refused" || f.target === "unavailable") return `${s(f.model)}${f.forPeer ? ` for ${s(f.forPeer)}` : ""} refused: ${s(f.error)}`;
    const where = f.forPeer ? ` for ${s(f.forPeer)}` : f.target && f.target !== "local" ? ` sent to ${s(f.target)}` : "";
    const how = f.ok ? `ran ${ms(f.runMs)}` : `failed after ${ms(f.runMs)}${f.error ? `: ${s(f.error)}` : f.status ? ` (${s(f.status)})` : ""}`;
    return `${s(f.model)}${where}, ${s(f.lane)} lane: waited ${ms(f.waitedMs)}, ${how}`;
  },
  "request.failed": (f) => `A request failed: ${s(f.error)}`,
  "request.cross_origin": (f) => `Refused a cross-origin ${s(f.method)} to ${s(f.path)}`,
  listening: (f) => `Started as ${s(f.name)} on ${s(f.addr)}`,
  "listening.wide": (f) => `Listening beyond loopback on ${s(f.host)}`,
  "shutting down": (f) => `Shutting down (${s(f.signal)}), waiting up to ${ms(f.graceMs)} for work in flight`,
  "shutdown.forced": () => "Shutdown forced before the drain finished",
  "drain.start": (f) => `Draining ${s(f.inFlight)} request(s) before stopping`,
  "drain.done": (f) => `Drained in ${ms(f.ms)}`,
  "drain.cut": (f) => `Drain cut off: ${s(f.abandoned)} request(s) abandoned`,
  "restart.requested": (f) => `Restart requested by ${s(f.caller)}`,
  "login.ok": (f) => `${s(f.caller).replace(/^operator:/, "")} signed in from ${s(f.ip)}`,
  "login.failed": (f) => `Failed sign-in${f.user ? ` as ${s(f.user)}` : ""} from ${s(f.ip)}`,
  "setup.operator": (f) => `Console login created for ${s(f.caller).replace(/^operator:/, "")} from ${s(f.ip)}`,
  "peer.up": (f) => `Peer ${s(f.peer)} is up`,
  "peer.down": (f) => `Peer ${s(f.peer)} is down${f.error ? `: ${s(f.error)}` : ""}`,
  "peer.mapping_drift": (f) => `Peer ${s(f.peer)} no longer offers a model mapped to it`,
  "backend.events_connected": (f) => `Watching ${s(f.url)}`,
  "backend.events_lost": (f) => `Lost the event stream from ${s(f.url)}`,
  "pool.evict": (f) => `${s(f.backend)} gave up its card for ${s(f.for)}`,
  warm: (f) => `Warmed ${s(f.model)}`,
  "warm.failed": (f) => `Could not warm ${s(f.model)} on ${s(f.backend)}: ${s(f.error)}`,
  "config.saved": () => "Config saved",
  "route.local_failed_trying_next": (f) => `${s(f.model)} failed a request for ${s(f.asked)}; running it as ${s(f.next)} instead`,
  "flow.action": (f) => `${s(f.action)}: ${s(f.text)}`,
  "flow.action_failed": (f) => `The action ${s(f.action)} failed: ${s(f.error)}`,
  "config.patched": (f) => `Config edited${Array.isArray(f.restartPending) && f.restartPending.length ? `; restart to apply ${f.restartPending.join(", ")}` : ""}`,
  "config.reloaded": (f) => `Config reloaded from disk${Array.isArray(f.restartPending) && f.restartPending.length ? `; restart to apply ${f.restartPending.join(", ")}` : ""}`,
  "config.invalid": (f) => `Config does not load: ${s(f.error)}. Still running the last good one`,
  "canary.degraded": (f) => `${s(f.model)} taken out of rotation: ${s(f.detail)}`,
  "canary.recovered": (f) => `${s(f.model)} back in rotation`,
  "history.unwritable": (f) => `Could not save history to ${s(f.path)}: ${s(f.error)}`,
};

export function say(e: LogEntry): string {
  const f = SAY[e.msg];
  if (f) {
    try {
      return f(e.fields);
    } catch { /* fall through to the raw form */ }
  }
  const rest = Object.entries(e.fields).map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`).join(" ");
  return `${e.msg.replace(/[._]/g, " ")}${rest ? ` · ${rest}` : ""}`;
}

const TONE: Record<LogEntry["level"], Tone> = { debug: "dim", info: "dim", warn: "warn", error: "bad" };

const when = (iso: string) => {
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return today ? d.toLocaleTimeString() : `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${d.toLocaleTimeString()}`;
};

export function Logs() {
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [persisted, setPersisted] = useState(true);
  const [level, setLevel] = useState<"all" | "warn" | "error">("all");
  const [requests, setRequests] = useState(true);
  const [model, setModel] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await fetch("/ui/logs", { cache: "no-store" });
        if (!r.ok) return;
        const d = (await r.json()) as { entries: LogEntry[]; persisted: boolean };
        if (live) { setEntries(d.entries); setPersisted(d.persisted); }
      } catch { /* the header already says when the node is unreachable */ }
    };
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, 5000);
    return () => { live = false; clearInterval(id); };
  }, []);

  // The models a filter could name: every one that has a line, newest line wins nothing — the set is the set.
  const models = [...new Set((entries ?? []).map((e) => e.fields.model).filter((m): m is string => typeof m === "string" && m !== ""))].sort();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const keys = keysOf(entries ?? []);
  const shown = (entries ?? []).map((e, i) => ({ e, i: keys[i]!, text: say(e) })).reverse().filter(({ e, text }) =>
    passes(e, level)
    && (requests || e.msg !== "request")
    && (model === "" || e.fields.model === model)
    && words.every((w) => `${text} ${e.msg}`.toLowerCase().includes(w)));

  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
        <div className="mr-auto">
          <div className="font-medium">Logs</div>
          <div className="text-[12px] text-dim">
            The most recent lines, newest first.{persisted ? "" : " Kept in memory only: set historyFile to keep them across restarts."}
          </div>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search…" aria-label="search logs"
               className="h-8 w-56 rounded-md border border-line bg-bg px-2 text-[12px] focus:border-accent focus:outline-none" />
        <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)} aria-label="level"
                className="h-8 rounded-md border border-line bg-bg px-2 text-[12px] focus:border-accent focus:outline-none">
          <option value="all">all levels</option>
          <option value="warn">warnings and errors</option>
          <option value="error">errors</option>
        </select>
        <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="model"
                className="h-8 max-w-44 rounded-md border border-line bg-bg px-2 text-[12px] focus:border-accent focus:outline-none">
          <option value="">all models</option>
          {models.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-[12px] text-dim">
          <input type="checkbox" className="accent-primary" checked={requests} onChange={(e) => setRequests(e.target.checked)} />requests
        </label>
        <Button onClick={() => void downloadReport()}><Download size={13} />bug report</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {entries === null ? <Empty>loading…</Empty> : shown.length === 0 ? <Empty>{entries.length ? "Nothing matches." : "Nothing logged yet."}</Empty> : (
          <ul>
            {shown.slice(0, 1000).map(({ e, i, text }) => (
              <li key={i} className="relative border-b border-line/50 last:border-0">
                {e.msg === "request" && typeof e.fields.id === "string" && e.fields.id !== "" && (
                  <button type="button" onClick={() => openTrace(e.fields.id as string)} className="absolute right-4 top-1.5 text-[12px] text-accent hover:underline">trace</button>
                )}
                <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}
                        className={cx("flex w-full items-start gap-3 px-4 py-1.5 text-left hover:bg-muted/40", e.msg === "request" && typeof e.fields.id === "string" && "pr-14")}>
                  <ChevronRight size={12} className={cx("mt-1 shrink-0 text-dim transition-transform", open === i && "rotate-90")} />
                  <span className="tabular w-32 shrink-0 text-[12px] text-dim">{when(e.t)}</span>
                  <span className={cx("min-w-0 flex-1 text-[14px]", e.level === "error" && "text-bad")}>
                    {failed(e) && e.level === "info" ? <span className="mr-2"><Pill tone="warn">failed</Pill></span>
                      : e.level !== "info" && <span className="mr-2"><Pill tone={TONE[e.level]}>{e.level}</Pill></span>}{text}
                  </span>
                </button>
                {open === i && (
                  <pre className={cx(mono, "mx-4 mb-2 ml-[10.5rem] overflow-auto rounded-md bg-muted/50 p-2 text-[12px] leading-4")}>
                    {JSON.stringify({ msg: e.msg, ...e.fields }, null, 2)}
                  </pre>
                )}
              </li>
            ))}
            {shown.length > 1000 && <li className="px-4 py-1.5 text-[12px] text-dim">showing the newest 1,000 of {shown.length.toLocaleString()}</li>}
          </ul>
        )}
      </div>
    </Card>
  );
}
