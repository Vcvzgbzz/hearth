/**
 * What a provider lists, and which of it is offered here: the list both dialogs pick from, and
 * "rescan", which asks a provider already in the file again.
 */
import { ChevronRight, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { grouped, listed, repicked } from "./provider.js";
import { request } from "./store.js";
import { Button, cx, Dialog } from "./ui.js";

export type Probe = { ok: boolean; url: string; models?: string[]; problem?: string };

type Show = "all" | "not offered" | "offered";

/** Past this many models, a group stays folded until it is opened, holds something chosen, or is searched. */
const FOLD = 60;

/**
 * The models as tiles in their groups, newest first, with a filter once there are many. With `had`, what
 * is offered now, they can be narrowed by it, and a tile whose tick differs from it says what will happen.
 */
export function ModelPicks({ models, picked, onPick, had, unlisted = [] }: {
  models: string[]; picked: string[]; onPick: (picked: string[]) => void;
  had?: string[];
  /** Those of `models` the provider did not list. */
  unlisted?: string[];
}) {
  const [filter, setFilter] = useState("");
  const [show, setShow] = useState<Show>("all");
  const want = filter.trim().toLowerCase();
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  // Read once: a group does not fold or open under the pointer as its models are ticked.
  const [chosen] = useState(picked);
  const groups = grouped(models.filter((m) => show === "all" || had?.includes(m) === (show === "offered")))
    .map((g) => ({ ...g, models: g.models.filter((m) => `${m.id} ${g.title} ${m.name}`.toLowerCase().includes(want)) }))
    .filter((g) => g.models.length > 0);
  const tile = ({ id, name }: { id: string; name: string }) => {
    const on = picked.includes(id), was = had?.includes(id);
    const note = was === false && on ? { text: "adding", tone: "text-ok" } : was && !on ? { text: "removing", tone: "text-bad" }
      : unlisted.includes(id) ? { text: "not listed", tone: "text-warn" } : null;
    return (
      <label key={id} title={unlisted.includes(id) ? `${id}: the provider did not list this name. It may be retired, or another name for a model it lists.` : id}
             className={cx("flex min-w-0 cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors focus-within:outline-2 focus-within:outline-accent",
               on ? "border-accent/60 bg-accent/10" : "border-line hover:bg-muted")}>
        <input type="checkbox" aria-label={id} className="mt-0.5 size-3.5 shrink-0 accent-accent outline-none" checked={on} onChange={(e) => onPick(e.target.checked ? [...picked, id] : picked.filter((x) => x !== id))} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cx("truncate text-[13px] font-medium", was && !on && "text-dim line-through")}>{name}</span>
            {note && <span className={cx("ml-auto shrink-0 text-[11px]", note.tone)}>{note.text}</span>}
          </span>
          <span className="block truncate font-mono text-[11px] text-dim">{id}</span>
        </span>
      </label>
    );
  };
  const tabs: [Show, string, number][] = had ? [["all", "All", models.length], ["not offered", "Not offered yet", models.filter((m) => !had.includes(m)).length], ["offered", "Offered now", had.length]] : [];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {had ? tabs.map(([k, text, n]) => (
          <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)}
                  className={cx("h-7 rounded-md px-2 text-[12px] focus-visible:outline-2 focus-visible:outline-accent", show === k ? "bg-muted font-medium" : "text-dim hover:text-fg")}>
            {text} <span className="tabular text-dim">{n}</span>
          </button>
        )) : <span className="text-[12px] font-medium">Offer these from it <span className="ml-1 font-normal text-dim">{picked.length} chosen</span></span>}
        {models.length > 8 && <input aria-label="filter the models" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="filter" className="ml-auto h-7 w-36 rounded-md border border-line bg-bg px-2 text-[12px] focus:border-accent focus:outline-none max-sm:w-full" />}
      </div>
      <div className={cx("flex flex-col gap-2.5 overflow-auto p-0.5 pr-2", had ? "max-h-[55vh]" : "max-h-72")}>
        {groups.map((g) => {
          const open = want !== "" || (folds[g.title] ?? (models.length <= FOLD || g.models.some((m) => chosen.includes(m.id))));
          const on = g.models.filter((m) => picked.includes(m.id)).length;
          return (
            <section key={g.title} aria-label={g.title}>
              <button type="button" aria-expanded={open} onClick={() => setFolds({ ...folds, [g.title]: !open })}
                      className="flex w-full items-center gap-1 rounded-md py-0.5 text-left text-[12px] text-dim hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
                <ChevronRight size={13} className={cx("transition-transform", open && "rotate-90")} />
                <span className="font-medium">{g.title}</span>
                <span className="tabular ml-auto text-[11px]">{on > 0 && <span className="text-accent">{on} chosen of </span>}{g.models.length}</span>
              </button>
              {open && <div className="mt-1.5 grid grid-cols-3 gap-2 max-sm:grid-cols-1">{g.models.map(tile)}</div>}
            </section>
          );
        })}
        {groups.length === 0 && <div className="py-2 text-[12px] text-dim">{want ? "none match" : show === "not offered" ? "you already offer everything it lists" : "nothing"}</div>}
      </div>
      <div className="text-[11px] text-dim">Only the ones you choose can be asked for here. A rule can then send requests to them.</div>
    </div>
  );
}

/** Beside a provider's `serves`: asks it what it lists now, and changes the draft to what is ticked. */
export function Rescan({ name, backend, onChange }: { name: string; backend: Record<string, unknown>; onChange: (serves: string[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" title="ask this provider which models it has now" onClick={() => setOpen(true)}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-line px-1.5 text-[11px] text-dim hover:bg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
        <RefreshCw size={11} />rescan
      </button>
      {open && <RescanDialog name={name} backend={backend} onClose={() => setOpen(false)} onApply={(serves) => { onChange(serves); setOpen(false); }} />}
    </>
  );
}

function RescanDialog({ name, backend, onClose, onApply }: { name: string; backend: Record<string, unknown>; onClose: () => void; onApply: (serves: string[]) => void }) {
  // What was offered when it opened: the order of the list and what "update" is measured against.
  const [had] = useState(() => (Array.isArray(backend.serves) ? backend.serves.filter((m): m is string => typeof m === "string") : []));
  const [found, setFound] = useState<string[] | null>(null);
  const [picked, setPicked] = useState(had);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const scan = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const got = await request<Probe>("POST", "/backends/probe", { backend: name, url: backend.url, key: backend.key, format: backend.format });
      if (got.ok && (got.models ?? []).length > 0) setFound(got.models!);
      else setProblem(got.ok ? "it answered, but listed no models" : got.problem ?? "it did not answer");
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  useEffect(() => { void scan(); }, []);
  const { models, unlisted } = listed(had, found ?? []);
  const next = repicked(had, picked);
  const changed = next.join("\n") !== had.join("\n");
  return (
    <Dialog title={`Rescan ${name}`} size="lg" onClose={onClose}>
      <form className="flex min-h-0 flex-col" onSubmit={(e) => { e.preventDefault(); if (found && changed && next.length > 0) onApply(next); }}>
        <div className="flex min-h-0 flex-col gap-3 overflow-auto p-4">
          <div className="flex items-center gap-2">
            <span className="shrink-0"><Button onClick={() => void scan()} disabled={busy}>{busy ? "asking…" : "ask again"}</Button></span>
            {found && !busy && !problem && <span className="text-[12px] text-ok">it answered: {found.length} models</span>}
            {problem && <span role="alert" className="text-[12px] text-bad">{problem}</span>}
          </div>
          {found && <ModelPicks had={had} models={models} unlisted={unlisted} picked={picked} onPick={setPicked} />}
          {found && next.length === 0 && <div className="text-[12px] text-bad">A provider needs at least one model.</div>}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-3">
          <span className={cx("mr-auto text-[12px] text-dim", !found && "invisible")}>Joins the draft; nothing is saved yet.</span>
          <Button onClick={onClose}>cancel</Button>
          <Button tone="primary" type="submit" disabled={!found || !changed || next.length === 0}>update</Button>
        </div>
      </form>
    </Dialog>
  );
}
