/**
 * hearth.yaml, edited by section or as text. Every save is reviewed first: a dry run returns the
 * file it would write, shown as a diff with what needs a restart, and only then is it written.
 * The form knows each setting from fields.ts: its type, default and what it does.
 */
import { ArrowRight, ChevronDown, ChevronRight, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { keyLines, lineDiff, opsBetween, type Op } from "./diff.js";
import { FIELDS, fieldAt, humanMs, scopeOf, seedOf, type Field, type Ref, type Scope } from "../config/fields.js";
import { addRename, dirty as configDirty, revertSection, setDraft, setText, takeFile, takeSaved, useConfig } from "./configStore.js";
import { changed, choose, useEdit } from "./editStore.js";
import { Rescan } from "./Rescan.js";
import { go, request, RequestError, toast, useLink, useStore } from "./store.js";
import { Button, Card, cx, Dialog, mono, Pill, Switch } from "./ui.js";

import type { File } from "../observe/uidata.js";
export type { File };
export type Plan = { before: string; after: string; restartPending: string[]; /** Write it, under a name for the list of versions when one was typed. */ commit: (name?: string) => Promise<void>; /** Offer to name this version. */ naming?: boolean; /** What it changes, a line per thing, in the map's words. */ summary?: string[]; /** What the button that writes says. */ verb?: string; /** Things worth knowing before writing: the file loads, but may not do what was meant. */ notes?: string[] };
export type Err = { message: string; path: string | null };
type Path = (string | number)[];

/** The sections, in the order an operator reaches for them; anything else at the top level is "Node". */
const SECTIONS: { key: string; label: string; hint: string; list?: true }[] = [
  { key: "backends", label: "Backends", hint: "Servers hearth fronts. A backend is its own queue." },
  { key: "resources", label: "Hardware", hint: "Cards and CPUs. Backends on the same exclusive card take turns." },
  { key: "servers", label: "Machines", hint: "Other machines on your network that backends run on (`servers:` in the file). Across the internet, use a peer." },
  { key: "models", label: "Models & routes", hint: "Per-model routing, aliases, slots and parameters." },
  { key: "flows", label: "Rules", hint: "Where requests go: the types each rule takes, and its lines in order (`flows:` in the file). The Routing page draws these." },
  { key: "actions", label: "Actions", hint: "What a flow's step can set off beside routing: a log line, or a call to a URL. A step names them under `do:`." },
  { key: "scheduler", label: "Lanes & queues", hint: "Every scheduler setting is on the Scheduler page." },
  { key: "peers", label: "Peers", hint: "One entry per friend: how to reach them, the tokens each side presents, what you borrow." },
  { key: "lending", label: "Lending", hint: "What peers may run here, and how much of it." },
  { key: "node", label: "Node", hint: "Name, listen address, backend defaults, borrowing, keys and limits." },
];
const OWN = new Set(SECTIONS.map((s) => s.key).filter((k) => k !== "node"));

/** Named things made in one step: the name and the settings they cannot do without. */
export const NEW: Record<string, { noun: string; scope: Scope; keys: string[]; list?: true }> = {
  backends: { noun: "backend", scope: "backend", keys: ["url", "kind", "resources"] },
  peers: { noun: "peer", scope: "peer", keys: ["url", "token", "accept"] },
  models: { noun: "model", scope: "model", keys: ["lane", "note"] },
  resources: { noun: "hardware", scope: "resource", keys: ["kind", "shared"] },
  servers: { noun: "machine", scope: "server", keys: ["host"] },
  flows: { noun: "rule", scope: "flow", keys: ["inputs"] },
  actions: { noun: "action", scope: "action", keys: ["log", "call"] },
  "scheduler.lanes": { noun: "lane", scope: "lane", keys: ["priority"] },
};

/**
 * What stands where a section's form would be, when that section is edited on a page of its own:
 * the one sentence saying where it went, and the button that opens it.
 */
export const ELSEWHERE: Record<string, { where: string; go: () => void }> = {
  scheduler: { where: "Lanes, order and limits now live on the Scheduler page", go: () => go("scheduler") },
};
const OTHER_PAGE = new Set(Object.keys(ELSEWHERE));

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const fmt = (path: Path) => path.map((p, i) => (typeof p === "number" ? `[${p}]` : i ? `.${p}` : p)).join("");
/** The id of the control at a path, so a label, an error and a focus request can all find it. */
const fid = (path: Path | string) => `f-${typeof path === "string" ? path : fmt(path)}`;
const INPUT = "h-8 rounded-md border bg-bg px-2 text-[12px] focus:border-accent focus:outline-none";

/** The names a reference may pick from, read off the config being edited. */
export const Refs = createContext<Record<Ref, string[]>>({ models: [], lanes: [], resources: [], backends: [], peers: [], servers: [], actions: [] });

export function refsOf(doc: Record<string, unknown>, catalog: string[]): Record<Ref, string[]> {
  const sched = isObj(doc.scheduler) ? doc.scheduler : {};
  return {
    models: [...new Set([...Object.keys(isObj(doc.models) ? doc.models : {}), ...catalog])].sort(),
    lanes: isObj(sched.lanes) ? Object.keys(sched.lanes) : ["chat", "batch"],
    resources: Object.keys(isObj(doc.resources) ? doc.resources : {}),
    backends: Object.keys(isObj(doc.backends) ? doc.backends : {}),
    peers: Object.keys(isObj(doc.peers) ? doc.peers : {}),
    servers: Object.keys(isObj(doc.servers) ? doc.servers : {}),
    actions: Object.keys(isObj(doc.actions) ? doc.actions : {}),
  };
}

/** Renames ride as their own ops, so the file keeps the entry's comments and layout. */
const Renamer = createContext<(path: Path, to: string) => void>(() => {});

/** How far a setting sits indented inside the outermost card, in px: its label gives that up so every input starts in one column. */
const Indent = createContext(0);
/** What a group's left rule and padding indent by, and what a card nested in a group adds. */
const GROUP_INDENT = 14;
const CARD_INDENT = 13;

/** `obj` with the key at `rel` renamed, order kept. */
function renameIn(obj: unknown, rel: Path, to: string): unknown {
  if (!isObj(obj) || rel.length === 0) return obj;
  const [head, ...rest] = rel;
  if (rest.length) return { ...obj, [head as string]: renameIn(obj[head as string], rest, to) };
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k === head ? to : k, v]));
}

/** Set by whatever adds a control; the control takes focus as it mounts. */
let focusNext: string | null = null;
const takeFocus = (id: string) => (el: HTMLElement | null) => {
  if (el && focusNext === id) { focusNext = null; el.focus(); }
};

/** What a secret reads back as from the server; the hint is what steers a plaintext one to `env:`. */
const STANDIN = /^hearth-secret\d+$/;
function secretHint(name: string, v: unknown): string | null {
  // An apiKeys entry is a bare key or {key, label, models}; the secret sits in the same place either way.
  const vals = Array.isArray(v) ? v.flatMap((x) => (isObj(x) ? [x.key] : [x])) : isObj(v) ? Object.values(v) : [v];
  if (vals.some((x) => typeof x === "string" && STANDIN.test(x))
      && (name === "apiKeys" || name === "peerTokens" || name === "token" || name === "key")) {
    return "shown as a stand-in, never the value itself; type over it to replace it. It is stored in the file in plain text — `env:NAME` keeps it out of hearth.yaml";
  }
  return null;
}

const tagOf = (f: Field): string =>
  f.type === "ms" ? "ms" : f.type === "bool" ? "on/off" : f.type === "enum" ? "choice" : f.type === "object" ? "group"
    : f.type === "ref" || f.type === "refs" ? f.ref : f.type;

/** One line under a control: what it does, and what it is when unset. */
function Hint({ f, quiet = false }: { f: Field; quiet?: boolean }) {
  const d = "def" in f ? f.def : undefined;
  const def = d === undefined ? null : f.type === "ms" && typeof d === "number" ? `${d} (${humanMs(d)})` : String(d);
  return <div className={cx("mt-1 text-[12px] leading-4 text-dim", quiet && "hint hidden")}>{f.desc}{def !== null && <> Default <span className={mono}>{def}</span>.</>}</div>;
}

/** A free list as chips: type and press Enter or comma to add; Backspace on an empty box removes the last. */
function ListInput({ id, v, onChange, bad }: { id: string; v: string[]; onChange: (v: string[]) => void; bad: boolean }) {
  const [raw, setRaw] = useState("");
  const add = () => {
    const next = raw.split(",").map((x) => x.trim()).filter((x) => x && !v.includes(x));
    setRaw("");
    if (next.length) onChange([...v, ...next]);
  };
  return (
    <div className={cx("flex min-h-8 max-w-2xl flex-wrap items-center gap-1.5 rounded-md border bg-bg px-1.5 py-1 focus-within:border-accent", bad ? "border-bad" : "border-line")}>
      {v.map((x) => (
        <span key={x} className={cx("inline-flex h-6 items-center gap-1 rounded border border-line bg-muted pl-1.5 pr-0.5", mono)}>
          {x}
          <button type="button" aria-label={`remove ${x}`} className="rounded p-0.5 text-dim hover:text-bad" onClick={() => onChange(v.filter((y) => y !== x))}><X size={11} /></button>
        </span>
      ))}
      <input id={id} ref={takeFocus(id)} className={cx(mono, "h-6 min-w-24 flex-1 bg-transparent outline-none")} value={raw} placeholder={v.length ? "" : "add, then Enter"}
             onChange={(e) => setRaw(e.target.value)}
             onKeyDown={(e) => {
               if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
               else if (e.key === "Backspace" && raw === "" && v.length) onChange(v.slice(0, -1));
             }}
             onBlur={add} />
    </div>
  );
}

/** Names picked from what the config already has; one it does not know stays, marked. */
function Chips({ id, v, options, noun, onChange }: { id: string; v: string[]; options: string[]; noun: string; onChange: (v: string[]) => void }) {
  const rest = options.filter((o) => !v.includes(o));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {v.map((x) => (
        <span key={x} title={options.includes(x) ? undefined : `not a ${noun} this config declares`}
              className={cx("inline-flex h-7 items-center gap-1 rounded-md border pl-2 pr-1", mono, options.includes(x) ? "border-line bg-muted" : "border-warn text-warn")}>
          {x}
          <button type="button" aria-label={`remove ${x}`} className="rounded p-0.5 text-dim hover:text-bad" onClick={() => onChange(v.filter((y) => y !== x))}><X size={11} /></button>
        </span>
      ))}
      <select id={id} ref={takeFocus(id)} value="" disabled={rest.length === 0} onChange={(e) => e.target.value && onChange([...v, e.target.value])}
              className={cx("h-7 rounded-md border border-dashed border-line bg-transparent px-1.5 text-[12px] text-dim focus:border-accent focus:outline-none")}>
        <option value="">{rest.length ? `+ ${noun}` : options.length ? `every ${noun} added` : `no ${noun} declared yet`}</option>
        {rest.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  );
}

/** One value, drawn as its field says when the value is the shape the field expects; otherwise as what it is. */
function Scalar({ id, name, f, v, onChange, bad, menu }: {
  id: string; name: string; f: Field | null; v: unknown; onChange: (v: unknown) => void; bad: boolean;
  /** Beside the routing map a choice opens the map's own menu, like every other choice there. */
  menu?: boolean;
}) {
  const refs = useContext(Refs);
  const base = cx(INPUT, bad ? "border-bad" : "border-line");
  if (typeof v === "boolean") return <span id={id} ref={takeFocus(id)} tabIndex={-1}><Switch label={name} on={v} onChange={onChange} /></span>;
  if ((f?.type === "number" || f?.type === "ms") && (typeof v === "number" || v === null)) {
    return (
      <div className="flex items-center gap-2">
        <input id={id} ref={takeFocus(id)} type="number" min={f.min} className={cx(base, "tabular w-36")} value={v ?? ""}
               onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
        {f.type === "ms" && <span className="text-[12px] text-dim">ms{typeof v === "number" && ` · ${humanMs(v)}`}</span>}
      </div>
    );
  }
  if (f?.type === "enum" && typeof v === "string") {
    const opts = f.options.includes(v) ? f.options : [v, ...f.options];
    if (menu) {
      return (
        <button id={id} type="button" className={cx(base, "flex w-48 max-w-full items-center justify-between text-left")}
                onClick={(e) => choose(e, opts.map((o) => ({ label: o, on: o === v })), onChange)}>
          {v}<ChevronDown size={12} className="text-dim" />
        </button>
      );
    }
    return <select id={id} ref={takeFocus(id)} className={cx(base, "w-48 max-w-full")} value={v} onChange={(e) => onChange(e.target.value)}>{opts.map((o) => <option key={o}>{o}</option>)}</select>;
  }
  if (f?.type === "ref" && (typeof v === "string" || v === null)) {
    const opts = refs[f.ref];
    const known = v === null || v === "" || opts.includes(v);
    return (
      <div>
        <select id={id} ref={takeFocus(id)} className={cx(base, "w-64 max-w-full", !known && "border-warn")} value={v ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}>
          <option value="">—</option>
          {!known && <option value={v!}>{v} (not declared)</option>}
          {opts.map((o) => <option key={o}>{o}</option>)}
        </select>
      </div>
    );
  }
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) {
    if (f?.type === "refs" && refs[f.ref].length > 0) {
      return <Chips id={id} v={v} options={refs[f.ref]} noun={f.ref.replace(/s$/, "")} onChange={onChange} />;
    }
    return <ListInput id={id} v={v} onChange={onChange} bad={bad} />;
  }
  if (typeof v === "number" || v === null) {
    return <input id={id} ref={takeFocus(id)} type="number" className={cx(base, "tabular w-36")} value={v ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />;
  }
  // A one-line input drops line breaks from the value it is given.
  if (f?.type === "text" && f.multiline) {
    return <textarea id={id} ref={takeFocus(id)} rows={5} className={cx(base, "h-auto w-full max-w-2xl resize-y py-1.5 leading-5")} value={v === undefined ? "" : String(v)} onChange={(e) => onChange(e.target.value)} />;
  }
  return <input id={id} ref={takeFocus(id)} className={cx(base, mono, "w-full max-w-2xl")} placeholder={f?.type === "secret" ? "env:NAME" : undefined}
                value={v === undefined ? "" : String(v)} onChange={(e) => onChange(e.target.value)} />;
}

/** Any value: maps as labelled rows, lists of maps as cards, scalars and scalar lists as controls. */
export function Value({ name, v, path, onChange, err, compact }: {
  name: string; v: unknown; path: Path; onChange: (v: unknown) => void; err: Err | null; compact?: boolean;
}): ReactNode {
  const bad = err?.path === fmt(path);
  const f = fieldAt(path);
  // A section edited on a page of its own draws no controls here, and takes nothing that changes it.
  if (path.length === 1 && typeof path[0] === "string" && OTHER_PAGE.has(path[0])) return null;
  if (isObj(v)) return <Obj v={v} path={path} onChange={onChange} err={err} compact={compact} />;
  if (Array.isArray(v) && (v.some(isObj) || (NEW[fmt(path)]?.list && v.length === 0))) {
    const spec = NEW[fmt(path)];
    return (
      <div className="flex flex-col gap-2">
        {v.map((item, i) => {
          const titled = isObj(item) && typeof item.name === "string";
          return (
            <Entry key={i} label={titled ? (item.name as string) : `#${i + 1}`} bad={err?.path?.startsWith(fmt([...path, i])) ?? false}
                   onRemove={() => onChange(v.filter((_, k) => k !== i))}
                   title={titled ? (
                     <input aria-label={`${spec?.noun ?? "entry"} name`} id={fid([...path, i, "name"])} ref={takeFocus(fid([...path, i, "name"]))} value={item.name as string}
                            onChange={(e) => onChange(v.map((x, k) => (k === i ? { ...(x as object), name: e.target.value } : x)))}
                            className={cx("min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 font-medium hover:border-line focus:border-accent focus:outline-none", mono)} />
                   ) : undefined}>
              <Value name={name} v={item} path={[...path, i]} err={err} onChange={(n) => onChange(v.map((x, k) => (k === i ? n : x)))} />
            </Entry>
          );
        })}
        {spec && <NewButton spec={spec} taken={v.flatMap((x) => (isObj(x) && typeof x.name === "string" ? [x.name] : []))}
                            onCreate={(id, vals) => { focusNext = fid([...path, v.length, "name"]); onChange([...v, { name: id, ...vals }]); }} />}
      </div>
    );
  }
  return (
    <div className="min-w-0">
      <Scalar id={fid(path)} name={name} f={f} v={v} onChange={onChange} bad={bad} menu={compact} />
      {bad && <div className="mt-1 text-[12px] text-bad">{err!.message}</div>}
      {!bad && secretHint(name, v) && <div className="mt-1 text-[12px] text-warn">{secretHint(name, v)}</div>}
      {/* Always shown beside the map: one that comes and goes moves what is under the pointer. */}
      {f && <Hint f={f} quiet={!compact} />}
    </div>
  );
}

/** One named thing — a model, a backend, a route — as a card that folds away. */
function Entry({ label, title, bad, onRemove, onRename, children }: {
  label: string; title?: ReactNode; bad: boolean; onRemove: () => void;
  /** Rename the entry; returns why not, or null when done. */
  onRename?: (to: string) => string | null;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const depth = useContext(Indent);
  const [name, setName] = useState(label);
  const [why, setWhy] = useState<string | null>(null);
  useEffect(() => { setName(label); }, [label]);
  const rename = () => {
    const to = name.trim();
    if (!onRename || to === label) { setName(label); setWhy(null); return; }
    const no = onRename(to);
    setWhy(no);
    if (no) setName(label);
  };
  if (onRename && !title) {
    title = (
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <input aria-label={`rename ${label}`} value={name} onChange={(e) => setName(e.target.value)} onBlur={rename}
               onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setName(label); setWhy(null); } }}
               className={cx(mono, "min-w-0 max-w-xs flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 font-medium hover:border-line focus:border-accent focus:outline-none")} />
        {why && <span className="text-[12px] text-bad">{why}</span>}
      </span>
    );
  }
  return (
    // No overflow clipping: the add-setting menu drops out of the card.
    <Card boxed className={cx(bad && "border-bad")}>
      <div className={cx("flex items-center gap-2 rounded-t-[inherit] bg-muted/40 px-3 py-1.5", open ? "border-b border-line" : "rounded-b-[inherit]")}>
        <button type="button" aria-expanded={open} aria-label={`${open ? "collapse" : "expand"} ${label}`} onClick={() => setOpen(!open)} className="text-dim hover:text-fg">
          <ChevronRight size={14} className={cx("transition-transform", open && "rotate-90")} />
        </button>
        {title ?? <button type="button" onClick={() => setOpen(!open)} className={cx(mono, "font-medium")}>{label}</button>}
        <button type="button" className="ml-auto text-dim hover:text-bad" aria-label={`remove ${label}`} onClick={onRemove}><Trash2 size={14} /></button>
      </div>
      {open && <div className="px-3 py-1"><Indent.Provider value={depth === 0 ? 0 : depth + CARD_INDENT}>{children}</Indent.Provider></div>}
    </Card>
  );
}

/** Only the innermost hovered row shows its remove button; its parents' stay hidden. */
const ROW_HOVER = "[&:hover:not(:has(.obj-row:hover))>.rm]:opacity-100 [&:hover:not(:has(.obj-row:hover))>div>.rm]:opacity-100";

function Obj({ v, path, onChange, err, compact }: {
  v: Record<string, unknown>; path: Path; onChange: (v: unknown) => void; err: Err | null; compact?: boolean;
}) {
  const scope = scopeOf(path);
  const spec = NEW[fmt(path)];
  const drop = (k: string) => { const { [k]: _, ...rest } = v; onChange(rest); };
  const set = (k: string) => (n: unknown) => onChange({ ...v, [k]: n });
  const noteRename = useContext(Renamer);
  const indent = useContext(Indent);
  if (spec) {
    return (
      <div className="flex flex-col gap-3">
        {Object.entries(v).map(([k, x]) => (
          <Entry key={k} label={k} bad={err?.path?.startsWith(fmt([...path, k])) ?? false} onRemove={() => drop(k)}
                 onRename={(to) => {
                   if (!to) return "needs a name";
                   if (to in v) return `${to} already exists`;
                   // Same position, new key; anything that refers to the old name is caught by the save's validation.
                   noteRename([...path, k], to);
                   onChange(Object.fromEntries(Object.entries(v).map(([n, y]) => [n === k ? to : n, y])));
                   return null;
                 }}>
            <Value name={k} v={x} path={[...path, k]} err={err} onChange={set(k)} />
          </Entry>
        ))}
        <div><NewButton spec={spec} taken={Object.keys(v)} onCreate={(id, vals) => { focusNext = fid([...path, id, spec.keys[0]!]); onChange({ ...v, [id]: vals }); }} /></div>
      </div>
    );
  }
  // Inside a list card the name is the card's title, so it is not a row as well.
  const hide = typeof path[path.length - 1] === "number" && typeof v.name === "string" ? "name" : null;
  const provider = path.length === 2 && path[0] === "backends" && v.cloud === true;
  const rm = (k: string) => (
    <button className="rm pt-1.5 text-dim opacity-0 hover:text-bad focus:opacity-100 max-sm:hidden" aria-label={`remove ${k}`} onClick={() => drop(k)}><X size={13} /></button>
  );
  return (
    <div className="flex flex-col">
      {Object.entries(v).filter(([k]) => k !== hide).map(([k, x]) => {
        const at = [...path, k];
        const nested = isObj(x) || (Array.isArray(x) && x.some(isObj));
        const label = <label htmlFor={nested ? undefined : fid(at)} title={fieldAt(at)?.desc} style={provider && k === "serves" ? undefined : { width: 176 - indent }} className={cx("shrink-0 pt-1.5 text-dim max-sm:!w-auto max-sm:pt-0", mono)}>{k}</label>;
        // A group's name sits above it, and its settings indent under it rather than taking a column.
        if (nested) {
          return (
            <div key={k} id={`g${fid(at)}`} tabIndex={-1} className={cx("obj-row border-b border-line/50 py-2 outline-none last:border-0", ROW_HOVER)}>
              <div className="flex items-start justify-between">{label}{rm(k)}</div>
              <div className="mt-1 border-l-2 border-line pl-3">
                <Indent.Provider value={indent + GROUP_INDENT}><Value name={k} v={x} path={at} err={err} onChange={set(k)} compact /></Indent.Provider>
              </div>
            </div>
          );
        }
        return (
          // A setting's description shows while it is being edited; the label carries it as a tooltip otherwise.
          <div key={k} className={cx("obj-row flex items-start gap-3 border-b border-line/50 py-2 last:border-0 max-sm:flex-col max-sm:gap-1 [&:focus-within_.hint]:block", ROW_HOVER)}>
            {provider && k === "serves" ? (
              <div style={{ width: 176 - indent }} className="flex shrink-0 items-start gap-2 max-sm:!w-auto">
                {label}
                <div className="pt-1"><Rescan name={String(path[1])} backend={v} onChange={set(k)} /></div>
              </div>
            ) : label}
            <div className="min-w-0 flex-1 max-sm:w-full">
              {/* A cleared field becomes null in the draft, which opsBetween turns into a key deletion. */}
              <Value name={k} v={x} path={at} err={err} onChange={set(k)} />
            </div>
            {rm(k)}
          </div>
        );
      })}
      <div className="pt-2">
        {scope ? (
          <AddSetting scope={scope} have={v} compact={compact}
                      onAdd={([k, c]) => {
                        const f = FIELDS[scope][k!]!;
                        focusNext = fid([...path, k!, ...(c ? [c] : [])]);
                        if (!c || f.type !== "object" || !f.scope) { onChange({ ...v, [k!]: seedOf(f) }); return; }
                        // A setting inside a group: make the group from its seed when it is not there yet.
                        const group = isObj(v[k!]) ? v[k!] as Record<string, unknown> : f.seed;
                        onChange({ ...v, [k!]: { ...group, [c]: seedOf(FIELDS[f.scope][c]!) } });
                      }}
                      onFind={(keys) => {
                        const id = fid([...path, ...keys]);
                        const el = document.getElementById(id) ?? document.getElementById(`g${id}`);
                        el?.scrollIntoView({ block: "center", behavior: "smooth" });
                        el?.focus();
                      }} />
        ) : (
          <AddPair path={path} have={v} onAdd={(k, x) => onChange({ ...v, [k]: x })} />
        )}
      </div>
    </div>
  );
}

/** "+ add setting": the settings this scope has that are not set yet, searchable, each with what it does. */
type Option = { key: string; keys: string[]; f: Field; set: boolean };

/** This scope's settings and, one level down, those of its groups (`stats.vision`), set or not. */
function optionsOf(scope: Scope, have: Record<string, unknown>): Option[] {
  const out: Option[] = [];
  for (const [k, f] of Object.entries(FIELDS[scope])) {
    // raw settings are edited in the hearth.yaml tab, so the menu does not offer them.
    if (f.type === "raw") continue;
    out.push({ key: k, keys: [k], f, set: k in have });
    if (f.type === "object" && f.scope) {
      const inner = isObj(have[k]) ? have[k] : {};
      for (const [c, g] of Object.entries(FIELDS[f.scope])) {
        if (g.type !== "raw") out.push({ key: `${k}.${c}`, keys: [k, c], f: g, set: c in inner });
      }
    }
  }
  return out;
}

function AddSetting({ scope, have, onAdd, onFind, compact }: {
  scope: Scope; have: Record<string, unknown>; onAdd: (keys: string[]) => void; onFind: (keys: string[]) => void; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hl, setHl] = useState(0);
  // An action is one kind: the other kind's settings are not offered on it.
  const fits = (key: string) => scope !== "action" || ("log" in have ? !["call", "method", "headers", "body"].includes(key) : "call" in have ? key !== "log" : true);
  const all = optionsOf(scope, have).filter((o) => fits(o.key));
  const unset = all.filter((o) => !o.set && o.keys.length === 1).length;
  if (all.length === 0) return null;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  // Unset first; a setting already in place is still found, and picking it goes to it.
  const list = all.filter((o) => (words.length ? words.every((w) => `${o.key} ${o.f.desc}`.toLowerCase().includes(w)) : !o.set && o.keys.length === 1))
    .sort((a, b) => Number(a.set) - Number(b.set));
  const pick = (o: Option) => { setOpen(false); setQ(""); (o.set ? onFind : onAdd)(o.keys); };
  if (!open) {
    // Inside a group, a quiet link: the entry's own button is the one that reads as "add".
    if (compact) {
      return (
        <button type="button" onClick={() => { setOpen(true); setHl(0); }}
                className="inline-flex items-center gap-1 text-[12px] text-dim hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
          <Plus size={11} />setting
        </button>
      );
    }
    return (
      <button type="button" onClick={() => { setOpen(true); setHl(0); }}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-dashed border-line px-2 text-[12px] text-dim hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
        <Plus size={12} />add setting{unset > 0 && <span className="text-dim/70">· {unset} more</span>}
      </button>
    );
  }
  const listId = `opts-${scope}`;
  return (
    <div className="relative w-full max-w-lg" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input autoFocus role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={list[hl] ? `${listId}-${list[hl]!.key}` : undefined}
             value={q} placeholder="search settings…" className={cx(INPUT, "w-full border-accent")}
             onChange={(e) => { setQ(e.target.value); setHl(0); }}
             onKeyDown={(e) => {
               if (e.key === "ArrowDown") { e.preventDefault(); setHl((h) => Math.min(h + 1, list.length - 1)); }
               else if (e.key === "ArrowUp") { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)); }
               else if (e.key === "Enter" && list[hl]) { e.preventDefault(); pick(list[hl]!); }
               else if (e.key === "Escape") setOpen(false);
             }} />
      <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-80 w-full overflow-auto rounded-lg border border-line bg-panel py-1 shadow-xl">
        {list.map((o, i) => (
          <li key={o.key} id={`${listId}-${o.key}`} role="option" aria-selected={i === hl}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setHl(i)}
              className={cx("cursor-pointer px-3 py-1.5", i === hl && "bg-muted")}>
            <div className="flex items-center gap-2">
              <span className={mono}>{o.key}</span><span className="rounded bg-line/70 px-1 text-[12px] text-dim">{tagOf(o.f)}</span>
              {o.set && <span className="ml-auto text-[12px] text-dim">set — go to it</span>}
            </div>
            <div className="text-[12px] leading-4 text-dim">{o.f.desc}</div>
          </li>
        ))}
        {list.length === 0 && <li className="px-3 py-2 text-dim">no setting matches “{q}”</li>}
        <li className="mt-1 border-t border-line px-3 pt-1.5 text-[12px] text-dim">anything else: the hearth.yaml tab</li>
      </ul>
    </div>
  );
}

/** A free `name: value` map gets both halves on one row: type the name, Tab, the value, Enter. */
function AddPair({ path, have, onAdd }: { path: Path; have: Record<string, unknown>; onAdd: (k: string, v: unknown) => void }) {
  const [k, setK] = useState("");
  const [x, setX] = useState("");
  const keyRef = useRef<HTMLInputElement>(null);
  const last = path[path.length - 1];
  // params are request fields, so 0.7 means a number and true a boolean; everything else here is a string.
  const typed = last === "params";
  const coerce = (s: string): unknown => (!typed ? s : /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s === "true" ? true : s === "false" ? false : s);
  const dup = k.trim() in have;
  const add = () => {
    if (!k.trim() || dup) return;
    onAdd(k.trim(), coerce(x.trim()));
    setK(""); setX("");
    keyRef.current?.focus();
  };
  const hint = last === "params" ? ["field", "value"] : last === "notes" ? ["model", "note"] : last === "peerTokens" ? ["peer", "env:NAME"] : last === "models" ? ["your id", "their id"] : ["name", "value"];
  return (
    <div className="flex flex-wrap items-center gap-2" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}>
      <input ref={keyRef} aria-label={`new ${hint[0]}`} value={k} onChange={(e) => setK(e.target.value)} placeholder={hint[0]}
             className={cx(INPUT, mono, "w-40 border-dashed", dup ? "border-bad" : "border-line")} />
      <input aria-label={`its ${hint[1]}`} value={x} onChange={(e) => setX(e.target.value)} placeholder={hint[1]}
             className={cx(INPUT, mono, "w-56 border-dashed border-line")} />
      <Button disabled={!k.trim() || dup} onClick={add}><Plus size={12} />add</Button>
      {dup && <span className="text-[12px] text-bad">{k.trim()} is already set</span>}
    </div>
  );
}

/** "+ add backend" and friends: a short dialog for the name and the few settings it needs. */
function NewButton({ spec, taken, onCreate }: {
  spec: (typeof NEW)[string]; taken: string[]; onCreate: (id: string, vals: Record<string, unknown>) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus size={13} />add {spec.noun}</Button>
      {open && <NewDialog spec={spec} taken={taken} onClose={() => setOpen(false)} onCreate={(id, vals) => { setOpen(false); onCreate(id, vals); }} />}
    </>
  );
}

export function NewDialog({ spec, taken, note, onClose, onCreate }: {
  spec: (typeof NEW)[string]; taken: string[]; onClose: () => void; onCreate: (id: string, vals: Record<string, unknown>) => void;
  /** What happens next, in place of the usual line about settings. */
  note?: string;
}) {
  const refs = useContext(Refs);
  const [id, setId] = useState("");
  const [vals, setVals] = useState<Record<string, unknown>>(() => {
    const out: Record<string, unknown> = {};
    for (const k of spec.keys) {
      const f = FIELDS[spec.scope][k]!;
      out[k] = k === "url" && spec.scope === "backend" ? "http://127.0.0.1:" : f.type === "ref" ? null : seedOf(f);
    }
    return out;
  });
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const name = id.trim();
  const problem = !name ? null : taken.includes(name) ? `a ${spec.noun} named ${name} already exists`
    : typeof vals.url === "string" && vals.url !== "" && !/^https?:\/\/[^/:]+(:\d+)?(\/[^?#]*)?$/.test(vals.url.replace(/\/$/, "")) ? "the url needs a host and port, like http://127.0.0.1:8080"
    : spec.scope === "server" && !String(vals.host ?? "").trim() ? "a machine needs its address: an IP or hostname on your network"
    : spec.scope === "peer" && !vals.url && !vals.accept ? "a peer needs a url (to borrow from it) or accept (to lend to it)"
    : spec.scope === "peer" && vals.url && !vals.token ? "borrowing needs the token you present to them" : null;
  // A model's id is usually one the backends already serve; offer those.
  const suggest = spec.scope === "model" ? refs.models.filter((m) => !taken.includes(m)) : [];
  const create = () => {
    if (!name || problem) return;
    // Unset references, blank text and empty lists stay out of the file rather than going in as blanks.
    onCreate(name, Object.fromEntries(Object.entries(vals).filter(([, x]) => x !== null && x !== "" && !(Array.isArray(x) && x.length === 0))));
  };
  return (
    <Dialog title={`New ${spec.noun}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); create(); }} className="flex min-h-0 flex-col overflow-auto">
        <div className="flex flex-col gap-3 p-4">
          <div>
            <label htmlFor="new-name" className="mb-1 block text-[12px] font-medium">{spec.scope === "model" ? "Model id" : "Name"}</label>
            <input id="new-name" ref={first} list={suggest.length ? "new-suggest" : undefined} value={id} onChange={(e) => setId(e.target.value)}
                   className={cx(INPUT, mono, "w-full", problem && name ? "border-bad" : "border-line")} placeholder={spec.scope === "model" ? "as clients ask for it" : spec.noun === "hardware" ? "gpu0" : ""} />
            {suggest.length > 0 && <datalist id="new-suggest">{suggest.map((m) => <option key={m} value={m} />)}</datalist>}
          </div>
          {spec.keys.map((k) => {
            const f = FIELDS[spec.scope][k]!;
            return (
              <div key={k}>
                <label htmlFor={`f-new-${k}`} className="mb-1 block text-[12px] font-medium">{k}</label>
                <Scalar id={`f-new-${k}`} name={k} f={f} v={vals[k]} bad={false} onChange={(x) => setVals({ ...vals, [k]: x })} />
                <Hint f={f} />
              </div>
            );
          })}
          {problem && <div className="text-[12px] text-bad">{problem}</div>}
          <div className="text-[12px] text-dim">{note ?? "Everything else is under “add setting” once it exists."} Nothing is written until you review it.</div>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
          <Button onClick={onClose}>cancel</Button>
          <Button tone="primary" type="submit" disabled={!name || problem !== null}><Plus size={13} />add {spec.noun}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- review */

export function Review({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const lines = lineDiff(plan.before, plan.after);
  return (
    <Dialog title="Review changes to hearth.yaml" size="lg" onClose={onClose}
            head={plan.restartPending.length ? <Pill tone="warn">restart to apply {plan.restartPending.join(", ")}</Pill> : <Pill tone="ok">applies live</Pill>}>
        {(plan.summary ?? []).length > 0 && (
          <div className="max-h-40 shrink-0 overflow-auto border-b border-line px-4 py-2 text-[12px]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-0.5 font-medium">What this changes</div>
            {plan.summary!.map((n) => <div key={n} className="text-dim">• {n}</div>)}
            {plan.restartPending.length > 0 && <div className="mt-1 text-warn">Publishing writes the file. {plan.restartPending.join(", ")} only take effect after hearth is restarted, which the header then offers.</div>}
          </div>
        )}
        {(plan.notes ?? []).length > 0 && (
          <div className="border-b border-line bg-warn/10 px-4 py-2 text-[12px] text-warn" onClick={(e) => e.stopPropagation()}>
            <div className="font-medium">This will save, but check these first:</div>
            {plan.notes!.map((n) => <div key={n}>• {n}</div>)}
          </div>
        )}
        <pre className="min-h-0 flex-1 overflow-auto px-0 py-2 font-mono text-[12px] leading-5" onClick={(e) => e.stopPropagation()}>
          {lines.map((l, i) => (
            <div key={i} className={cx("px-4", l.kind === "+" && "bg-ok/10 text-ok", l.kind === "-" && "bg-bad/10 text-bad", l.kind === "…" && "text-dim")}>
              {l.kind === "…" ? "  ⋯" : `${l.kind} ${l.text}`}
            </div>
          ))}
        </pre>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-3" onClick={(e) => e.stopPropagation()}>
          {plan.naming && <input aria-label="a name for this version" placeholder="name this version (optional), e.g. image types added" maxLength={80} value={name} onChange={(e) => setName(e.target.value)}
                                 className="mr-auto h-8 min-w-0 flex-1 rounded-md border border-line bg-bg px-2 text-[12px] focus:border-accent focus:outline-none" />}
          <Button onClick={onClose}>keep editing</Button>
          <Button tone="primary" disabled={busy} onClick={() => { setBusy(true); void plan.commit(name.trim() || undefined).finally(() => setBusy(false)); }}>
            <Save size={13} />{plan.verb ?? "save"}
          </Button>
        </div>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- page */

/** The config page; `versions` is the published-versions control, shown with the section's own buttons. */
export function Config({ versions }: { versions?: ReactNode } = {}) {
  const status = useStore((s) => s.data!.config);
  const pending = useEdit(changed);
  const file = useConfig((s) => s.file);
  const [tab, setTab] = useState<string>(() => (useStore.getState().yamlAt ? "yaml" : "backends"));
  useLink([tab], true, ([t]) => { if (t === "yaml" || SECTIONS.some((s) => s.key === t)) setTab(t!); });
  const yamlBox = useRef<HTMLTextAreaElement>(null);
  const drafts = useConfig((s) => s.drafts);
  const renames = useConfig((s) => s.renames);
  const text = useConfig((s) => s.text);
  const [err, setErr] = useState<Err | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);

  const load = async (saved = false) => {
    try {
      const f = await request<File>("GET", "/config");
      (saved ? takeSaved : takeFile)(f);
      setErr(null);
    } catch (e) {
      setErr({ message: e instanceof Error ? e.message : String(e), path: null });
    }
  };
  useEffect(() => { void load(); }, []);
  // Asked to open on a key: once the text is in, select its lines and scroll them near the top.
  useEffect(() => {
    const at = useStore.getState().yamlAt;
    const box = yamlBox.current;
    if (!at || !file || !box) return;
    useStore.setState({ yamlAt: null });
    const span = keyLines(box.value, at);
    if (!span) return;
    const lines = box.value.split("\n");
    const start = lines.slice(0, span.from).reduce((n, l) => n + l.length + 1, 0);
    const end = start + lines.slice(span.from, span.to + 1).join("\n").length;
    box.focus({ preventScroll: true });
    box.setSelectionRange(start, end);
    box.scrollTop = Math.max(0, span.from * parseFloat(getComputedStyle(box).lineHeight) - 40);
  }, [file, tab]);
  const dirty = useConfig(configDirty);
  // An edit made elsewhere moves the hash; follow it unless there is unsaved work here, and once it is reverted.
  useEffect(() => { if (file && status.hash !== file.hash && !dirty) void load(); }, [status.hash, dirty]);
  const stale = file !== null && dirty && status.hash !== file.hash;

  const doc = file?.doc ?? {};
  const nodeOf = (d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).filter(([k]) => !OWN.has(k)));
  const original = (key: string) => (key === "node" ? nodeOf(doc) : doc[key]);
  const current = (key: string) => (key in drafts ? drafts[key] : original(key));

  /** Dry-run, show the diff, and write only on confirm. */
  const review = async (body: { ops?: Op[]; text?: string }) => {
    if (!file) return;
    try {
      const dry = await request<{ text: string; restartPending: string[] }>("PATCH", "/config", { baseHash: file.hash, ...body, dryRun: true });
      setErr(null);
      setPlan({
        before: file.text, after: dry.text, restartPending: dry.restartPending,
        commit: async () => {
          try {
            const out = await request<{ restartPending: string[] }>("PATCH", "/config", { baseHash: file.hash, ...body });
            toast("ok", out.restartPending.length ? `saved — restart to apply ${out.restartPending.join(", ")}` : "saved and applied");
            setPlan(null);
            await load(true);
          } catch (e) {
            setPlan(null);
            setErr({ message: e instanceof Error ? e.message : String(e), path: e instanceof RequestError ? e.path : null });
          }
        },
      });
    } catch (e) {
      setErr({ message: e instanceof Error ? e.message : String(e), path: e instanceof RequestError ? e.path : null });
    }
  };
  const saveSection = (key: string) => {
    const rn = renames[key] ?? [];
    // Diff against the original with the renames already applied, so they are not also a delete and an add.
    const base = rn.reduce((o, r) => renameIn(o, key === "node" ? r.path : r.path.slice(1), r.rename!), original(key));
    const ops = [...rn, ...(key === "node" ? opsBetween(base, drafts.node) : opsBetween(base, drafts[key], [key]))];
    if (ops.length) void review({ ops });
  };
  const sec = SECTIONS.find((s) => s.key === tab);
  // What the node lends plus every id its own backends report, aliased-away ones included: `as` names those.
  const data = useStore((s) => s.data);
  const self = data?.net.nodes.find((n) => n.self);
  const catalog = [...(data?.catalog ?? []), ...(self?.backends ?? []).flatMap((b) => [...(b.serves ?? []), ...(b.loaded ?? [])])];
  const merged = { ...doc, ...(isObj(drafts.node) ? drafts.node : {}), ...Object.fromEntries(Object.entries(drafts).filter(([k]) => k !== "node")) };
  // A field error is shown at its field; the banner is for errors with nowhere else to go.
  const inline = err?.path ? document.getElementById(fid(err.path)) !== null : false;

  return (
    <div className="flex h-full flex-col">
      {/* Changes made on the Topology page are a draft of their own until saved there; say so, since this page shows the file. */}
      {pending > 0 && (
        <Card className="flex flex-wrap items-center gap-3 px-5 py-3">
          <Pill tone="accent">{pending} unsaved on Routing</Pill>
          <span className="text-dim">This page shows the file as saved. Changes you made on the Routing page are waiting there.</span>
          <Button onClick={() => go("routing")}>go to Routing</Button>
        </Card>
      )}
      {/* A clean, applied file needs no banner: the nav says where it lives. */}
      {(status.error || status.restartPending.length > 0 || !status.path) && (
        <Card className="flex flex-wrap items-center gap-3 px-5 py-3">
          {status.error ? <Pill tone="bad">does not load</Pill> : status.restartPending.length ? <Pill tone="warn">restart needed</Pill> : <Pill tone="ok">in memory</Pill>}
          {!status.path && <span className="text-dim">no config file — edits last until the node stops</span>}
          {status.restartPending.length > 0 && <span className="text-warn">restart hearth to apply: {status.restartPending.join(", ")}</span>}
          {status.error && <span className="w-full text-bad">{status.error} — the node keeps running the last config that loaded.</span>}
        </Card>
      )}
      {status.path && file && (
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          <nav className="flex w-48 shrink-0 flex-col gap-0.5 border-r border-line px-3 py-3 max-md:w-full max-md:border-b max-md:border-r-0 max-md:flex-row max-md:overflow-x-auto">
            {[...SECTIONS.map((s) => ({ key: s.key, label: s.label })), { key: "yaml", label: "hearth.yaml" }].map((s) => (
              <button key={s.key} onClick={() => setTab(s.key)}
                      className={cx("flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-left", tab === s.key ? "bg-muted font-medium" : "text-dim hover:bg-muted/60 hover:text-fg",
                        s.key === "yaml" && "mt-2 font-mono text-[12px] max-md:mt-0")}>
                {s.label}{s.key in drafts && <span className="ml-auto size-1.5 rounded-full bg-accent" />}
              </button>
            ))}
            <div className="mt-auto truncate px-3 pt-3 text-[12px] text-dim max-md:hidden" title={status.path}>{status.path}</div>
          </nav>
          <Card className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-b-0 max-md:min-h-[60vh]">
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
              <div>
                <div className="font-medium">{sec?.label ?? "hearth.yaml"}</div>
                <div className="text-[12px] text-dim">{sec?.hint ?? "The whole file, comments and all. ⌘S reviews and saves."}</div>
              </div>
              <div className="ml-auto flex gap-2">
                {versions}
                {sec && ELSEWHERE[tab] ? null : sec ? (
                  <>
                    <Button disabled={!(tab in drafts)} onClick={() => { revertSection(tab); setErr(null); }}><RotateCcw size={13} />revert</Button>
                    <Button tone="primary" disabled={!(tab in drafts)} onClick={() => saveSection(tab)}><Save size={13} />review & save</Button>
                  </>
                ) : (
                  <>
                    <Button disabled={text === file.text} onClick={() => setText(file.text)}><RotateCcw size={13} />revert</Button>
                    <Button tone="primary" disabled={text === file.text} onClick={() => void review({ text })}><Save size={13} />review & save</Button>
                  </>
                )}
              </div>
            </div>
            {stale && <div className="border-b border-line bg-warn/10 px-4 py-2 text-warn">hearth.yaml changed since these edits were made, so saving them is refused: revert to load the new file.</div>}
            {err && !inline && <div className="border-b border-line bg-bad/10 px-4 py-2 text-bad">{err.message}</div>}
            {sec && ELSEWHERE[tab] ? (
              <div className="flex min-h-0 flex-1 items-center justify-center p-4">
                <div className="flex max-w-md flex-col items-center gap-3 text-center">
                  <div className="font-medium">{ELSEWHERE[tab]!.where}</div>
                  <div className="text-[12px] leading-5 text-dim">These settings belong to the work the node is holding, so they are edited beside the jobs they change. Every change there is reviewed like any other, and says whether it applies at once.</div>
                  <Button tone="primary" onClick={ELSEWHERE[tab]!.go}>open Scheduler<ArrowRight size={13} /></Button>
                </div>
              </div>
            ) : sec ? (
              <div className="min-h-0 flex-1 overflow-auto p-4">
                <Refs.Provider value={refsOf(merged, catalog)}>
                <Renamer.Provider value={(path, to) => addRename(tab, { path, rename: to })}>
                  {current(tab) === undefined ? (
                    <Button onClick={() => setDraft(tab, sec.list ? [] : {})}><Plus size={13} />add a {sec.label.toLowerCase()} section</Button>
                  ) : (
                    <Value name={tab} v={current(tab)} path={tab === "node" ? [] : [tab]} err={err}
                           onChange={(n) => setDraft(tab, n)} />
                  )}
                </Renamer.Provider>
                </Refs.Provider>
              </div>
            ) : (
              <textarea ref={yamlBox} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)}
                        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); if (text !== file.text) void review({ text }); } }}
                        className="min-h-0 flex-1 resize-none bg-transparent p-4 font-mono text-[12px] leading-5 outline-none" />
            )}
          </Card>
        </div>
      )}
      {status.path && !file && (
        <Card className="p-6">
          {err ? (
            <div className="text-bad">{err.message}</div>
          ) : (
            <div className="text-dim">loading hearth.yaml…</div>
          )}
        </Card>
      )}
      {plan && <Review plan={plan} onClose={() => setPlan(null)} />}
    </div>
  );
}
