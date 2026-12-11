/* Workbench: one search box over the Relate WASM engine. Instant results,
   answer card, Cypher drawer (real Cypher in the worker), Compare control.
   State in the URL (pack, q, s). Fallback to the JS index is labelled. */
import { Workbench } from "./workbench-engine";
import { renderAnswerCard } from "./answer-card";
import { runTour } from "./tour";
import { EXAMPLES } from "../data/copy";
import { playFlow } from "./flow-lottie";
import { runOracle, stripCitations, type Verdict } from "./oracle";
import { getKey, setKey, forgetKey, looksValid } from "./groq-key";
import { TYPES, RELS, relationsFrom, relByName, metaGraph } from "./ontology";

const TOUR = [
  { sel: "#search", text: "Ask — type anything. The agent walks the graph as you type, no click needed." },
  { sel: ".ac__sentence", text: "Answer — the section itself, cleaned, straight from the real pack." },
  { sel: ".ac__graph", text: "The walk — the graph lights the hops keyword search can’t follow. Press Replay." },
  { sel: '[data-tour="cypher"]', text: "Prove it — open Cypher to run your own traversal, or Compare to pit AI vs AI+Relate live." },
];

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const wbEl = $("wb");
const PRESETS: Record<string, string[]> = JSON.parse(wbEl?.dataset.presets || "{}");
// curated 2-3 examples per pack (graph-flavoured); fall back to PRESETS
const exFor = (p: string): string[] => (EXAMPLES[p]?.length ? EXAMPLES[p] : (PRESETS[p] || []).slice(0, 3));
// what we feed the "AI + Relate" arm: the exact section the graph retrieved
function groundingOf(a: any): string {
  const parts = [
    a.sentence ? `SECTION: ${a.sentence}` : "",
    a.page ? `PAGE: ${a.page}` : "",
    a.excerpt ? a.excerpt : "",
    a.code ? `CODE:\n${a.code.code}` : "",
    a.caveat ? `CAVEAT (${a.caveat.kind}): ${a.caveat.text}` : "",
    a.related?.length ? `LINKED SECTIONS: ${a.related.map((r: any) => r.heading).join(", ")}` : "",
    a.url ? `SOURCE: ${a.url}` : "",
  ].filter(Boolean);
  return parts.join("\n");
}
const params = new URLSearchParams(location.search);
let pack = params.get("pack") || "drizzle";
if (pack === "all") pack = "drizzle"; // only committable packs have web chunks (see DECISIONS)
const wb = new Workbench();
let results: any[] = []; let sel = -1;
let currentAnswer: any = null; // the answer the top-bar "AI vs AI+Relate" button compares
let started = false; // false on a fresh /app until the user picks a graph (chooser screen)

// Don't dirty the URL for the auto-run first example on a fresh /app — only once the
// user actually interacts (types, picks a chip/result, switches pack). Keeps /app clean.
let suppressUrl = false;
function sync() { if (suppressUrl) return; const u = new URL(location.href); u.searchParams.set("pack", pack); const q = ($("search") as HTMLInputElement).value; q ? u.searchParams.set("q", q) : u.searchParams.delete("q"); history.replaceState(null, "", u); }
function esc(s: string) { return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!)); }

// full-width "intro" states (chooser / mode-choice / ask-AI) vs the 2-column workbench
function setIntro(on: boolean) { $("wb").querySelector(".wb__grid")?.classList.toggle("intro", on); }

async function search(q: string, opts: { flow?: boolean } = {}) {
  if (!q.trim()) { $("results").innerHTML = ""; renderExamples(); return; }
  setIntro(false);
  results = await wb.find(q, 12); sel = results.length ? 0 : -1;
  renderResults();
  if (results[0]) await openSection(results[0].id, q, { flow: opts.flow });
  else $("answer").innerHTML = `<div class="ac ac--empty lframe full"><p>No section matches “${esc(q)}”.</p></div>`;
  sync();
}

const cleanPg = (p: string) => (p || "")
  .replace(/^(Drizzle ORM|AI SDK|FastMCP|Typer)\s*[-–—|·]\s*/i, "")
  .replace(/\s*[-–—|·]\s*(AI SDK|FastMCP|Drizzle ORM|Typer)\b.*$/i, "").trim();
function renderResults() {
  const maxS = Math.max(1, ...results.map((r: any) => r.score || 0));
  $("results").innerHTML = `<div class="wb__group"><strong>${results.length}</strong> section${results.length === 1 ? "" : "s"} in ${pack}, most relevant first</div>`
    + results.map((r, i) => {
      const pct = Math.max(6, Math.round((r.score / maxS) * 100));
      const pg = cleanPg(r.page);
      return `<li class="wb__res" role="option" data-id="${r.id}" aria-selected="${i === sel}" title="SEC_${shortId(r.id)} · ${r.matched} query term(s) found · relevance score ${r.score}">
        <div class="wb__res-h"><h4>${esc(r.heading)}</h4><span class="wb__res-hits">${r.matched} hit${r.matched === 1 ? "" : "s"}</span></div>
        ${pg ? `<div class="wb__res-pg readout">${esc(pg)}</div>` : ""}
        <div class="wb__res-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
      </li>`;
    }).join("");
  $("results").querySelectorAll<HTMLElement>(".wb__res").forEach((li) => li.addEventListener("click", () => openSection(li.dataset.id!, ($("search") as HTMLInputElement).value, { flow: true })));
}
function highlight() { $("results").querySelectorAll<HTMLElement>(".wb__res").forEach((li, i) => li.setAttribute("aria-selected", String(i === sel))); }

let gen = 0; // guards against stale renders when searches/clicks overlap (the walk adds latency)
async function openSection(id: string, q: string, opts: { flow?: boolean } = {}) {
  setIntro(false);
  const g = ++gen;
  // graph-walk flourish: play the data-flow animation while the graph is queried
  let stop: (() => void) | null = null; const t0 = Date.now();
  if (opts.flow && !reducedMotion) stop = await playFlow($("answer"), "walking the graph…");
  const a = await wb.buildAnswer(q || results.find((r) => r.id === id)?.heading || "");
  if (g !== gen) { stop?.(); return; } // superseded by a newer query — don't clobber #answer
  if (stop) { const wait = 650 - (Date.now() - t0); if (wait > 0) await sleep(wait); if (g !== gen) { stop(); return; } stop(); }
  currentAnswer = a; // for the always-visible "AI vs AI+Relate" top-bar button
  renderAnswerCard($("answer"), a, { pack, stateHref: () => location.href, onExplore: (nid) => openDrawerCypher(a) });
  injectControls(a);
  if (!suppressUrl) { const u = new URL(location.href); u.searchParams.set("s", id); history.replaceState(null, "", u); }
}

function injectControls(a: any) {
  const actions = $("answer").querySelector(".ac__actions"); if (!actions) return;
  const cy = document.createElement("button"); cy.className = "btn"; cy.textContent = "Cypher"; cy.dataset.tour = "cypher";
  cy.addEventListener("click", () => openDrawerCypher(a)); actions.appendChild(cy);
  const cmp = document.createElement("button"); cmp.className = "btn"; cmp.textContent = "Compare";
  cmp.addEventListener("click", () => openCompare(a)); actions.appendChild(cmp);
}

function openDrawer(title: string, html: string) {
  $("drawer-title").textContent = title; $("drawer-body").innerHTML = html;
  $("drawer").hidden = false; $("wb").querySelector(".wb__grid")?.classList.add("drawer-open");
}
function openDrawerCypher(a: any) {
  openDrawer("cypher", `<textarea class="input" id="cy-edit" spellcheck="false" style="min-height:120px;font-family:var(--font-mono)">${esc(a.cypher)}</textarea>
    <div style="display:flex;gap:8px;margin-top:8px"><button class="btn btn--primary" id="cy-run">run ⌘⏎</button><span class="readout" id="cy-meta"></span></div>
    <div class="readout" style="margin-top:6px">params: ${esc(JSON.stringify(a.params))}</div>
    <div id="cy-out" style="margin-top:12px;font-family:var(--font-mono);font-size:var(--t-1)"></div>`);
  const run = async () => {
    const q = ($("cy-edit") as HTMLTextAreaElement).value;
    try { const r = await wb.query(q, a.params); $("cy-meta").textContent = `${r.rows.length} rows · ${r.elapsed ?? "?"} ms`;
      const cols = r.rows.length ? Object.keys(r.rows[0]) : [];
      $("cy-out").innerHTML = r.rows.length ? `<table class="data"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${r.rows.slice(0, 50).map((row: any) => `<tr>${cols.map((c) => `<td>${esc(String(row[c] ?? ""))}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "0 rows";
    } catch (e: any) { $("cy-out").innerHTML = `<span style="color:var(--danger)">${esc(e.message)}</span>`; }
  };
  $("cy-run").addEventListener("click", run);
  $("cy-edit").addEventListener("keydown", (e: any) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run(); });
  run();
}

// recorded real answers: AI from memory vs the same model given the Relate section
let AI_CACHE: Record<string, any[]> | null = null;
async function aiData(): Promise<Record<string, any[]>> {
  if (AI_CACHE) return AI_CACHE;
  try { AI_CACHE = await (await fetch("/data/ai-answers.json")).json(); } catch { AI_CACHE = {}; }
  return AI_CACHE!;
}
function matchAI(list: any[] | undefined, q: string) {
  if (!list) return null; const n = q.trim().toLowerCase();
  return list.find((x) => x.question.toLowerCase() === n)
    || list.find((x) => n.includes(x.question.toLowerCase()) || x.question.toLowerCase().includes(n)) || null;
}
function aiBlock(m: any): string {
  if (!m) return `<div class="readout" style="margin-top:8px">No recorded AI answer for this exact query. Recorded answers cover the preset questions — click a chip below the search box. Record more with <span class="mono">stacks record-ai --pack ${pack}</span>.</div>`;
  const lk = /^\[(.+?)\]\((.+?)\)$/.exec(m.section || "");
  const secText = lk ? lk[1] : (m.section || ""); const secUrl = m.section_url || (lk ? lk[2] : null);
  const cite = secUrl ? `<a href="${secUrl}" target="_blank" rel="noopener">${esc(secText)}</a>` : esc(secText);
  return `<div class="cmpai">
    <div class="cmpai__col cmpai__col--bad"><div class="cmpai__h"><span class="cmpai__tag">AI only</span><span class="readout">from memory · ${m.ai_only.ms} ms · no source</span></div><div class="cmpai__ans">${esc(m.ai_only.answer)}</div><div class="readout cmpai__v cmpai__v--bad">⚠ nothing to cite — no way to know if it is current</div></div>
    <div class="cmpai__col cmpai__col--good"><div class="cmpai__h"><span class="cmpai__tag cmpai__tag--good">AI + Relate</span><span class="readout">grounded · ${m.ai_relate.ms} ms</span></div><div class="cmpai__ans">${esc(m.ai_relate.answer)}</div><div class="readout cmpai__v cmpai__v--good">✓ cites ${cite}</div></div>
  </div><div class="readout" style="margin-top:6px">Same model (${esc(m.model)} via Groq). Relate's own lookup returned that section in ~5 ms with no model call.</div>`;
}

// the "under the hood: keyword vs graph" proof block (shown in both live + recorded paths)
async function proofHtml(a: any): Promise<string> {
  const kw = await wb.find(a.question, 4);
  const caveats = a.graph.nodes.filter((n: any) => n.type === "Caveat");
  const cols = [
    { t: "Keyword search", body: `<ol style="padding-left:18px">${kw.map((h: any) => `<li>${esc(h.heading)} <span class="readout">${h.score}</span></li>`).join("")}</ol>` },
    { t: "Stacks", body: `<strong>${esc(a.sentence)}</strong><div class="ac__path mono" style="margin-top:8px">${a.path.map((p: any, i: number) => `${i ? ` <span class="ac__rel">${p.rel}</span> ` : ""}<span style="border-bottom:2px solid var(--hop-${Math.min(i + 1, 5)})">${esc(p.label.slice(0, 22))}</span>`).join("→")}</div>` },
  ];
  const texts: any = { "Keyword search": kw.map((h: any) => h.heading).join(" "), "Stacks": a.sentence + " " + a.path.map((p: any) => p.label).join(" ") };
  return `<div class="eyebrow" style="margin-top:16px">under the hood: keyword vs graph retrieval</div>${cols.map((c) => `<div class="lframe full" style="margin-top:8px"><div class="readout">${c.t}</div>${c.body}</div>`).join("")}
    ${caveats.length ? `<div class="eyebrow" style="margin-top:12px">automatic check — which retrieval surfaces each caveat</div><table class="data"><thead><tr><th>caveat</th>${cols.map((c) => `<th>${c.t.split(" ")[0]}</th>`).join("")}</tr></thead><tbody>${caveats.map((cv: any) => `<tr><td>${esc(cv.title.slice(0, 40))}</td>${cols.map((c) => { const has = (texts[c.t] || "").toLowerCase().includes(cv.title.slice(0, 16).toLowerCase()); return `<td style="color:${has ? "var(--success)" : "var(--muted)"}">${has ? "✓" : "—"}</td>`; }).join("")}</tr>`).join("")}</tbody></table>` : ""}`;
}

// roomy centered modal for the comparison (replaces the cramped side drawer)
function openModal(bodyHtml: string) {
  let m = document.getElementById("cmpmodal");
  if (!m) {
    m = document.createElement("div"); m.id = "cmpmodal"; m.className = "cmpmodal"; m.hidden = true;
    m.innerHTML = `<div class="cmpmodal__box" role="dialog" aria-modal="true" aria-label="AI vs AI + Relate">
      <div class="cmpmodal__head"><span class="readout cmpmodal__t">⚔ AI vs AI + Relate</span><button class="cmpmodal__x" id="cmp-close" aria-label="Close">×</button></div>
      <div class="cmpmodal__body" id="cmp-body"></div></div>`;
    document.body.appendChild(m);
    m.addEventListener("click", (e) => { if (e.target === m) closeModal(); });
    document.getElementById("cmp-close")!.addEventListener("click", closeModal);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
  }
  (document.getElementById("cmp-body") as HTMLElement).innerHTML = bodyHtml;
  m.hidden = false;
}
function closeModal() { const m = document.getElementById("cmpmodal"); if (m) m.hidden = true; }

async function openCompare(a: any) {
  const proof = await proofHtml(a);
  const key = getKey();
  if (key) { await runLiveCompare(a, key, proof); return; }
  // no key → lead with the CHOICE (run live). Recorded answers + proof are tucked away.
  const m = matchAI((await aiData())[pack], a.question);
  openModal(`<div class="cmp-lead">
      <div class="cmp-lead__h">See the difference, live.</div>
      <p class="cmp-lead__p">Run the same model two ways on <strong>“${esc(a.question)}”</strong> — AI with web search vs AI grounded on this Relate section — then let a judge compare them. Three calls, in your browser, with your own Groq key.</p>
      <div class="cmpai__keyin"><input id="cmp-key" type="password" class="input" placeholder="gsk_… your Groq key" autocomplete="off" spellcheck="false" /><button class="btn btn--primary" id="cmp-keygo">run it live</button></div>
      <div class="readout cmp-lead__note"><a href="https://console.groq.com/keys" target="_blank" rel="noopener">get a free Groq key ↗</a> · it's stored only in this browser</div>
    </div>
    <details class="cmp-fold"><summary>no key? see a recorded example</summary><div class="cmp-fold__in">${aiBlock(m)}</div></details>
    <details class="cmp-fold"><summary>under the hood — keyword vs graph retrieval</summary><div class="cmp-fold__in">${proof}</div></details>`);
  const go = () => { const v = ($("cmp-key") as HTMLInputElement).value.trim(); if (!looksValid(v)) { $("cmp-key").classList.add("input--err"); return; } setKey(v); runLiveCompare(a, v, proof); };
  $("cmp-keygo")?.addEventListener("click", go);
  $("cmp-key")?.addEventListener("keydown", (e: any) => { if (e.key === "Enter") go(); });
}

// run the live 3-call oracle, streaming into the modal
async function runLiveCompare(a: any, key: string, proof: string) {
  openModal(`<div class="readout cmp-q">on: “${esc(a.question)}”</div>
    <div class="cmpai">
      <div class="cmpai__col cmpai__col--bad">
        <div class="cmpai__h"><span class="cmpai__tag">AI + web search</span><span class="readout" id="cmp-web-meta">searching the web…</span></div>
        <div class="cmpai__ans" id="cmp-web-ans"></div>
      </div>
      <div class="cmpai__col cmpai__col--good">
        <div class="cmpai__h"><span class="cmpai__tag cmpai__tag--good">AI + Relate</span><span class="readout" id="cmp-rel-meta">walking the graph…</span></div>
        <div id="cmp-rel-flow" class="cmpai__flow"></div>
        <div class="cmpai__ans" id="cmp-rel-ans"></div>
      </div>
    </div>
    <div id="cmp-verdict" class="cmpai__verdict"></div>
    <div class="cmpai__keyrow readout"><span>Relate grounded in: ${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.sentence)}</a>` : esc(a.sentence)}</span> · <button class="cmpai__forget" id="cmp-forget">forget key</button></div>
    <details class="cmp-fold"><summary>under the hood — keyword vs graph retrieval</summary><div class="cmp-fold__in">${proof}</div></details>`);
  $("cmp-forget")?.addEventListener("click", () => { forgetKey(); openCompare(a); });

  const webAns = $("cmp-web-ans"), webMeta = $("cmp-web-meta");
  const relAns = $("cmp-rel-ans"), relMeta = $("cmp-rel-meta");
  const flowHost = $("cmp-rel-flow");
  let stopFlow: (() => void) | null = null;
  if (!reducedMotion) stopFlow = await playFlow(flowHost, "querying the Relate graph…");
  let webBuf = "", relBuf = "";

  await runOracle(
    { key, question: a.question, relateContext: groundingOf(a) },
    {
      onDelta(arm, d) {
        if (arm === "web") { webBuf += d; webAns.textContent = stripCitations(webBuf); }
        else { if (stopFlow) { stopFlow(); stopFlow = null; } relBuf += d; relAns.textContent = relBuf; }
      },
      onArmDone(arm, full, ms) {
        if (arm === "web") { webAns.textContent = full; webMeta.textContent = `web search · ${(ms / 1000).toFixed(1)}s · cites the open web`; }
        else { if (stopFlow) { stopFlow(); stopFlow = null; } relAns.textContent = full; relMeta.textContent = `grounded · ${(ms / 1000).toFixed(1)}s · cites the current docs`; }
      },
      onArmError(arm, err) {
        const el = arm === "web" ? webAns : relAns; const mt = arm === "web" ? webMeta : relMeta;
        if (arm === "relate" && stopFlow) { stopFlow(); stopFlow = null; }
        el.innerHTML = `<span style="color:var(--danger)">${esc(err)}</span>`; mt.textContent = "failed";
      },
      onVerdictStart() { $("cmp-verdict").innerHTML = `<span class="readout">a third AI call is judging both answers…</span>`; },
      onVerdict(v: Verdict | null, raw, ms) {
        if (!v) { $("cmp-verdict").innerHTML = `<span class="readout">judge unavailable${raw ? ` — ${esc(raw).slice(0, 120)}` : ""}</span>`; return; }
        const win = v.winner === "B" ? "AI + Relate" : v.winner === "A" ? "AI + web search" : "tie";
        const cls = v.winner === "B" ? "cmpai__win--good" : v.winner === "A" ? "cmpai__win--bad" : "";
        $("cmp-verdict").innerHTML = `<div class="cmpai__win ${cls}"><span class="cmpai__wintag">verdict · ${esc(win)}</span> ${esc(v.why)}</div>
          <div class="readout" style="margin-top:4px">web search ${v.a_correct ? "✓ correct" : "✗ off"} · Relate ${v.b_correct ? "✓ correct" : "✗ off"} · judged in ${(ms / 1000).toFixed(1)}s</div>`;
      },
    },
  );
}

function shortId(id: string) { let h = 2166136261; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).toUpperCase().slice(0, 5); }
function flash(m: string) { const d = document.createElement("div"); d.className = "toast"; d.textContent = m; document.body.appendChild(d); setTimeout(() => d.remove(), 1500); }

const sbEl = () => $("search") as HTMLInputElement;
function setActivePack() { $("wb-packs").querySelectorAll<HTMLElement>(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.pack === pack))); }
// persistent example questions under the search box — so users always know what to ask
function renderHints() {
  const host = document.getElementById("hint-chips"); if (!host) return;
  host.innerHTML = exFor(pack).map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("");
  host.querySelectorAll<HTMLElement>(".chip").forEach((c) => c.addEventListener("click", () => { sbEl().value = c.dataset.q!; search(c.dataset.q!, { flow: true }); sbEl().focus(); }));
}
// the empty-state: the current pack's curated examples, rendered into #answer
// (the answer card replaces #answer on search, so we rebuild this each time it's needed)
function renderExamples() {
  const qs = exFor(pack);
  $("answer").innerHTML = `<div class="wb__examples" id="examples">
    <div class="wb__ex-lead"><span class="readout">watch the agent walk the <strong>${esc(pack)}</strong> graph — pick a question</span></div>`
    + `<div class="wb__exchips">${qs.map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div></div>`;
  $("answer").querySelectorAll<HTMLElement>(".wb__exchips .chip").forEach((c) => c.addEventListener("click", () => { sbEl().value = c.dataset.q!; search(c.dataset.q!, { flow: true }); }));
}
let packLoaded = false; // whether the current `pack` is loaded in the engine
// load a pack into the engine (no query run). Skips reload if it's already current+loaded.
async function loadPackInto(np: string): Promise<boolean> {
  if (!np || switchingPack) return false;
  if (np === pack && packLoaded) { setActivePack(); renderHints(); return true; }
  switchingPack = true;
  pack = np; setActivePack(); renderHints();
  AI_CACHE = null; // recorded answers are per-pack
  $("wb-dot").className = "wb__dot"; $("engine-status").textContent = `loading ${pack}…`;
  $("results").innerHTML = `<div class="wb__group">loading <strong>${pack}</strong>…</div>`;
  $("answer").classList.add("wb--loading");
  try {
    await wb.load(`/packs/${pack}`, (p) => { $("engine-status").textContent = `loading ${pack} · ${Math.round(p * 100)}%`; });
    $("engine-status").textContent = wb.label; $("wb-dot").className = "wb__dot " + (wb.isWasm ? "ok" : "fallback");
    packLoaded = true; return true;
  } finally { $("answer").classList.remove("wb--loading"); switchingPack = false; }
}
// switch packs in place (already in the workbench): load + re-run the current query
async function switchPack(np: string) {
  if (np === pack && packLoaded && started) return;
  const ok = await loadPackInto(np); if (!ok) return;
  let q = sbEl().value.trim(); if (!q) q = exFor(pack)[0] || "";
  sbEl().value = q; sync();
  await search(q, { flow: true });
}
let switchingPack = false;

async function boot() {
  $("drawer-x").addEventListener("click", () => { $("drawer").hidden = true; $("wb").querySelector(".wb__grid")?.classList.remove("drawer-open"); });
  $("wb-packs").querySelectorAll<HTMLElement>(".chip").forEach((c) => c.addEventListener("click", () => startPack(c.dataset.pack!)));
  $("share").addEventListener("click", async () => { const u = new URL(location.href); u.searchParams.set("utm_source", "share"); u.searchParams.set("utm_medium", "app"); try { await navigator.clipboard.writeText(u.toString()); flash("link copied"); } catch {} });

  const sb = $("search") as HTMLInputElement;
  let t: any; sb.addEventListener("input", () => { if (!started && sb.value.trim()) started = true; clearTimeout(t); t = setTimeout(() => search(sb.value), 120); });
  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName);
    if (e.key === "/" && !typing) { e.preventDefault(); sb.focus(); }
    else if (e.key === "Escape" && e.target === sb) { sb.value = ""; search(""); }
    else if (!typing && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); sel = Math.max(0, Math.min(results.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1))); highlight(); results[sel] && openSection(results[sel].id, sb.value); }
    else if (e.key === "Enter" && results[sel] && e.target === sb) { openSection(results[sel].id, sb.value); $("answer").focus(); }
  });

  // while the WASM engine loads, cover the space with the instrument loading animation
  renderLoading();
  await wb.load(`/packs/${pack}`, (p) => {
    $("engine-status").textContent = `loading ${Math.round(p * 100)}%`;
    const lc = document.getElementById("load-cap"); if (lc) lc.textContent = `building the Relate graph engine · ${Math.round(p * 100)}%`;
  });
  loadAnim?.destroy?.(); loadAnim = null;
  $("engine-status").textContent = wb.label;
  $("wb-dot").className = "wb__dot " + (wb.isWasm ? "ok" : "fallback");
  packLoaded = true;

  const q0 = params.get("q");
  const hasIntent = params.has("pack") || !!q0; // deep link → go straight in
  if (hasIntent) {
    started = true; setActivePack(); renderHints();
    if (q0) { sb.value = q0; await search(q0, { flow: true }); }
    else { suppressUrl = true; sb.value = exFor(pack)[0] || "mcp"; await search(sb.value, { flow: true }); suppressUrl = false; }
    setTimeout(() => runTour(TOUR), 600); // self-explaining demo, once
  } else {
    // fresh /app → let the user CHOOSE a graph first (no pack pre-selected, nothing auto-run)
    $("engine-status").textContent = wb.label;
    renderChooser();
  }
}

// pick a pack: first time (from the chooser) → load, then ask what to do; later → just switch
async function startPack(p: string) {
  if (!started) {
    started = true;
    await loadPackInto(p);   // load the graph into the engine (no query yet)
    renderModeChoice();      // ask: explore the graph, or ask AI
  } else {
    await switchPack(p);
    setTimeout(() => runTour(TOUR), 600);
  }
}

// after a pack loads: choose what to do with it
function renderModeChoice() {
  setIntro(true);
  const c = (wb as any).counts || {};
  $("results").innerHTML = "";
  $("answer").innerHTML = `<div class="wb__mode">
    <div class="wb__mode-h"><span class="mono"><span class="accent">[</span>${esc(pack)}<span class="accent">]</span></span> graph loaded${c.nodes ? ` <span class="readout">— ${c.nodes} nodes · ${c.rels} relations</span>` : ""}</div>
    <p class="wb__mode-p">What would you like to do?</p>
    <div class="wb__mode-grid">
      <button class="wb__modecard" id="mode-explore">
        <span class="wb__modecard-n"><span class="wb__modecard-k">1</span> Explore the graph</span>
        <span class="wb__modecard-d readout">See the schema &amp; relations, then query them — search sections, walk the hops, run Cypher.</span>
      </button>
      <button class="wb__modecard wb__modecard--alt" id="mode-ai">
        <span class="wb__modecard-n"><span class="wb__modecard-k">2</span> Ask AI</span>
        <span class="wb__modecard-d readout">AI with web search vs AI grounded on this graph — the live showdown.</span>
      </button>
    </div>
  </div>`;
  $("mode-explore")?.addEventListener("click", () => chooseMode("explore"));
  $("mode-ai")?.addEventListener("click", () => chooseMode("ai"));
}

async function chooseMode(mode: "explore" | "ai") {
  if (mode === "explore") await renderOntologyWorkspace(); // ontology diagram + query builder + ask AI
  else renderAiSetup();                                    // key → pick a question → side-by-side + judge
}

// shared Ask-AI markup + wiring (used by the full-page setup and the workspace tab)
function aiSetupHtml(hasKey: boolean, qs: string[], pk: string, tab = false): string {
  return `<div class="wb__ai${tab ? " wb__ai--tab" : ""}">
    <div class="wb__ai-h">Ask AI — see where Relate wins</div>
    <p class="wb__ai-p">Same model, two ways on your question: <strong>AI with web search</strong> vs <strong>AI grounded on the ${esc(pk)} graph</strong>. Then a third call judges which is better.</p>
    ${hasKey
      ? `<div class="readout wb__ai-haskey">✓ Groq key saved in this browser · <button class="cmpai__forget" id="ai-forget">forget key</button></div>`
      : `<div class="wb__ai-key">
          <div class="cmpai__keyin"><input id="ai-key" type="password" class="input" placeholder="gsk_… your Groq key" autocomplete="off" spellcheck="false" /><button class="btn btn--primary" id="ai-keygo">save key</button></div>
          <div class="readout"><a href="https://console.groq.com/keys" target="_blank" rel="noopener">get a free Groq key ↗</a> · stored only in this browser, used to call Groq directly</div>
        </div>`}
    <div class="wb__ai-qs">
      <div class="readout wb__ai-qlead">${hasKey ? "pick a question to run the showdown" : "then pick a question"}</div>
      <div class="wb__ai-qgrid">${qs.map((q) => `<button class="wb__aiq" data-q="${esc(q)}"><span class="wb__aiq-q">${esc(q)}</span><span class="wb__aiq-go readout">compare →</span></button>`).join("")}</div>
    </div>
  </div>`;
}
function wireAiControls(reRender: () => void) {
  const saveKey = (): boolean => { const v = ($("ai-key") as HTMLInputElement)?.value.trim() || ""; if (!looksValid(v)) { $("ai-key")?.classList.add("input--err"); return false; } setKey(v); return true; };
  $("ai-keygo")?.addEventListener("click", () => { if (saveKey()) reRender(); });
  $("ai-key")?.addEventListener("keydown", (e: any) => { if (e.key === "Enter" && saveKey()) reRender(); });
  $("ai-forget")?.addEventListener("click", () => { forgetKey(); reRender(); });
  document.querySelectorAll<HTMLElement>(".wb__aiq").forEach((b) => b.addEventListener("click", async () => {
    if (!getKey()) { $("ai-key")?.focus(); flash("paste your Groq key first"); return; }
    const q = b.dataset.q!; sbEl().value = q;
    const a = await wb.buildAnswer(q); currentAnswer = a;
    openCompare(a);
  }));
}
// Ask-AI setup (full page, from the mode choice)
function renderAiSetup() {
  setIntro(true);
  $("results").innerHTML = "";
  $("answer").innerHTML = aiSetupHtml(!!getKey(), exFor(pack), pack, false);
  wireAiControls(renderAiSetup);
}

// ───────── Ontology workspace (Explore): meta-graph diagram · query builder · ask AI ─────────
let ontoGV: { cy: any; fit: () => void; destroy: () => void } | null = null;
let ontoCounts: Record<string, number> = {};
let ontoRelCounts: Record<string, number> = {};
const fmtN = (n: number) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n || 0));
const TITLE_PROP: Record<string, string> = { Section: "heading", Page: "title", Symbol: "name", Caveat: "text", CodeBlock: "lang", Term: "text", Pack: "name", Change: "id" };
const KEY_PROP: Record<string, string> = { Term: "text", Pack: "name" };
const instNode = (lbl: string, id: any, h: any, n: any, x: any) => ({ id: String(id), type: (TYPES as any)[lbl] ? lbl : "Section", title: String(h || n || x || id || "").slice(0, 40) });

async function renderOntologyWorkspace() {
  setIntro(true);
  $("results").innerHTML = "";
  ontoCounts = {}; ontoRelCounts = {};
  if ((wb as any).isWasm) {
    try { for (const r of (await wb.query("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n ORDER BY n DESC")).rows) ontoCounts[r.label] = r.n; } catch { /* fallback */ }
    try { for (const r of (await wb.query("MATCH ()-[r]->() RETURN type(r) AS rel, count(*) AS n ORDER BY n DESC")).rows) ontoRelCounts[r.rel] = r.n; } catch { /* fallback */ }
  }
  const c = (wb as any).counts || {};
  if (!Object.keys(ontoCounts).length) ontoCounts = { Section: c.sections || 0, Page: c.pages || 0, Symbol: c.symbols || 0, Caveat: c.caveats || 0 };

  $("answer").innerHTML = `<div class="wb__ws">
    <div class="wb__ws-top">
      <div class="wb__ws-title mono"><span class="accent">[</span>${esc(pack)}<span class="accent">]</span> ontology</div>
      <div class="wb__ws-tabs" role="tablist" aria-label="Explore mode">
        <button class="wb__tab active" data-tab="onto" role="tab">◉ Ontology</button>
        <button class="wb__tab" data-tab="query" role="tab">⧉ Query</button>
        <button class="wb__tab" data-tab="ai" role="tab">⚔ Ask AI</button>
      </div>
    </div>
    <div class="wb__ws-body">
      <div class="wb__ws-main" id="ws-main"></div>
      <aside class="wb__ws-panel" id="onto-panel"><div class="readout wb__panel-empty">click a type to see its members &amp; links</div></aside>
    </div>
  </div>`;
  $("answer").querySelectorAll<HTMLElement>(".wb__tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab!)));
  switchTab("onto");
  setTimeout(() => runTour(TOUR), 600);
}

function switchTab(tab: string) {
  $("answer").querySelectorAll<HTMLElement>(".wb__tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
  ontoGV?.destroy?.(); ontoGV = null;
  const panel = document.getElementById("onto-panel");
  if (tab === "ai") { if (panel) panel.hidden = true; renderAiTab(); return; }
  if (panel) { panel.hidden = false; panel.innerHTML = `<div class="readout wb__panel-empty">click a ${tab === "query" ? "result" : "type"} to inspect</div>`; }
  if (tab === "query") renderQueryTab();
  else renderOntologyTab();
}

// ── Ontology tab: the meta-graph (types + link types) ──
async function renderOntologyTab() {
  const main = $("ws-main");
  main.innerHTML = `<div class="wb__onto-graph" id="onto-graph"></div>
    <div class="readout wb__onto-cap" id="onto-cap">types and how they link · hover to focus · click a type for its members · double-click to expand instances</div>`;
  const g = metaGraph(ontoCounts, ontoRelCounts);
  try {
    const { renderGraphView } = await import("./graph-view");
    ontoGV = await renderGraphView($("onto-graph"), g, { layout: "concentric", onSelect: (n) => showTypeDetail(n.id), onExpand: (n) => loadTypeInstances(n.id) });
  } catch { const cap = document.getElementById("onto-cap"); if (cap) cap.textContent = "graph view unavailable"; }
}

async function showTypeDetail(type: string) {
  const panel = document.getElementById("onto-panel"); if (!panel) return;
  const meta = (TYPES as any)[type]; if (!meta) return;
  const outRels = relationsFrom(type);
  const inRels = RELS.filter((r) => r.to.includes(type));
  panel.innerHTML = `<div class="wb__pd">
    <div class="wb__pd-h"><span class="wb__pd-dot" style="background:${meta.color}"></span>${esc(type)} <span class="readout">${fmtN(ontoCounts[type] || 0)}</span></div>
    <p class="wb__pd-desc muted">${esc(meta.desc)}</p>
    <div class="eyebrow">links out — click to query</div>
    <div class="wb__pd-rels">${outRels.length ? outRels.map((r) => `<button class="wb__pd-rel" data-from="${type}" data-rel="${r.rel}">${esc(type)} <span class="accent">${esc(r.label)}</span> ${esc(r.to.join(" | "))}</button>`).join("") : `<span class="readout">—</span>`}</div>
    ${inRels.length ? `<div class="eyebrow" style="margin-top:12px">links in</div><div class="wb__pd-rels">${inRels.map((r) => `<span class="wb__pd-relin readout">${esc(r.from)} <span class="accent">${esc(r.label)}</span> ${esc(type)}</span>`).join("")}</div>` : ""}
    <div class="eyebrow" style="margin-top:12px">members</div>
    <div class="wb__pd-members" id="pd-members"><span class="readout">loading…</span></div>
    <div class="wb__pd-cta"><button class="btn" id="pd-expand">expand in graph ▸</button></div>
  </div>`;
  panel.querySelectorAll<HTMLElement>(".wb__pd-rel").forEach((b) => b.addEventListener("click", () => { switchTab("query"); setTimeout(() => prefillBuilder(b.dataset.from!, b.dataset.rel!), 40); }));
  document.getElementById("pd-expand")?.addEventListener("click", () => loadTypeInstances(type));
  const key = KEY_PROP[type] || "id"; const tp = TITLE_PROP[type] || "id";
  try {
    const rows = (await wb.query(`MATCH (n:${type}) RETURN n.${key} AS id, n.${tp} AS title LIMIT 40`)).rows;
    const host = document.getElementById("pd-members"); if (!host) return;
    host.innerHTML = rows.length ? rows.map((r: any) => `<button class="wb__pd-member" data-id="${esc(String(r.id))}" data-t="${esc(String(r.title || r.id))}">${esc(String(r.title || r.id).slice(0, 64))}</button>`).join("") : `<span class="readout">none</span>`;
    host.querySelectorAll<HTMLElement>(".wb__pd-member").forEach((b) => b.addEventListener("click", () => { if (type === "Section") { sbEl().value = b.dataset.t!; openSection(b.dataset.id!, b.dataset.t!, { flow: true }); } else flash(`${type}: ${b.dataset.t}`); }));
  } catch { const host = document.getElementById("pd-members"); if (host) host.innerHTML = `<span class="readout">couldn't load</span>`; }
}

// double-click a type (or Expand) → its instance subgraph in the canvas
async function loadTypeInstances(type: string) {
  const host = document.getElementById("onto-graph"); if (!host) return;
  const cap = document.getElementById("onto-cap"); if (cap) cap.textContent = `loading ${type} instances…`;
  let rows: any[] = [];
  try {
    rows = (await wb.query(`MATCH (n:${type})-[r]-(m) RETURN n.id AS fid, n.heading AS fh, n.name AS fn, n.text AS fx, labels(n)[0] AS fl, m.id AS tid, m.heading AS mh, m.name AS mn, m.text AS mx, labels(m)[0] AS ml, type(r) AS rel LIMIT 60`)).rows;
  } catch { if (cap) cap.textContent = `couldn't load ${type}`; return; }
  const nmap = new Map<string, any>(); const edges: any[] = [];
  for (const r of rows) {
    if (!nmap.has(r.fid)) nmap.set(r.fid, instNode(r.fl, r.fid, r.fh, r.fn, r.fx));
    if (!nmap.has(r.tid)) nmap.set(r.tid, instNode(r.ml, r.tid, r.mh, r.mn, r.mx));
    edges.push({ f: r.fid, t: r.tid, rel: r.rel });
  }
  const g = { nodes: [...nmap.values()], edges };
  if (!g.nodes.length) { if (cap) cap.textContent = `no ${type} relations`; return; }
  if (cap) cap.textContent = `${g.nodes.length} ${type} instances · ${g.edges.length} links · click a section to walk it · ⤢ fits`;
  ontoGV?.destroy?.();
  try {
    const { renderGraphView } = await import("./graph-view");
    ontoGV = await renderGraphView(host, g, { layout: "cose", onSelect: (n) => { if (n.type === "Section") { sbEl().value = n.title; openSection(n.id, n.title, { flow: true }); } else flash(`${n.type}: ${n.title}`); } });
  } catch { if (cap) cap.textContent = "graph view unavailable"; }
}

// ── Query tab: the Canva-easy, ontology-aware visual query builder ──
let qbFrom = "Section";
let qbSteps: { rel: string; to: string }[] = [{ rel: "HAS_CAVEAT", to: "Caveat" }];
function prefillBuilder(from: string, rel: string) { qbFrom = from; const r = relByName(rel); qbSteps = [{ rel, to: r?.to[0] || "Section" }]; renderQueryTab(); }

function renderQueryTab() {
  const main = $("ws-main");
  main.innerHTML = `<div class="wb__qb" id="ws-builder"></div>
    <div class="wb__onto-graph wb__onto-graph--q" id="onto-graph"></div>
    <div class="readout wb__onto-cap" id="onto-cap">build a query above, then Run · the result graph appears here</div>`;
  renderBuilderBar();
}

function renderBuilderBar() {
  const host = document.getElementById("ws-builder"); if (!host) return;
  // ensure steps are valid for the current chain
  let cur = qbFrom;
  qbSteps = qbSteps.map((s) => {
    const rels = relationsFrom(cur); const r = rels.find((x) => x.rel === s.rel) || rels[0];
    const step = r ? { rel: r.rel, to: s.to && r.to.includes(s.to) ? s.to : r.to[0] } : s;
    cur = step.to; return step;
  });
  const typeOpts = (sel: string) => Object.keys(TYPES).map((t) => `<option value="${t}"${t === sel ? " selected" : ""}>${t}</option>`).join("");
  let chainType = qbFrom;
  const pills = [`<span class="wb__qb-lead">Find</span><select class="wb__qb-sel" data-k="from">${typeOpts(qbFrom)}</select>`];
  qbSteps.forEach((s, i) => {
    const rels = relationsFrom(chainType);
    pills.push(`<span class="wb__qb-arrow">—</span>`);
    pills.push(`<select class="wb__qb-sel wb__qb-rel" data-i="${i}">${rels.map((r) => `<option value="${r.rel}"${r.rel === s.rel ? " selected" : ""}>${r.label}</option>`).join("")}</select>`);
    pills.push(`<span class="wb__qb-arrow">→</span><span class="wb__qb-to">${esc(s.to)}</span>`);
    chainType = s.to;
  });
  const canChain = relationsFrom(chainType).length > 0 && qbSteps.length < 3;
  host.innerHTML = `<div class="wb__qb-row">${pills.join(" ")}
      ${canChain ? `<button class="wb__qb-add" id="qb-add">+ and then</button>` : ""}
      <button class="btn btn--primary wb__qb-run" id="qb-run">Run ▸</button></div>
    <div class="wb__qb-cy mono readout" id="qb-cy">${esc(buildCypher())}</div>`;
  (host.querySelector('[data-k="from"]') as HTMLSelectElement)?.addEventListener("change", (e) => { qbFrom = (e.target as HTMLSelectElement).value; qbSteps = qbSteps.slice(0, 1); renderBuilderBar(); });
  host.querySelectorAll<HTMLSelectElement>(".wb__qb-rel").forEach((sel) => sel.addEventListener("change", (e) => { const i = +sel.dataset.i!; const rel = (e.target as HTMLSelectElement).value; const r = relByName(rel)!; qbSteps[i] = { rel, to: r.to[0] }; qbSteps = qbSteps.slice(0, i + 1); renderBuilderBar(); }));
  document.getElementById("qb-add")?.addEventListener("click", () => { const last = qbSteps[qbSteps.length - 1]?.to || qbFrom; const r = relationsFrom(last)[0]; if (r) { qbSteps.push({ rel: r.rel, to: r.to[0] }); renderBuilderBar(); } });
  document.getElementById("qb-run")?.addEventListener("click", runBuilderQuery);
}

function buildCypher(): string {
  let pat = `(a0:${qbFrom})`;
  qbSteps.forEach((s, i) => { pat += `-[:${s.rel}]->(a${i + 1}:${s.to})`; });
  const n = qbSteps.length;
  const ret = Array.from({ length: n + 1 }, (_, i) => `a${i}.id AS a${i}_id, labels(a${i})[0] AS a${i}_l, a${i}.heading AS a${i}_h, a${i}.name AS a${i}_n, a${i}.text AS a${i}_x`).join(", ");
  return `MATCH ${pat}\nRETURN ${ret} LIMIT 50`;
}

async function runBuilderQuery() {
  const cap = document.getElementById("onto-cap"); const panel = document.getElementById("onto-panel");
  if (cap) cap.textContent = "running…";
  let rows: any[] = [];
  try { rows = (await wb.query(buildCypher())).rows; }
  catch (e: any) { if (cap) cap.innerHTML = `<span style="color:var(--danger)">${esc(String(e?.message || e))}</span>`; return; }
  const n = qbSteps.length;
  const nmap = new Map<string, any>(); const edges: any[] = [];
  for (const r of rows) {
    for (let i = 0; i <= n; i++) {
      const id = r[`a${i}_id`]; if (id == null) continue;
      if (!nmap.has(id)) nmap.set(id, instNode(r[`a${i}_l`], id, r[`a${i}_h`], r[`a${i}_n`], r[`a${i}_x`]));
      if (i > 0 && r[`a${i - 1}_id`] != null) edges.push({ f: r[`a${i - 1}_id`], t: id, rel: qbSteps[i - 1].rel });
    }
  }
  const g = { nodes: [...nmap.values()], edges };
  if (cap) cap.textContent = `${rows.length} matches · ${g.nodes.length} nodes · ${g.edges.length} links · ⤢ fits · "edit in Cypher" below`;
  // readable per-match chain lines in the panel (no wide table → no overflow)
  if (panel) {
    panel.hidden = false;
    const chain = [qbFrom, ...qbSteps.map((s) => s.to)];
    const cell = (r: any, i: number) => { const v = String(r[`a${i}_h`] || r[`a${i}_n`] || r[`a${i}_x`] || r[`a${i}_id`] || "—"); return (v.includes(":") && !r[`a${i}_h`] && !r[`a${i}_n`] ? v.split(":").slice(1).join("/") : v).slice(0, 44); };
    panel.innerHTML = `<div class="wb__pd">
      <div class="eyebrow">${rows.length} result${rows.length === 1 ? "" : "s"}</div>
      <div class="wb__qb-chain readout">${chain.map((t) => esc(t)).join(" <span class=\"accent\">→</span> ")}</div>
      <div class="wb__qb-results">${rows.slice(0, 40).map((r: any) => `<div class="wb__qb-res">${Array.from({ length: n + 1 }, (_, i) => `<span class="wb__qb-cell">${esc(cell(r, i))}</span>`).join(`<span class="wb__qb-sep">→</span>`)}</div>`).join("")}</div>
      <div class="wb__pd-cta"><button class="btn" id="qb-edit">edit in Cypher ▸</button></div></div>`;
    document.getElementById("qb-edit")?.addEventListener("click", () => openDrawerCypher({ cypher: buildCypher(), params: {} }));
  }
  ontoGV?.destroy?.();
  if (!g.nodes.length) return;
  try { const { renderGraphView } = await import("./graph-view"); ontoGV = await renderGraphView($("onto-graph"), g, { layout: "cose", onSelect: (nd) => { if (nd.type === "Section") { sbEl().value = nd.title; openSection(nd.id, nd.title, { flow: true }); } else flash(`${nd.type}: ${nd.title}`); } }); } catch { /* keep table */ }
}

// ── Ask-AI tab (reuses the oracle flow, rendered into the workspace) ──
function renderAiTab() {
  const main = $("ws-main"); if (!main) return;
  const hasKey = !!getKey(); const qs = exFor(pack);
  main.innerHTML = aiSetupHtml(hasKey, qs, pack, true);
  wireAiControls(renderAiTab);
}

// Palantir-style loading instrument while the WASM engine + pack load
let loadAnim: any = null;
async function renderLoading() {
  setIntro(true);
  $("results").innerHTML = "";
  $("answer").innerHTML = `<div class="wb__loading">
    <div class="wb__loading-viz" id="load-viz"></div>
    <div class="wb__loading-cap readout" id="load-cap">booting the Relate graph engine…</div>
  </div>`;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { const lv = $("load-viz"); if (lv) lv.innerHTML = `<div class="readout" style="color:var(--accent)">▸▸▸ loading</div>`; return; }
  try {
    const { DotLottie } = await import("https://esm.sh/@lottiefiles/dotlottie-web@0.33.0");
    const host = document.getElementById("load-viz"); if (!host) return;
    const c = document.createElement("canvas"); c.style.width = "100%"; c.style.height = "100%"; c.style.display = "block";
    host.appendChild(c);
    const dl = new DotLottie({ canvas: c, src: "/lottie/hero-instrument.json", autoplay: true, loop: true });
    const resize = () => { try { dl.resize(); } catch { /* noop */ } };
    dl.addEventListener("load", resize); setTimeout(resize, 200);
    loadAnim = dl;
  } catch { /* leave caption */ }
}

// fresh-load chooser: pick a docs graph, then ask or run the AI showdown
function renderChooser() {
  setIntro(true);
  const packs = Array.from($("wb-packs").querySelectorAll<HTMLElement>(".chip")).map((c) => c.dataset.pack!);
  $("answer").innerHTML = `<div class="wb__chooser">
    <div class="wb__chooser-h">Choose a docs graph to explore</div>
    <p class="wb__chooser-p">Pick a library below. Then ask a question and watch the agent <strong>walk its graph</strong> — or hit <strong>⚔ AI vs AI+Relate</strong> to run the live showdown.</p>
    <div class="wb__chooser-grid">${packs.map((p) => `<button class="wb__packcard" data-pack="${esc(p)}">
      <span class="wb__packcard-n mono"><span class="accent">[</span>${esc(p)}<span class="accent">]</span></span>
      <span class="wb__packcard-q readout">e.g. ${esc(exFor(p)[0] || "")}</span></button>`).join("")}</div>
  </div>`;
  $("answer").querySelectorAll<HTMLElement>(".wb__packcard").forEach((b) => b.addEventListener("click", () => startPack(b.dataset.pack!)));
}
boot();
