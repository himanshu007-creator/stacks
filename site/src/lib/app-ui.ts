/* /app controller: wires the in-browser engine to the three-pane UI.
   State lives in the URL (?pack=&q=&s=). Keyboard: / search, j/k results,
   Enter open, g graph, ? help, Cmd/Ctrl+K palette. */
import { Engine } from "./app-engine";
import { initTracker } from "./tracker";
import { wirePalette, wireCopy } from "./ui";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const engine = new Engine();
let results: ReturnType<Engine["find"]> = [];
let sel = -1;
let current: string | null = null;
let tracker: { start(): void; stop(): void } | null = null;
let graphOn = true;

const params = new URLSearchParams(location.search);
let pack = params.get("pack") || (($("pack-select") as HTMLSelectElement)?.value) || "typer";

function setStatus() {
  $("st-pack").textContent = engine.pack || pack;
  $("st-nodes").textContent = String(engine.counts.nodes);
  $("st-rels").textContent = String(engine.counts.rels);
}
function time<T>(fn: () => T): [T, number] { const t = performance.now(); const r = fn(); return [r, Math.round((performance.now() - t) * 100) / 100]; }

function renderResults() {
  const ol = $("results");
  ol.innerHTML = results.map((r, i) => `
    <li class="app__res" role="option" data-id="${r.id}" aria-selected="${i === sel}">
      <h4>${escapeHtml(r.heading)}</h4>
      <div class="meta">SEC_${shortId(r.id)} · ${escapeHtml(r.page)} · ${r.matched}↦ ${r.score}</div>
    </li>`).join("") || `<li role="presentation" class="muted" style="padding:12px">no sections match.</li>`;
  ol.querySelectorAll<HTMLElement>(".app__res").forEach((li) => li.addEventListener("click", () => open(li.dataset.id!)));
}

function doSearch(q: string) {
  const [res, ms] = time(() => engine.find(q, 12));
  results = res; sel = res.length ? 0 : -1;
  $("st-ms").textContent = ms + "ms";
  renderResults();
}

function open(id: string) {
  const [sec, ms] = time(() => engine.read(id));
  if (!sec) return;
  current = id;
  $("st-ms").textContent = ms + "ms";
  $("reader-empty").hidden = true;
  const el = $("section"); el.hidden = false;
  el.innerHTML = `
    <h2>${escapeHtml(sec.heading)}</h2>
    <a class="url" href="${sec.url}" rel="noopener" target="_blank">${escapeHtml(sec.url)} ↗</a>
    ${sec.text ? `<p class="body">${escapeHtml(sec.text)}</p>` : ""}
    ${sec.caveats.map((c: any) => `<div class="cav ${c.kind}"><strong>${c.kind}</strong> — ${escapeHtml(c.text)}</div>`).join("")}
    ${sec.code.map((c: any) => `<div class="codeblock" data-copy-text="${escapeAttr(c.code)}"><button class="copy" data-copy=".codeblock">copy</button><pre><code>${escapeHtml(c.code)}</code></pre></div>`).join("")}
    <div class="app__nav">
      ${sec.prev ? `<button class="btn" data-open="${sec.prev}">← prev</button>` : "<span></span>"}
      ${sec.next ? `<button class="btn" data-open="${sec.next}">next →</button>` : "<span></span>"}
    </div>`;
  el.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => b.addEventListener("click", () => open(b.dataset.open!)));
  wireCopy(el);
  highlightSelected();
  renderGraph(id);
  syncURL();
}

function renderGraph(id: string) {
  if (!graphOn) return;
  const g = engine.graphAround(id, 18);
  $("graph-label").textContent = `${g.nodes.length} sections around current`;
  tracker?.stop();
  const canvas = $("app-graph") as unknown as HTMLCanvasElement;
  tracker = initTracker(canvas, g, { walk: false });
  tracker.start();
}

function highlightSelected() {
  $("results").querySelectorAll<HTMLElement>(".app__res").forEach((li, i) => li.setAttribute("aria-selected", String(i === sel)));
}

function runRecipe(name: string) {
  const [rows] = time(() => engine.recipe(name));
  const out = $("console-out");
  if (!rows.length) { out.innerHTML = `<span class="muted">no rows for ${name}.</span>`; return; }
  const cols = Object.keys(rows[0]);
  out.innerHTML = `<table class="data"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r: any) => `<tr>${cols.map((c) => `<td>${escapeHtml(String(r[c] ?? ""))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

function syncURL() {
  const u = new URL(location.href);
  u.searchParams.set("pack", pack);
  const q = ($("search") as HTMLInputElement).value; q ? u.searchParams.set("q", q) : u.searchParams.delete("q");
  current ? u.searchParams.set("s", current) : u.searchParams.delete("s");
  history.replaceState(null, "", u);
}

function escapeHtml(s: string) { return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!)); }
function escapeAttr(s: string) { return s.replace(/"/g, "&quot;").replace(/\n/g, "&#10;"); }
function shortId(id: string) { let h = 2166136261; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).toUpperCase().padStart(8, "0").slice(0, 5); }

async function boot() {
  const sb = $("search") as HTMLInputElement;
  $("st-pack").textContent = "loading " + pack + "…";
  try {
    await engine.load(`/packs/${pack}`, (p, label) => { $("st-nodes").textContent = Math.round(p * 100) + "%"; $("st-pack").textContent = label; });
    setStatus();
  } catch (e) {
    $("st-pack").textContent = "load failed";
    $("console-out").innerHTML = `<span class="muted">Could not load the pack in this browser. The CLI works offline: <span class="mono">stacks query ${pack} "…"</span></span>`;
    return;
  }

  // restore state from URL
  const q0 = params.get("q"); if (q0) { sb.value = q0; doSearch(q0); }
  const s0 = params.get("s"); if (s0) open(s0); else if (results[0]) open(results[0].id);
  if (!q0 && !s0) { sb.value = "add a CLI argument"; doSearch(sb.value); if (results[0]) open(results[0].id); }

  let t: any;
  sb.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { doSearch(sb.value); syncURL(); }, 120); });

  $("pack-select")?.addEventListener("change", (e) => { location.search = `?pack=${(e.target as HTMLSelectElement).value}`; });
  $("share").addEventListener("click", async () => {
    const u = new URL(location.href); u.searchParams.set("utm_source", "share"); u.searchParams.set("utm_medium", "app");
    try { await navigator.clipboard.writeText(u.toString()); flash("link copied"); } catch { }
  });
  $("recipes").querySelectorAll<HTMLElement>("[data-recipe]").forEach((b) => b.addEventListener("click", () => runRecipe(b.dataset.recipe!)));
  $("help-btn").addEventListener("click", showHelp);

  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
    if (e.key === "/" && !typing) { e.preventDefault(); sb.focus(); }
    else if (e.key === "Escape") sb.blur();
    else if (!typing && (e.key === "j" || e.key === "k")) {
      e.preventDefault(); sel = Math.max(0, Math.min(results.length - 1, sel + (e.key === "j" ? 1 : -1)));
      highlightSelected(); $("results").querySelectorAll(".app__res")[sel]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && results[sel] && (typing ? e.target === sb : true)) { open(results[sel].id); $("reader").focus(); }
    else if (e.key === "g" && !typing) { graphOn = !graphOn; $("graph-pane").style.display = graphOn ? "" : "none"; if (graphOn && current) renderGraph(current); }
    else if (e.key === "?" && !typing) showHelp();
  });

  wirePalette([
    { label: "Focus search ( / )", run: () => sb.focus() },
    { label: "Toggle graph ( g )", run: () => $("help-btn").click() },
    { label: "Deprecated examples", run: () => runRecipe("deprecated") },
    { label: "Orphan pages", run: () => runRecipe("orphans") },
    { label: "Back to landing", href: "/" },
  ]);
}

function flash(msg: string) {
  const d = document.createElement("div"); d.className = "toast"; d.textContent = msg; document.body.appendChild(d);
  setTimeout(() => d.remove(), 1400);
}
function showHelp() {
  flash("/ search · j/k move · Enter open · g graph · ⌘K palette");
}

boot();
