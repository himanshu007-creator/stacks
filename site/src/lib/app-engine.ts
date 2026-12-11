/* In-browser query engine over an exported pack (real data, no server).
   Loads the chunked JSON the CLI wrote, caches it (Cache API), and implements
   find / read / expand / neighbours / recipes in plain JS. This is the default,
   always-works engine; the Relate-WASM worker (relate-worker.ts) is an optional
   enhancement that runs real Cypher. */

export interface Section { id: string; heading: string; level: number; ord: number; text: string; url: string; anchor: string; }
export interface CodeBlock { id: string; lang: string; code: string; ord: number; }
export interface Caveat { id: string; kind: string; text: string; }
export interface Sym { id: string; name: string; kind: string; norm: string; }
type Rel = { f: string; t: string; p?: any };

const STOP = new Set("a an and are as at be but by for from has have how in into is it its of on or that the this to was will with you your can we our not if then than they them their there here over under each all any some more most do does done use used via per one about after before when what which who why where while so no yes like other same new get set let run see read write open".split(" "));
const stem = (t: string) => { for (const s of ["ing", "es", "ed", "s"]) if (t.endsWith(s) && t.length - s.length >= 3) return t.slice(0, -s.length); return t; };
const toks = (s: string) => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);

export class Engine {
  pack = "";
  sections = new Map<string, Section>();
  code = new Map<string, CodeBlock>();
  caveats = new Map<string, Caveat>();
  symbols = new Map<string, Sym>();
  pageTitle = new Map<string, string>(); // page id -> title
  rels: Record<string, Rel[]> = {};
  private termIdx = new Map<string, Map<string, number>>(); // term -> (sectionId -> weight)
  counts = { nodes: 0, rels: 0 };

  async load(base: string, onProgress?: (p: number, label: string) => void) {
    const manifest = await this.fetchJSON(`${base}/manifest.json`);
    this.pack = manifest.pack;
    const files: string[] = manifest.files;
    let done = 0;
    for (const f of files) {
      const data = await this.fetchJSON(`${base}/${f}`);
      this.ingest(f, data);
      done++;
      onProgress?.(done / files.length, f.replace(/\.json$/, ""));
    }
    this.buildTermIndex();
    this.counts.nodes = this.sections.size + this.code.size + this.caveats.size + this.symbols.size;
    this.counts.rels = Object.values(this.rels).reduce((a, r) => a + r.length, 0);
  }

  private async fetchJSON(url: string) {
    try {
      const cache = await caches.open("stacks-packs-v1");
      let res = await cache.match(url);
      if (!res) { res = await fetch(url); if (res.ok) cache.put(url, res.clone()); }
      return res.json();
    } catch { return (await fetch(url)).json(); }
  }

  private ingest(file: string, data: any[]) {
    if (file === "nodes-Section.json") for (const s of data) this.sections.set(s.id, s);
    else if (file === "nodes-CodeBlock.json") for (const c of data) this.code.set(c.id, c);
    else if (file === "nodes-Caveat.json") for (const k of data) this.caveats.set(k.id, k);
    else if (file === "nodes-Symbol.json") for (const y of data) this.symbols.set(y.norm, y);
    else if (file === "nodes-Page.json") for (const p of data) this.pageTitle.set(p.id, p.title);
    else if (file === "nodes-Term.json") { /* terms are edges */ }
    else if (file.startsWith("rels-")) this.rels[file.slice(5, -5)] = data;
  }

  private sectionSize = new Map<string, number>(); // total HITS weight per section (length proxy)
  private buildTermIndex() {
    for (const h of this.rels["HITS"] || []) {
      let m = this.termIdx.get(h.f);
      if (!m) { m = new Map(); this.termIdx.set(h.f, m); }
      const w = h.p?.w || 1;
      m.set(h.t, (m.get(h.t) || 0) + w);
      this.sectionSize.set(h.t, (this.sectionSize.get(h.t) || 0) + w);
    }
  }

  private out(type: string, id: string) { return (this.rels[type] || []).filter((r) => r.f === id); }
  private inc(type: string, id: string) { return (this.rels[type] || []).filter((r) => r.t === id); }
  private pageOf(sid: string) { return sid.split(":")[0]; }

  find(query: string, k = 8) {
    const terms = [...new Set(toks(query))];
    const qset = new Set(terms);
    const N = Math.max(1, this.sections.size);
    const score = new Map<string, { matched: number; score: number }>();
    for (const t of terms) {
      const m = this.termIdx.get(t);
      if (!m) continue;
      const idf = Math.log(1 + N / m.size); // rare terms weigh more (low doc-freq → high idf)
      for (const [sid, w] of m) {
        const cur = score.get(sid) || { matched: 0, score: 0 };
        cur.matched++; cur.score += w * idf;
        score.set(sid, cur);
      }
    }
    return [...score.entries()]
      .map(([id, v]) => {
        const sec = this.sections.get(id);
        const headTok = toks(sec?.heading || "");
        const overlap = headTok.filter((t) => qset.has(t)).length;
        const concision = overlap / Math.max(headTok.length, 1); // heading IS mostly the query → high
        const sz = Math.sqrt(this.sectionSize.get(id) || 1);     // length normalisation
        const apiPenalty = headTok.length <= 1 ? 0.6 : 1;        // bare API-symbol headings read poorly
        const final = (v.score / sz) * (1 + 2.5 * concision) * apiPenalty;
        return { id, heading: sec?.heading || "", page: this.pageTitle.get(this.pageOf(id)) || "",
                 url: sec?.url || "", matched: v.matched, score: Math.round(final * 100) / 100 };
      })
      .sort((a, b) => b.matched - a.matched || b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, k);
  }

  read(id: string) {
    const s = this.sections.get(id);
    if (!s) return null;
    const code = this.out("HAS_CODE", id).map((r) => this.code.get(r.t)).filter(Boolean);
    const caveats = this.out("HAS_CAVEAT", id).map((r) => this.caveats.get(r.t)).filter(Boolean);
    const next = this.out("NEXT", id)[0]?.t || null;
    const prev = this.inc("NEXT", id)[0]?.f || null;
    return { ...s, code, caveats, next, prev };
  }

  neighbours(id: string, limit = 6): string[] {
    const ids: string[] = [];
    for (const ty of ["LINKS_TO", "NEXT", "SUBSECTION_OF"])
      for (const r of this.out(ty, id)) if (this.sections.has(r.t) && !ids.includes(r.t)) ids.push(r.t);
    for (const r of this.inc("SUBSECTION_OF", id)) if (this.sections.has(r.f) && !ids.includes(r.f)) ids.push(r.f);
    return ids.slice(0, limit);
  }

  graphAround(id: string, limit = 18) {
    const ids = [id, ...this.neighbours(id, limit)];
    for (const n of [...ids]) for (const nn of this.neighbours(n, 3)) if (!ids.includes(nn) && ids.length < limit) ids.push(nn);
    const idset = new Set(ids);
    const nodes = ids.map((sid) => {
      const s = this.sections.get(sid)!;
      const cav = this.out("HAS_CAVEAT", sid).length;
      const sym = this.out("DEFINES", sid)[0];
      return { id: sid, heading: s?.heading || sid, url: s?.url || "#", symbol: sym ? this.symbols.get(sym.t.split(":").slice(1).join(":"))?.name ?? null : null, caveats: cav };
    });
    const edges: { f: string; t: string; ty: string }[] = [];
    for (const sid of idset) for (const ty of ["LINKS_TO", "NEXT", "SUBSECTION_OF"])
      for (const r of this.out(ty, sid)) if (idset.has(r.t)) edges.push({ f: sid, t: r.t, ty });
    return { pack: this.pack, nodes, edges };
  }

  // named recipes for the console
  recipe(name: string) {
    if (name === "deprecated") {
      const out: any[] = [];
      for (const r of this.rels["DEPRECATED_BY"] || []) {
        const uses = this.inc("USES", r.f);
        for (const u of uses.slice(0, 2)) {
          const sec = this.inc("HAS_CODE", u.f)[0];
          if (sec) out.push({ deprecated: this.symNameById(r.f), use_instead: this.symNameById(r.t), url: this.sections.get(sec.f)?.url });
        }
      }
      return out.slice(0, 10);
    }
    if (name === "orphans") {
      const linkedPages = new Set((this.rels["LINKS_TO"] || []).map((r) => this.pageOf(r.t)));
      const out: any[] = [];
      for (const [pid, title] of this.pageTitle) if (!linkedPages.has(pid)) out.push({ title, id: pid });
      return out.slice(0, 10);
    }
    return [];
  }
  private symNameById(id: string) { const norm = id.split(":").slice(1).join(":"); return this.symbols.get(norm)?.name || norm; }

  // Full answer object for the answer card (live). sentence/chips are graph facts.
  buildAnswer(query: string): Answer {
    const t0 = performance.now();
    const hits = this.find(query, 8);
    const topId = hits[0]?.id;
    const sec = topId ? this.read(topId) : null;
    const gnodes: any[] = []; const gedges: any[] = []; const seen = new Set<string>();
    const add = (n: any) => { if (!seen.has(n.id)) { seen.add(n.id); gnodes.push(n); } };
    const pathIds: string[] = []; const pathText: { label: string; rel: string }[] = [];

    if (sec && topId) {
      const pid = this.pageOf(topId);
      add({ id: pid, type: "Page", title: this.pageTitle.get(pid) || "page", readout: "PAGE" });
      add({ id: topId, type: "Section", title: sec.heading, readout: "SEC_" + short(topId), badge: sec.caveats.length ? "warning" : null, url: sec.url || null });
      gedges.push({ f: pid, t: topId, rel: "HAS_SECTION" });
      pathIds.push(topId); pathText.push({ label: sec.heading, rel: "" });

      // caveats — named by the first 8 words of their text (1.5)
      for (const c of sec.caveats.slice(0, 3)) {
        const cid = topId + "#k" + c.id; add({ id: cid, type: "Caveat", title: first8(c.text), badge: c.kind === "deprecated" ? "danger" : "warning", readout: c.kind.toUpperCase() });
        gedges.push({ f: topId, t: cid, rel: "HAS_CAVEAT" });
      }
      // code — named by language + first line (1.5)
      for (const cb of sec.code.slice(0, 2)) { const cbid = cb.id; add({ id: cbid, type: "Code", title: `${cb.lang || "code"}: ${(cb.code || "").split("\n")[0].slice(0, 40)}`, readout: cb.lang || "code" }); gedges.push({ f: topId, t: cbid, rel: "HAS_CODE" }); }
      // defined/mentioned symbols
      for (const r of this.out("DEFINES", topId).slice(0, 3)) { const n = this.symbols.get(r.t.split(":").slice(1).join(":")); if (n) { add({ id: r.t, type: "Symbol", title: n.name, readout: n.kind }); gedges.push({ f: topId, t: r.t, rel: "DEFINES" }); } }
      // linked / next sections (the hop keyword search can't do)
      const nb = this.neighbours(topId, 3);
      for (const nid of nb) { const s = this.sections.get(nid); if (s) { add({ id: nid, type: "Section", title: s.heading, readout: "SEC_" + short(nid), url: (s as any).url || null }); const rel = this.out("LINKS_TO", topId).some((r) => r.t === nid) ? "LINKS_TO" : "NEXT"; gedges.push({ f: topId, t: nid, rel }); } }
      // path: section -> linked section -> its caveat (demonstrates multi-hop)
      const linked = nb[0];
      if (linked) { pathIds.push(linked); pathText.push({ label: this.sections.get(linked)?.heading || "", rel: this.out("LINKS_TO", topId).some((r) => r.t === linked) ? "LINKS_TO" : "NEXT" }); }
      const cav = sec.caveats[0]; if (cav) { const cid = topId + "#k" + cav.id; pathIds.push(cid); pathText.push({ label: cav.text.slice(0, 40), rel: "HAS_CAVEAT" }); }
    }

    const ms = Math.round((performance.now() - t0) * 100) / 100;
    const chips = [
      ...(sec ? [{ id: topId!, type: "Section", label: sec.heading, url: sec.url }] : []),
      ...gnodes.filter((n) => n.type === "Symbol").map((n) => ({ id: n.id, type: "Symbol", label: n.title, url: sec?.url || "#" })),
      ...gnodes.filter((n) => n.type === "Caveat").map((n) => ({ id: n.id, type: "Caveat", label: n.title, url: sec?.url || "#" })),
    ];
    const related = (sec && topId) ? this.neighbours(topId, 4).map((nid) => ({ heading: this.sections.get(nid)?.heading || "", rel: this.out("LINKS_TO", topId).some((r) => r.t === nid) ? "LINKS_TO" : "NEXT" })).filter((r) => r.heading) : [];
    return {
      question: query, sentence: sec?.heading || "No section matches this query.",
      chips, graph: { nodes: gnodes, edges: gedges, path: pathIds }, path: pathText, pathIds,
      cypher: FIND_CYPHER, params: { terms: toks(query).slice(0, 8), k: 8 },
      rows: hits.map((h) => ({ id: h.id, heading: h.heading, page: h.page, matched: (h as any).matched, score: h.score })),
      ms, rowCount: hits.length, hopCount: Math.max(0, pathIds.length - 1),
      excerpt: sec ? excerptOf((sec as any).text) : null, code: sec ? codeOf((sec as any).code) : null,
      caveat: sec ? caveatOf((sec as any).caveats) : null, url: sec?.url || null,
      page: (sec && topId) ? (this.pageTitle.get(this.pageOf(topId)) || null) : null, related,
    };
  }
}

export interface Answer {
  question: string; sentence: string;
  chips: { id: string; type: string; label: string; url: string }[];
  graph: { nodes: any[]; edges: any[]; path: string[] };
  path: { label: string; rel: string }[]; pathIds: string[];
  cypher: string; params: Record<string, any>;
  rows: any[]; ms: number; rowCount: number; hopCount: number;
  // content for the answer card (what the section actually says)
  excerpt?: string | null; code?: { lang: string; code: string } | null;
  caveat?: { kind: string; text: string } | null;
  url?: string | null; page?: string | null;
  related?: { heading: string; rel: string }[];
}
const first8 = (s: string) => { const w = (s || "").trim().split(/\s+/).slice(0, 8).join(" "); return w.length < (s || "").length ? w + "…" : w; };
// content helpers for the answer card — what the section actually says
export const excerptOf = (t?: string | null) => { const s = (t || "").replace(/\s+/g, " ").trim(); if (!s) return null; const cut = s.slice(0, 300); const end = cut.lastIndexOf(". "); return (end > 120 ? cut.slice(0, end + 1) : cut) + (s.length > cut.length ? " …" : ""); };
export const codeOf = (arr?: any[]) => { const c = (arr || []).find((x) => x && x.code); return c ? { lang: c.lang || "", code: String(c.code).split("\n").slice(0, 8).join("\n") } : null; };
export const caveatOf = (arr?: any[]) => { const c = (arr || []).find((x) => x && x.text); return c ? { kind: c.kind || "note", text: String(c.text).replace(/\s+/g, " ").trim().slice(0, 220) } : null; };
const short = (id: string) => { let h = 2166136261; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).toUpperCase().slice(0, 5); };
const FIND_CYPHER = `UNWIND $terms AS t
MATCH (:Term {text:t})-[h:HITS]->(s:Section)<-[:HAS_SECTION]-(p:Page)
RETURN s.id, p.title, s.heading, s.url,
       count(DISTINCT t) AS matched, sum(h.w) AS score
ORDER BY matched DESC, score DESC, s.id LIMIT $k`;
