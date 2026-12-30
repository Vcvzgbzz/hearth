/** A provider's list of models against what is offered from it now. */

/** Every model to show: what is offered first, in the file's order, then the rest of what the provider listed. */
export function listed(had: string[], found: string[]): { models: string[]; unlisted: string[] } {
  return { models: [...had, ...found.filter((m) => !had.includes(m))], unlisted: had.filter((m) => !found.includes(m)) };
}

/** What is ticked, as `serves` should read: what was there keeps its order, and additions follow. */
export function repicked(had: string[], picked: string[]): string[] {
  return [...had.filter((m) => picked.includes(m)), ...picked.filter((m) => !had.includes(m))];
}

/**
 * A model's id read as a person would say it. The id itself is what a request names, so it is always shown
 * too. `maker` is who made it, on a provider that sells other makers' models; else "".
 */
export type Named = { id: string; maker: string; family: string; label: string };

const BRANDS: Record<string, string> = { ai: "AI", chatgpt: "ChatGPT", deepseek: "DeepSeek", minimax: "MiniMax", mistralai: "Mistral AI", moonshotai: "Moonshot AI", nvidia: "NVIDIA", openai: "OpenAI", xai: "xAI", "x-ai": "xAI", "z-ai": "Z.ai" };
const VERSION = /^v?\d/i;
const word = (w: string): string => {
  if (BRANDS[w.toLowerCase()]) return BRANDS[w.toLowerCase()]!;
  // A size (70b, 8x7b), and one letter with a number (v3, k2, a22b); o3 is written small.
  if (/^\d+(\.\d+)?[bkm]$/i.test(w) || /^[a-np-z]\d/.test(w)) return w.toUpperCase();
  if (/^\d/.test(w)) return w.replace(/b$/, "B");
  if (/^o\d/.test(w)) return w;
  return /^[bcdfghj-np-tv-xz]{2,4}$/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1);
};

/** `maker/some-model-4-5-20250131` is maker "Maker", family "Some Model", label "4.5 · 2025-01-31". */
export function named(id: string): Named {
  // Folders a provider files every model under say nothing about it.
  const path = id.replace(/^(?:accounts\/[^/]+\/)?models\//, "").split("/");
  const by = path.length > 1 ? path[0]!.replace(/^[~@]/, "") : "";
  const [base = "", variant = ""] = path.at(-1)!.split(":");
  let rest = base, date = "";
  rest = rest.replace(/[-@](20\d\d)-?(0[1-9]|1[0-2])-?(0[1-9]|[12]\d|3[01])(?=$|-)/, (_, y: string, m: string, d: string) => { date = `${y}-${m}-${d}`; return ""; });
  const words: string[] = [];
  for (const w of rest.split(/[-_\s]+/).filter(Boolean)) {
    // A version written with dashes: 4-5 is 4.5. A longer number is a build, not a part of it.
    if (/^\d{1,2}$/.test(w) && /^v?\d{1,2}$/.test(words.at(-1) ?? "")) { words.push(`${words.pop()!}.${w}`); continue; }
    // A version run into the name, or with a p for its point: model3 is model 3, and v3p1 is v3.1.
    const [, name = "", version] = /^([a-z]{3,})?(v?\d+(?:[.p]\d+)*)$/i.exec(w) ?? [];
    words.push(...(version ? [name, version.replace(/p/gi, ".")].filter(Boolean) : [w]));
  }
  const at = words.findIndex((w) => VERSION.test(w));
  const cut = at > 0 ? at : 1;
  const family = words.slice(0, cut).map(word).join(" ");
  const label = [words.slice(cut).map(word).join(" "), date, variant].filter(Boolean).join(" · ");
  const maker = BRANDS[by.toLowerCase()] ?? by.split(/[-_]+/).filter(Boolean).map(word).join(" ");
  return { id, maker, family: family || id, label: label || family || id };
}

const order = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true });

/** Higher numbers first, words in order, and a plain name before the longer ones that start with it. */
function newest(a: string, b: string): number {
  const x = a.split(/[\s·]+/), y = b.split(/[\s·]+/);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i], q = y[i];
    if (p === q) continue;
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    const by = /\d/.test(p) && /\d/.test(q) ? order(q, p) : order(p, q);
    if (by !== 0) return by;
  }
  return 0;
}

/** Past this many families, those of one model share a group. */
const MANY = 6;

/**
 * Models in titled groups, alphabetical, the highest version of each family first: by maker where the ids
 * name one, else by family. A group of several families gives each model its whole name.
 */
export function grouped(ids: string[]): { title: string; models: { id: string; name: string }[] }[] {
  const all = ids.map(named);
  const size = new Map<string, number>();
  for (const m of all) if (!m.maker) size.set(m.family, (size.get(m.family) ?? 0) + 1);
  const by = new Map<string, Named[]>();
  for (const m of all) {
    const title = m.maker || (size.size > MANY && size.get(m.family) === 1 ? "Other" : m.family);
    by.set(title, [...(by.get(title) ?? []), m]);
  }
  return [...by].sort(([a], [b]) => Number(a === "Other") - Number(b === "Other") || order(a, b)).map(([title, models]) => ({
    title,
    models: models.sort((a, b) => order(a.family, b.family) || newest(a.label, b.label) || order(a.id, b.id))
      .map((m) => ({ id: m.id, name: title === m.family || m.label === m.family ? m.label : `${m.family} ${m.label}` })),
  }));
}
