// The pack ontology: object types + link types (authoritative, from src/stacks/config.py + load.py).
// Used by the ontology workspace: the meta-graph diagram and the visual query builder.

export interface TypeMeta { key: string; label: string; desc: string; color: string; ring: number; }

// 8 object types. `color` = a CSS var (theme-aware); `ring` = concentric centrality (higher = centre).
export const TYPES: Record<string, TypeMeta> = {
  Section:   { key: "Section",   label: "Section",   desc: "A documentation section — heading, prose, the unit the agent reads.", color: "var(--hop-1)", ring: 5 },
  Page:      { key: "Page",      label: "Page",      desc: "A documentation page; groups sections.",                              color: "var(--hop-4)", ring: 4 },
  Pack:      { key: "Pack",      label: "Pack",      desc: "The whole docs graph — one .rl file.",                                color: "var(--accent)", ring: 4 },
  CodeBlock: { key: "CodeBlock", label: "CodeBlock", desc: "A code example inside a section.",                                    color: "var(--hop-3)", ring: 3 },
  Symbol:    { key: "Symbol",    label: "Symbol",    desc: "An API identifier — function, class, option.",                        color: "var(--hop-5)", ring: 3 },
  Caveat:    { key: "Caveat",    label: "Caveat",    desc: "A warning, gotcha or deprecation attached to a section.",             color: "var(--hop-2)", ring: 3 },
  Term:      { key: "Term",      label: "Term",      desc: "A keyword-index node pointing at sections.",                          color: "var(--muted)", ring: 2 },
  Change:    { key: "Change",    label: "Change",    desc: "A tracked change affecting sections.",                                color: "var(--muted)", ring: 1 },
};

export interface RelMeta { rel: string; from: string; to: string[]; label: string; }

// 17 link types with endpoints (authoritative). LINKS_TO targets Section or Page.
export const RELS: RelMeta[] = [
  { rel: "HAS_PAGE",      from: "Pack",      to: ["Page"],              label: "has page" },
  { rel: "HAS_SECTION",   from: "Page",      to: ["Section"],           label: "has section" },
  { rel: "CHILD_OF",      from: "Page",      to: ["Page"],              label: "child of" },
  { rel: "PREREQ",        from: "Page",      to: ["Page"],              label: "prerequisite" },
  { rel: "NEXT",          from: "Section",   to: ["Section"],           label: "next" },
  { rel: "SUBSECTION_OF", from: "Section",   to: ["Section"],           label: "subsection of" },
  { rel: "LINKS_TO",      from: "Section",   to: ["Section", "Page"],   label: "links to" },
  { rel: "HAS_CODE",      from: "Section",   to: ["CodeBlock"],         label: "has code" },
  { rel: "DEFINES",       from: "Section",   to: ["Symbol"],            label: "defines" },
  { rel: "MENTIONS",      from: "Section",   to: ["Symbol"],            label: "mentions" },
  { rel: "HAS_CAVEAT",    from: "Section",   to: ["Caveat"],            label: "has caveat" },
  { rel: "USES",          from: "CodeBlock", to: ["Symbol"],            label: "uses" },
  { rel: "MEMBER_OF",     from: "Symbol",    to: ["Symbol"],            label: "member of" },
  { rel: "DEPRECATED_BY", from: "Symbol",    to: ["Symbol"],            label: "deprecated by" },
  { rel: "ABOUT",         from: "Caveat",    to: ["Symbol"],            label: "about" },
  { rel: "HITS",          from: "Term",      to: ["Section"],           label: "hits" },
  { rel: "AFFECTS",       from: "Change",    to: ["Section"],           label: "affects" },
];

export const relByName = (rel: string) => RELS.find((r) => r.rel === rel);
// relations a query can start from a given type (the builder's relation dropdown)
export const relationsFrom = (type: string): RelMeta[] => RELS.filter((r) => r.from === type);
// coerce any raw graph label to a known type key (CodeBlock/Term kept as-is here)
export const typeOf = (label: string): string => (TYPES[label] ? label : "Section");

// Build the meta-graph {nodes, edges} with live counts for the big diagram.
export function metaGraph(
  nodeCounts: Record<string, number>,
  relCounts: Record<string, number>,
): { nodes: any[]; edges: any[] } {
  const present = new Set(Object.keys(nodeCounts).filter((k) => (nodeCounts[k] || 0) > 0));
  // always show the core even if a count is missing
  ["Section", "Page", "Symbol", "Caveat", "CodeBlock", "Term"].forEach((k) => present.add(k));
  const nodes = Object.values(TYPES)
    .filter((t) => present.has(t.key))
    .map((t) => ({ id: t.key, type: t.key, title: t.label, count: nodeCounts[t.key] || 0, meta: true }));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: any[] = [];
  for (const r of RELS) {
    if (!nodeIds.has(r.from)) continue;
    const c = relCounts[r.rel] || 0;
    for (const to of r.to) {
      if (!nodeIds.has(to)) continue;
      edges.push({ f: r.from, t: to, rel: r.rel, label: r.label, count: c });
    }
  }
  return { nodes, edges };
}
