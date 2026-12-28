/**
 * What a map is handed on an update. An update lays the whole picture out afresh; a card or line that
 * says what it said before is handed over as the object it already was, so only what changed is drawn again.
 */

/** Whether two values say the same thing, through lists and plain objects. A function is only itself. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** `fresh`, with each item that says what the one of its id in `old` said replaced by that one; `old` itself when nothing differs. */
export function kept<T extends { id: string }>(fresh: T[], old: T[]): T[] {
  const was = new Map(old.map((x) => [x.id, x]));
  const out = fresh.map((x) => { const o = was.get(x.id); return o !== undefined && same(o, x) ? o : x; });
  return out.length === old.length && out.every((x, i) => x === old[i]) ? old : out;
}

type Placed = { id: string; position: { x: number; y: number }; measured?: unknown };

/**
 * The freshly laid-out nodes, each with the measured size of the one on the page, and the one being
 * dragged left where the pointer has it. A node that would come out as the one on the page is that one,
 * and `now` itself is handed back when every node is.
 */
export function carried<T extends Placed>(fresh: T[], now: T[], dragging: string | null): T[] {
  const was = new Map(now.map((n) => [n.id, n]));
  const out = fresh.map((n) => {
    const old = was.get(n.id);
    if (!old) return n;
    const next = { ...n, ...(old.measured ? { measured: old.measured } : {}), ...(n.id === dragging ? { position: old.position } : {}) };
    const keys = Object.keys(next) as (keyof T)[];
    const still = keys.length === Object.keys(old).length && keys.every((k) => k === "position"
      ? old.position.x === next.position.x && old.position.y === next.position.y
      : Object.is(old[k], next[k]));
    return still ? old : next;
  });
  return out.length === now.length && out.every((n, i) => n === now[i]) ? now : out;
}
