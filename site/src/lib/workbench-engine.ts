/* Workbench engine: Relate WASM primary (all queries run as Cypher in the worker),
   JS engine as a labelled fallback. find() retrieves candidates with a graph query
   over Term nodes, then re-ranks on the client (IDF + heading concision). */
import { RelateEngine } from "./relate-engine";
import { Engine as JsEngine, type Answer, excerptOf, codeOf, caveatOf } from "./app-engine";

const STOP = new Set("a an and are as at be but by for from has have how in into is it its of on or that the this to was will with you your can we our not if then than they them their there here over under each all any some more most do does done use used via per one about after before when what which who why where while so new get set let see read write open".split(" "));
const stem = (t: string) => { for (const s of ["ing", "es", "ed", "s"]) if (t.endsWith(s) && t.length - s.length >= 3) return t.slice(0, -s.length); return t; };
const toks = (s: string) => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);
const pageOf = (id: string) => id.split(":")[0];
const short = (id: string) => { let h = 2166136261; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).toUpperCase().slice(0, 5); };
const first8 = (s: string) => { const w = (s || "").trim().split(/\s+/).slice(0, 8).join(" "); return w.length < (s || "").length ? w + "…" : w; };

export class Workbench {
  wasm: RelateEngine | null = null;
  js: JsEngine | null = null;
  label = ""; isWasm = false; N = 1;
  counts = { pages: 0, sections: 0, symbols: 0, caveats: 0, nodes: 0, rels: 0 };
  private size = new Map<string, number>(); // total HITS weight per section (length norm)

  async load(base: string, onProgress?: (p: number, label: string, bytes: number) => void) {
    this.size.clear(); // reset ranking index (supports switching packs in place)
    try {
      const t0 = performance.now();
      if (this.wasm) { try { this.wasm.dispose?.(); } catch {} }
      this.wasm = new RelateEngine();
      const v = await this.wasm.init();
      await this.wasm.loadPack(base, onProgress);
      this.isWasm = true;
      this.label = `Relate WASM ${v} · ${Math.round(performance.now() - t0)}ms · ${(this.wasm.counts.bytes / 1e6).toFixed(1)} MB`;
      const c = async (q: string) => Number((await this.wasm!.query(q)).rows[0]?.n ?? 0);
      this.counts = { pages: await c("MATCH (n:Page) RETURN count(n) AS n"), sections: await c("MATCH (n:Section) RETURN count(n) AS n"),
        symbols: await c("MATCH (n:Symbol) RETURN count(n) AS n"), caveats: await c("MATCH (n:Caveat) RETURN count(n) AS n"),
        nodes: this.wasm.counts.nodes, rels: this.wasm.counts.rels };
      this.N = Math.max(1, this.counts.sections);
      // section length index for ranking normalisation (one query)
      const sz = (await this.wasm!.query("MATCH (s:Section)<-[h:HITS]-() RETURN s.id AS id, sum(h.w) AS sz")).rows;
      for (const r of sz) this.size.set(r.id, Number(r.sz) || 1);
    } catch (e) {
      this.wasm = null; this.js = new JsEngine(); await this.js.load(base, onProgress);
      this.isWasm = false; this.label = "fallback, not Relate";
      this.counts = { pages: this.js.pageTitle.size, sections: this.js.sections.size, symbols: this.js.symbols.size, caveats: this.js.caveats.size, nodes: this.js.counts.nodes, rels: this.js.counts.rels };
      this.N = Math.max(1, this.js.sections.size);
    }
  }

  /** Raw Cypher (Cypher mode + user queries). Only the WASM engine runs it. */
  async query(statement: string, params?: any) {
    if (this.wasm) return this.wasm.query(statement, params);
    throw new Error("Cypher needs the Relate WASM engine (this session fell back to the JS index).");
  }

  async find(query: string, k = 8) {
    if (!this.isWasm) return this.js!.find(query, k);
    const terms = [...new Set(toks(query))];
    if (!terms.length) return [];
    const { rows } = await this.wasm!.query(
      `UNWIND $terms AS t MATCH (tm:Term {text:t})-[h:HITS]->(s:Section)<-[:HAS_SECTION]-(p:Page) ` +
      `RETURN t AS term, s.id AS id, s.heading AS heading, s.url AS url, p.title AS page, h.w AS w`, { terms });
    const df = new Map<string, number>();
    for (const r of rows) df.set(r.term, (df.get(r.term) || 0) + 1);
    const agg = new Map<string, { heading: string; url: string; page: string; matched: Set<string>; score: number }>();
    for (const r of rows) {
      const idf = Math.log(1 + this.N / Math.max(1, df.get(r.term) || 1));
      const cur = agg.get(r.id) || { heading: r.heading, url: r.url, page: r.page, matched: new Set(), score: 0 };
      cur.matched.add(r.term); cur.score += Number(r.w) * idf; agg.set(r.id, cur);
    }
    const qset = new Set(terms);
    return [...agg.entries()].map(([id, v]) => {
      const hTok = toks(v.heading); const overlap = hTok.filter((t) => qset.has(t)).length;
      const concision = overlap / Math.max(hTok.length, 1);
      const norm = Math.sqrt(this.size.get(id) || 1); // length normalisation (concise sections win)
      const apiPenalty = hTok.length <= 1 ? 0.6 : 1; // single-token API-symbol headings read poorly as answers
      return { id, heading: v.heading, url: v.url, page: v.page, matched: v.matched.size, score: Math.round((v.score / norm) * (1 + 2.5 * concision) * apiPenalty * 100) / 100 };
    }).sort((a, b) => b.matched - a.matched || b.score - a.score || a.id.localeCompare(b.id)).slice(0, k);
  }

  async buildAnswer(query: string): Promise<Answer> {
    if (!this.isWasm) return this.js!.buildAnswer(query);
    const t0 = performance.now();
    const hits = await this.find(query, 8);
    const topId = hits[0]?.id;
    const gnodes: any[] = []; const gedges: any[] = []; const seen = new Set<string>();
    const add = (n: any) => { if (!seen.has(n.id)) { seen.add(n.id); gnodes.push(n); } };
    const pathIds: string[] = []; const path: { label: string; rel: string }[] = [];
    let sentence = "No section matches this query."; const chips: any[] = [];
    let content: any = {};

    if (topId) {
      const read = (await this.wasm!.query(
        `MATCH (s:Section {id:$id}) OPTIONAL MATCH (s)<-[:HAS_SECTION]-(p:Page) ` +
        `OPTIONAL MATCH (s)-[:HAS_CAVEAT]->(k:Caveat) OPTIONAL MATCH (s)-[:HAS_CODE]->(c:CodeBlock) ` +
        `RETURN s.heading AS heading, s.text AS text, s.url AS url, p.id AS pid, p.title AS ptitle, ` +
        `collect(DISTINCT {kind:k.kind, text:k.text})[..3] AS caveats, collect(DISTINCT {lang:c.lang, code:c.code})[..2] AS code`, { id: topId })).rows[0];
      sentence = read?.heading || sentence;
      const pid = read?.pid || pageOf(topId);
      add({ id: pid, type: "Page", title: read?.ptitle || "page", readout: "PAGE" });
      add({ id: topId, type: "Section", title: read?.heading || "", readout: "SEC_" + short(topId), badge: (read?.caveats || []).length ? "warning" : null, url: read?.url || null });
      gedges.push({ f: pid, t: topId, rel: "HAS_SECTION" });
      pathIds.push(topId); path.push({ label: read?.heading || "", rel: "" });
      chips.push({ id: topId, type: "Section", label: read?.heading || "", url: read?.url || "#" });
      for (const cv of (read?.caveats || [])) { if (!cv.text) continue; const cid = topId + "#k" + short(cv.text); add({ id: cid, type: "Caveat", title: first8(cv.text), badge: cv.kind === "deprecated" ? "danger" : "warning", readout: (cv.kind || "note").toUpperCase() }); gedges.push({ f: topId, t: cid, rel: "HAS_CAVEAT" }); chips.push({ id: cid, type: "Caveat", label: first8(cv.text), url: read?.url || "#" }); }
      for (const cb of (read?.code || [])) { if (!cb.code) continue; const cbid = topId + "#c" + short(cb.code); add({ id: cbid, type: "Code", title: `${cb.lang || "code"}: ${String(cb.code).split("\n")[0].slice(0, 40)}`, readout: cb.lang || "code" }); gedges.push({ f: topId, t: cbid, rel: "HAS_CODE" }); }
      // one hop: linked/next section + its caveat
      const nb = (await this.wasm!.query(`MATCH (s:Section {id:$id})-[e:LINKS_TO|NEXT]->(t:Section) RETURN t.id AS id, t.heading AS h, t.url AS url, type(e) AS rel LIMIT 4`, { id: topId })).rows;
      for (const n of nb) { add({ id: n.id, type: "Section", title: n.h, readout: "SEC_" + short(n.id), url: n.url || null }); gedges.push({ f: topId, t: n.id, rel: n.rel }); }
      if (nb[0]) { pathIds.push(nb[0].id); path.push({ label: nb[0].h, rel: nb[0].rel }); }
      if ((read?.caveats || [])[0]?.text) { const cv = read.caveats[0]; const cid = topId + "#k" + short(cv.text); pathIds.push(cid); path.push({ label: first8(cv.text), rel: "HAS_CAVEAT" }); }
      content = { excerpt: excerptOf(read?.text), code: codeOf(read?.code), caveat: caveatOf(read?.caveats),
        url: read?.url || null, page: read?.ptitle || null, related: nb.map((n: any) => ({ heading: n.h, rel: n.rel })) };
    }
    const ms = Math.round((performance.now() - t0) * 100) / 100;
    return { question: query, sentence, chips, graph: { nodes: gnodes, edges: gedges, path: pathIds }, path, pathIds,
      cypher: FIND_CYPHER, params: { terms: toks(query).slice(0, 8), k: 8 },
      rows: hits.map((h) => ({ id: h.id, heading: h.heading, page: h.page, matched: (h as any).matched, score: h.score })),
      ms, rowCount: hits.length, hopCount: Math.max(0, pathIds.length - 1), ...content };
  }
}
const FIND_CYPHER = `UNWIND $terms AS t
MATCH (tm:Term {text:t})-[h:HITS]->(s:Section)<-[:HAS_SECTION]-(p:Page)
WITH s, p, count(DISTINCT t) AS matched, sum(h.w) AS w
RETURN s.heading, p.title, matched, w  // client re-ranks by IDF + heading concision
ORDER BY matched DESC, w DESC LIMIT $k`;
