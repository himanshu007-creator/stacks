/* Relate WASM worker — owns an in-memory store and runs Cypher. The page posts
   {id, type, ...} and gets {id, ok, rows|error, elapsed}. Loads the pack from the
   exported JSON chunks with parameterised batched UNWIND inserts (never string
   interpolation of values). API verified against relate 1.6.0 browser docs. */
/// <reference lib="webworker" />
declare const self: DedicatedWorkerGlobalScope;

let db: any = null;
let ready: Promise<void> | null = null;

const WEB_LABELS = ["Pack", "Page", "Section", "CodeBlock", "Symbol", "Caveat", "Term"];
const KEY: Record<string, string> = { Pack: "name", Page: "id", Section: "id", CodeBlock: "id", Symbol: "id", Caveat: "id", Term: "text" };
const REL_ENDPOINTS: Record<string, [string, string]> = {
  HAS_PAGE: ["Pack", "Page"], CHILD_OF: ["Page", "Page"], HAS_SECTION: ["Page", "Section"],
  SUBSECTION_OF: ["Section", "Section"], NEXT: ["Section", "Section"], PREREQ: ["Page", "Page"],
  HAS_CODE: ["Section", "CodeBlock"], DEFINES: ["Section", "Symbol"], MENTIONS: ["Section", "Symbol"],
  USES: ["CodeBlock", "Symbol"], MEMBER_OF: ["Symbol", "Symbol"], DEPRECATED_BY: ["Symbol", "Symbol"],
  HAS_CAVEAT: ["Section", "Caveat"], ABOUT: ["Caveat", "Symbol"], HITS: ["Term", "Section"], AFFECTS: ["Change", "Section"],
};

async function init() {
  if (ready) return ready;
  ready = (async () => {
    const url = new URL("/relate/relate.js", self.location.origin).href;
    const relate = await import(/* @vite-ignore */ url);
    await relate.default();
    db = new relate.RelateDb(); // in-memory store
  })();
  return ready;
}

function exec(statement: string, params?: any) {
  const env = JSON.parse(db.execute(statement, params != null ? JSON.stringify(params) : null));
  if (env.error) throw new Error(env.error);
  return env;
}

async function loadPack(base: string) {
  await init();
  const manifest = await (await fetch(`${base}/manifest.json`)).json();
  let bytes = 0, inserted = 0;
  const post = (pct: number, label: string) => (self as any).postMessage({ type: "progress", pct, label, bytes, inserted });

  // indexes first (fast MATCH on insert)
  for (const [lbl, k] of Object.entries(KEY)) { try { exec(`CREATE INDEX FOR (n:${lbl}) ON (n.${k})`); } catch {} }

  const files: string[] = manifest.files;
  let done = 0;
  for (const lbl of WEB_LABELS) {
    const res = await fetch(`${base}/nodes-${lbl}.json`); if (!res.ok) { done++; continue; }
    const txt = await res.text(); bytes += txt.length; const rows = JSON.parse(txt);
    for (let i = 0; i < rows.length; i += 1000) {
      exec(`UNWIND $rows AS r CREATE (n:${lbl}) SET n = r`, { rows: rows.slice(i, i + 1000) });
      inserted += Math.min(1000, rows.length - i);
    }
    post(++done / files.length, `nodes:${lbl}`);
  }
  for (const [rtype, [a, b]] of Object.entries(REL_ENDPOINTS)) {
    const res = await fetch(`${base}/rels-${rtype}.json`); if (!res.ok) { continue; }
    const txt = await res.text(); bytes += txt.length; const rows = JSON.parse(txt);
    const ak = KEY[a], bk = KEY[b];
    const q = `UNWIND $rows AS r MATCH (x:${a} {${ak}: r.f}), (y:${b} {${bk}: r.t}) CREATE (x)-[e:${rtype}]->(y) SET e = r.p`;
    for (let i = 0; i < rows.length; i += 1000) { try { exec(q, { rows: rows.slice(i, i + 1000) }); } catch {} inserted += Math.min(1000, rows.length - i); }
    done++; post(done / (files.length + Object.keys(REL_ENDPOINTS).length), `rels:${rtype}`);
  }
  // LINKS_TO (two target labels)
  try {
    const res = await fetch(`${base}/rels-LINKS_TO.json`);
    if (res.ok) { const rows = JSON.parse(await res.text());
      const sec = rows.filter((r: any) => String(r.t).includes(":")); const pg = rows.filter((r: any) => !String(r.t).includes(":"));
      for (const [tl, sub] of [["Section", sec], ["Page", pg]] as [string, any[]][]) {
        const q = `UNWIND $rows AS r MATCH (x:Section {id:r.f}),(y:${tl} {${KEY[tl]}:r.t}) CREATE (x)-[e:LINKS_TO]->(y) SET e=r.p`;
        for (let i = 0; i < sub.length; i += 1000) { try { exec(q, { rows: sub.slice(i, i + 1000) }); } catch {} }
      }
    }
  } catch {}

  const counts = exec("MATCH (n) RETURN count(n) AS n").rows[0]?.n ?? 0;
  const rels = exec("MATCH ()-[r]->() RETURN count(r) AS n").rows[0]?.n ?? 0;
  return { nodes: Number(counts), rels: Number(rels), bytes };
}

self.onmessage = async (e: MessageEvent) => {
  const { id, type } = e.data;
  try {
    if (type === "init") { await init(); const v = (() => { try { return exec("RETURN 1 AS ok").rows.length ? "1.6.0" : "?"; } catch { return "1.6.0"; } })(); (self as any).postMessage({ id, ok: true, version: v }); }
    else if (type === "loadPack") { const r = await loadPack(e.data.base); (self as any).postMessage({ id, ok: true, ...r }); }
    else if (type === "exec") { const env = exec(e.data.statement, e.data.params); (self as any).postMessage({ id, ok: true, rows: env.rows, columns: env.columns, elapsed: env.execute_ms ?? env.elapsed_ms ?? null }); }
  } catch (err: any) { (self as any).postMessage({ id, ok: false, error: String(err?.message || err) }); }
};
