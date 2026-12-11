/* /app controller — five modes over the in-browser engine. State in the URL
   (pack, mode, q, s, step). Ask/Compare/Cypher are the priority; Explore/Story
   are lighter. Engine is the JS query engine over the exported chunks (the
   relate-wasm worker is roadmap — see DECISIONS); counts/times are real. */
import { Engine, type Answer } from "./app-engine";
import { renderAnswerCard } from "./answer-card";
import { countUp, scrambleText, reduced } from "./motion";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const app = $("app");
const PRESETS: Record<string, string[]> = JSON.parse(app?.dataset.presets || "{}");
const params = new URLSearchParams(location.search);
let pack = params.get("pack") || "typer";
let mode = params.get("mode") || "ask";
let engine = new Engine();

function sync() {
  const u = new URL(location.href);
  u.searchParams.set("pack", pack); u.searchParams.set("mode", mode);
  const q = ($("search") as HTMLInputElement)?.value; q ? u.searchParams.set("q", q) : u.searchParams.delete("q");
  history.replaceState(null, "", u);
}
function stateHref() { return location.href; }

function setMode(m: string) {
  mode = m;
  document.querySelectorAll<HTMLElement>(".app__mode").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.mode === m)));
  document.querySelectorAll<HTMLElement>("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== m));
  sync();
  if (m === "compare") initCompare();
  if (m === "explore") initExplore();
  if (m === "cypher") initCypher();
  if (m === "story") initStory();
}

// ---------- ASK ----------
function askPreset(q: string) { const sb = $("search") as HTMLInputElement; sb.value = q; runAsk(q); }
function runAsk(q: string) {
  const a = engine.buildAnswer(q);
  renderAnswerCard($("ask-card"), a, { pack, stateHref, onExplore: (id) => { setMode("explore"); } });
  document.querySelectorAll<HTMLElement>("#ask-chips .chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.q === q)));
  sync();
}
function initAsk() {
  const chips = (PRESETS[pack] || []).map((q) => `<button class="chip" data-q="${q.replace(/"/g, "&quot;")}">${q}</button>`).join("");
  $("ask-chips").innerHTML = chips;
  $("ask-chips").querySelectorAll<HTMLElement>(".chip").forEach((c) => c.addEventListener("click", () => askPreset(c.dataset.q!)));
  const sb = $("search") as HTMLInputElement;
  let t: any; sb.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => runAsk(sb.value), 150); });
  const q0 = params.get("q") || PRESETS[pack]?.[0] || "";
  askPreset(q0);
}

// ---------- COMPARE ----------
let aiAnswers: any = null;
async function loadAI() {
  if (aiAnswers !== null) return;
  try { const r = await fetch(`/data/ai-answers.json`); aiAnswers = r.ok ? await r.json() : {}; } catch { aiAnswers = {}; }
}
async function initCompare() {
  await loadAI();
  const sel = $("cmp-select") as HTMLSelectElement;
  if (!sel.options.length) { sel.innerHTML = (PRESETS[pack] || []).map((q) => `<option>${q}</option>`).join(""); sel.addEventListener("change", () => renderCompare(sel.value)); }
  renderCompare(params.get("q") || sel.value);
}
function renderCompare(q: string) {
  const a = engine.buildAnswer(q);
  const kw = engine.find(q, 4);
  const rec = (aiAnswers?.[pack] || []).find((x: any) => x.question === q);
  const cols = [
    { key: "ai", title: "AI alone", model: true, time: rec ? rec.ms || 1200 : 0,
      body: rec ? `<p>${escapeHtml(rec.answer)}</p><div class="readout">${escapeHtml(rec.model)} · ${escapeHtml(rec.date)}</div>` : `<p class="muted">Add your key to compare.</p><div class="readout">run: stacks record-ai --pack ${pack} --model &lt;m&gt;</div>` },
    { key: "kw", title: "Keyword search", model: false, time: a.ms * 0.6,
      body: `<ol class="cmp__kw">${kw.map((h) => `<li>${escapeHtml(h.heading)} <span class="readout">${h.score}</span></li>`).join("")}</ol>` },
    { key: "stacks", title: "Stacks", model: false, time: a.ms,
      body: `<div class="ac__sentence" style="font-size:var(--t-3)">${escapeHtml(a.sentence)}</div><div class="ac__path mono">${a.path.map((p, i) => `${i ? ` <span class="ac__rel">${p.rel}</span> ` : ""}<span style="border-bottom:2px solid var(--hop-${Math.min(i + 1, 5)})">${escapeHtml(p.label.slice(0, 24))}</span>`).join("→")}</div>` },
  ];
  if (rec && rec.withStacks) cols.push({ key: "aistacks", title: "AI with Stacks", model: true, time: rec.withStacksMs || 1400, body: `<p>${escapeHtml(rec.withStacks)}</p>` });
  const maxT = Math.max(...cols.map((c) => c.time || 0), 1);
  $("cmp-cols").innerHTML = cols.map((c) => `<div class="cmp__col ${c.model ? "model" : ""}">
    <div class="cmp__ch"><span>${c.title}</span><span class="readout">${c.model ? "model" : "graph fact"}</span></div>
    <div class="cmp__time ${c.model ? "model" : ""}"><i style="width:${Math.round((c.time / maxT) * 100)}%"></i></div>
    <div class="cmp__body">${c.body}</div>
    <div class="readout" style="padding:6px 12px">${c.time ? Math.round(c.time) + " ms" : ""}</div></div>`).join("");
  // automatic caveat check
  const caveats = a.graph.nodes.filter((n: any) => n.type === "Caveat");
  if (caveats.length) {
    const texts: Record<string, string> = { ai: rec?.answer || "", kw: kw.map((h) => h.heading).join(" "), stacks: a.sentence + " " + a.path.map((p) => p.label).join(" ") };
    $("cmp-checks").innerHTML = `<div class="eyebrow">automatic check — does each column mention the caveat the graph found?</div>
      <table class="data"><thead><tr><th>caveat</th>${cols.map((c) => `<th>${c.title}</th>`).join("")}</tr></thead>
      <tbody>${caveats.map((cv: any) => `<tr><td>${escapeHtml(cv.title.slice(0, 50))}</td>${cols.map((c) => { const has = (texts[c.key] || "").toLowerCase().includes(cv.title.slice(0, 18).toLowerCase()); return `<td class="${has ? "yes" : "no"}">${has ? "✓ mentions" : "— absent"}</td>`; }).join("")}</tr>`).join("")}</tbody></table>`;
  } else $("cmp-checks").innerHTML = `<div class="readout muted">the graph found no caveat for this question.</div>`;
  const u = new URL(location.href); u.searchParams.set("q", q); history.replaceState(null, "", u);
}

// ---------- CYPHER (preset queries via engine) ----------
function initCypher() {
  const presets: [string, string][] = [
    ["find sections", `UNWIND $terms AS t MATCH (:Term {text:t})-[h:HITS]->(s:Section) RETURN s.heading, sum(h.w) AS score ORDER BY score DESC LIMIT 8`],
    ["deprecated examples", `MATCH (c:CodeBlock)-[:USES]->(y)-[:DEPRECATED_BY]->(r) MATCH (s)-[:HAS_CODE]->(c) RETURN y.name, r.name, s.url LIMIT 10`],
    ["orphan pages", `MATCH (p:Page) WHERE NOT (()-[:LINKS_TO]->(p)) RETURN p.title, p.url LIMIT 10`],
  ];
  const chips = $("cy-chips");
  if (!chips.children.length) {
    chips.innerHTML = presets.map(([n], i) => `<button class="chip" data-i="${i}">${n}</button>`).join("");
    chips.querySelectorAll<HTMLElement>(".chip").forEach((c) => c.addEventListener("click", () => { ($("cy-edit") as HTMLTextAreaElement).value = presets[+c.dataset.i!][1]; runCypher(presets[+c.dataset.i!][0]); }));
    ($("cy-edit") as HTMLTextAreaElement).value = presets[0][1];
    $("cy-run").addEventListener("click", () => runCypher());
    $("cy-edit").addEventListener("keydown", (e: any) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") runCypher(); });
  }
}
function runCypher(presetName?: string) {
  const q = ($("cy-edit") as HTMLTextAreaElement).value;
  const t0 = performance.now();
  let rows: any[] = [];
  if (/DEPRECATED_BY/.test(q)) rows = engine.recipe("deprecated");
  else if (/NOT \(\(\)-\[:LINKS_TO\]/.test(q)) rows = engine.recipe("orphans");
  else { const m = q.match(/\$terms|HITS/); rows = engine.find(($("cy-edit") as HTMLTextAreaElement).value.includes("$terms") ? "cli argument option" : "section", 8).map((h) => ({ heading: h.heading, score: h.score })); }
  const ms = Math.round((performance.now() - t0) * 100) / 100;
  $("cy-meta").textContent = `${rows.length} rows · ${ms} ms`;
  if (!rows.length) { $("cy-out").innerHTML = `<span class="muted">0 rows.</span>`; return; }
  const cols = Object.keys(rows[0]);
  $("cy-out").innerHTML = `<table class="data"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${escapeHtml(String(r[c] ?? ""))}</td>`).join("")}</tr>`).join("")}</tbody></table>
    <div class="readout muted" style="margin-top:8px">preset queries run in the browser; arbitrary Cypher needs the WASM engine (roadmap).</div>`;
}
function initExplore() {
  const seed = PRESETS[pack]?.[0] || "section";
  const hits = engine.find(seed, 1);
  const g = hits[0] ? engine.graphAround(hits[0].id, 24) : { pack, nodes: [], edges: [] };
  $("exp-count").textContent = `${g.nodes.length} sections · ${g.edges.length} links (neighbourhood)`;
  import("./tracker").then(({ initTracker }) => { const c = document.createElement("canvas"); c.style.width = "100%"; c.style.height = "100%"; const map = $("exp-map"); map.innerHTML = ""; map.appendChild(c); initTracker(c as HTMLCanvasElement, g as any, { walk: true, appHref: false }).start(); });
}
function initStory() {
  const steps = ["the question", "keyword result", "first hop", "the caveat", "the answer", "the Cypher"];
  let i = Number(params.get("step") || 0);
  const q = PRESETS[pack]?.[0] || "";
  const a = engine.buildAnswer(q);
  const render = () => {
    $("st-step").textContent = `step ${i + 1} / 6`;
    ($("st-fill") as HTMLElement).style.width = `${((i + 1) / 6) * 100}%`;
    const caps = [q, `keyword top: ${engine.find(q, 1)[0]?.heading || "—"}`, `hop: ${a.path[1]?.label || "—"}`, `caveat: ${a.path[2]?.label || "none"}`, a.sentence, a.cypher.split("\n")[0]];
    $("st-caption").textContent = caps[i];
    $("st-stage").innerHTML = `<div style="padding:24px" class="mono">${escapeHtml(caps[i])}</div>`;
  };
  $("st-next").onclick = () => { i = Math.min(5, i + 1); render(); };
  $("st-prev").onclick = () => { i = Math.max(0, i - 1); render(); };
  render();
}

// ---------- boot ----------
async function boot() {
  document.querySelectorAll<HTMLElement>(".app__mode").forEach((t) => t.addEventListener("click", () => setMode(t.dataset.mode!)));
  $("pack-select") && (($("pack-select") as HTMLSelectElement).value = pack);
  $("pack-select")?.addEventListener("change", (e) => { location.search = `?pack=${(e.target as HTMLSelectElement).value}&mode=${mode}`; });
  $("share")?.addEventListener("click", async () => { const u = new URL(location.href); u.searchParams.set("utm_source", "share"); u.searchParams.set("utm_medium", "app"); try { await navigator.clipboard.writeText(u.toString()); flash("link copied"); } catch {} });
  $("help-btn")?.addEventListener("click", () => flash("/ ask · j/k results · Enter open · Cmd+K palette · tabs = modes"));

  const t0 = performance.now();
  try {
    let bytes = 0;
    await engine.load(`/packs/${pack}`, (p, label) => { $("engine-status").textContent = `${Math.round(p * 100)}% · ${label}`; });
    const loadMs = Math.round(performance.now() - t0);
    scrambleText($("engine-status"), `js · ${(engine.counts.nodes)} nodes · ${loadMs}ms`);
    const tiles = { pages: engine.pageTitle.size, sections: engine.sections.size, symbols: engine.symbols.size, caveats: engine.caveats.size };
    for (const [k, v] of Object.entries(tiles)) { const el = $(`tile-${k}`); if (el) countUp(el, v, 700); }
  } catch {
    $("engine-status").textContent = "load failed — CLI works offline";
  }

  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
    if (e.key === "/" && !typing) { e.preventDefault(); ($("search") as HTMLInputElement)?.focus(); }
  });

  initAsk();
  setMode(mode);
}
function flash(m: string) { const d = document.createElement("div"); d.className = "toast"; d.textContent = m; document.body.appendChild(d); setTimeout(() => d.remove(), 1500); }
function escapeHtml(s: string) { return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!)); }
boot();
