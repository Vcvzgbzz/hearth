/** The Models page's sections: every name it lists, by who answers it. */

export interface Group { title: string; ids: string[] }

/**
 * A name a rule takes is a rule even where a model shares it, since the rule decides what answers;
 * a provider's model comes next; then what this node serves; the rest are a peer's. Sections with nothing in them are left out.
 */
export function modelGroups(ids: readonly string[], rules: ReadonlySet<string>, hosted: ReadonlySet<string>, here: ReadonlySet<string>): Group[] {
  const kind = (m: string) => (rules.has(m) ? 3 : hosted.has(m) ? 1 : here.has(m) ? 0 : 2);
  return ["On this machine", "Hosted by a provider", "Borrowed from a peer", "Names a routing rule answers"]
    .map((title, k) => ({ title, ids: ids.filter((m) => kind(m) === k).sort() }))
    .filter((g) => g.ids.length > 0);
}
