/* The one answer card, used on /app and the landing. Renders an Answer object.
   The answer graph is lazy-loaded. No raw JSON in the table; long ids are
   shortened with a tooltip. Zero rows → empty state + the query. */
import type { Answer } from "./app-engine";
import { countUp, onInView, reduced } from "./motion";
import { withUtm } from "./links";

const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const shortId = (id: string) => { const [p, a] = id.split(":"); return a ? `${p.slice(0, 4)}…:${a.slice(0, 14)}` : p.slice(0, 10); };
const chipClass = (t: string) => t === "Caveat" ? "chip chip--warn" : t === "Symbol" ? "chip chip--sym" : "chip";

export interface CardOpts { pack: string; onExplore?: (id: string) => void; stateHref?: () => string; }

export function renderAnswerCard(host: HTMLElement, a: Answer, opts: CardOpts) {
  if (!a.rowCount) {
    host.innerHTML = `<div class="ac ac--empty lframe full">
      <svg class="icn" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="6" width="16" height="13" stroke-dasharray="3 3"/><path d="M8 12h8"/></svg>
      <p>The graph has no path for this.</p>
      <div class="codeblock" data-copy-text="${esc(a.cypher)}"><button class="copy" data-copy=".codeblock">copy</button><pre><code>${esc(a.cypher)}</code></pre></div>
    </div>`;
    wire(host, a, opts); return;
  }
  const rel = (a.related || []).filter((r) => r.heading).slice(0, 4);
  host.innerHTML = `
  <article class="ac lframe full">
    <header class="ac__head">
      <h3 class="ac__sentence ac__title">${esc(a.sentence)}</h3>
      ${(a.page || (a.url && a.url !== "#")) ? `<div class="ac__source readout">${a.page ? `from <span class="id">${esc(a.page)}</span>` : ""}${(a.url && a.url !== "#") ? `${a.page ? " · " : ""}<a href="${esc(withUtm(a.url))}" target="_blank" rel="noopener">open in docs ↗</a>` : ""}</div>` : ""}
    </header>

    ${a.excerpt ? `<p class="ac__excerpt">${esc(a.excerpt)}</p>` : ""}
    ${a.code ? `<div class="ac__codewrap"><div class="ac__codelang readout">${esc(a.code.lang || "code")}</div><pre class="ac__code" tabindex="0"><code>${esc(a.code.code)}</code></pre></div>` : ""}
    ${a.caveat ? `<div class="ac__caveat"><span class="ac__caveattag">⚠ ${esc(a.caveat.kind)}</span><span>${esc(a.caveat.text)}</span></div>` : ""}

    ${rel.length ? `<div class="ac__related"><div class="ac__relhead readout">the agent can walk from here to —</div><ul class="ac__rellist">${rel.map((r) => `<li><span class="ac__relkind">${esc(r.rel.toLowerCase().replace("_", " "))}</span> ${esc(r.heading)}</li>`).join("")}</ul></div>` : ""}

    <div class="ac__graphwrap">
      <div class="ac__graphbar">
        <span class="readout"><span class="id">THE GRAPH</span> · how this section connects · ${a.graph.nodes.length} nodes · ${a.hopCount} hop${a.hopCount === 1 ? "" : "s"}</span>
        <span class="ac__gctl"><button class="btn ac__replay" data-act="replay">▸ replay walk</button><button class="btn ac__fit" data-act="fit">fit</button></span>
      </div>
      <div class="ac__graph" id="ac-graph"></div>
      <div class="ac__legend readout"><span class="lg lg--sec">section</span><span class="lg lg--code">code</span><span class="lg lg--cav">caveat</span><span class="lg lg--sym">symbol</span> · click a node · brighter line = closer hop</div>
    </div>

    <div class="ac__meta readout"><span class="k ac__ms">${a.ms}</span> ms · <span class="k">${a.rowCount}</span> sections matched · <span class="k">${a.hopCount}</span> hops walked</div>

    <details class="ac__cy"><summary>Show Cypher</summary>
      <div class="codeblock" data-copy-text="${esc(a.cypher)}"><button class="copy" data-copy=".codeblock">copy</button><pre><code>${esc(a.cypher)}</code></pre></div>
      <div class="readout">params: <span class="mono">${esc(JSON.stringify(a.params))}</span></div>
    </details>

    <details class="ac__rows"><summary>Rows (${a.rowCount})</summary>
      <table class="data"><thead><tr>${Object.keys(a.rows[0] || {}).map((k) => `<th>${esc(k)}</th>`).join("")}</tr></thead>
      <tbody>${a.rows.map((r) => `<tr>${Object.entries(r).map(([k, v]) => `<td class="${k === "id" ? "mono" : ""}" ${k === "id" ? `title="${esc(String(v))}"` : ""}>${esc(k === "id" ? shortId(String(v)) : String(v))}</td>`).join("")}</tr>`).join("")}</tbody></table>
    </details>

    <div class="ac__actions">
      <button class="btn" data-act="copy-answer">copy answer</button>
      <button class="btn" data-act="copy-link">copy link</button>
      <button class="btn" data-act="json">view JSON</button>
      ${opts.onExplore ? `<button class="btn" data-act="explore">open in Explore</button>` : ""}
    </div>
  </article>`;
  wire(host, a, opts);

  // lazy graph when in view
  const gc = host.querySelector<HTMLElement>("#ac-graph");
  if (gc && a.graph.nodes.length) {
    onInView(gc, async () => {
      const { renderAnswerGraph } = await import("./answer-graph");
      const inst = await renderAnswerGraph(gc, a.graph as any, { onSelect: (n) => sidePanel(host, n, a, opts) });
      host.querySelector('[data-act="replay"]')?.addEventListener("click", () => inst.replay());
      host.querySelector('[data-act="fit"]')?.addEventListener("click", () => inst.fit());
    });
  }
  const msEl = host.querySelector<HTMLElement>(".ac__ms");
  if (msEl) onInView(msEl, () => countUp(msEl, a.ms, 700, (n) => n.toFixed(1)));
}

function sidePanel(host: HTMLElement, n: any, a: Answer, opts: CardOpts) {
  let p = host.querySelector<HTMLElement>(".ac__side");
  if (!p) { p = document.createElement("div"); p.className = "ac__side"; host.querySelector(".ac__graphwrap")?.appendChild(p); }
  p.innerHTML = `<div class="ac__sidehead readout"><span class="id">${esc(n.type)}</span> ${esc(n.readout || "")}<button class="ac__sidex" aria-label="Close">×</button></div>
    <div class="ac__sidetitle">${esc(n.title)}</div>
    ${n.url ? `<a class="ac__sidelink" href="${esc(withUtm(n.url))}" target="_blank" rel="noopener">open in docs ↗</a>` : ""}
    ${opts.onExplore ? `<button class="btn" data-ask="${esc(n.id)}">Ask from here</button>` : ""}`;
  p.querySelector(".ac__sidex")?.addEventListener("click", () => p!.remove());
  p.querySelector("[data-ask]")?.addEventListener("click", () => opts.onExplore?.(n.id));
}

function wire(host: HTMLElement, a: Answer, opts: CardOpts) {
  host.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) => b.addEventListener("click", async () => {
    const box = b.closest("[data-copy-text]"); const txt = box?.getAttribute("data-copy-text") || "";
    try { await navigator.clipboard.writeText(txt); const o = b.textContent; b.textContent = "copied ✓"; setTimeout(() => (b.textContent = o), 1200); } catch {}
  }));
  const act = (name: string, fn: () => void) => host.querySelector(`[data-act="${name}"]`)?.addEventListener("click", fn);
  act("copy-answer", () => copy(`${a.sentence}\n\nsource: ${a.chips[0]?.url || ""}\npath: ${a.path.map((p) => p.label).join(" → ")}`));
  act("copy-link", () => copy(opts.stateHref ? opts.stateHref() : location.href));
  act("json", () => { const w = window.open("", "_blank"); if (w) { w.document.write(`<pre>${esc(JSON.stringify({ sentence: a.sentence, path: a.path, rows: a.rows, cypher: a.cypher, params: a.params }, null, 2))}</pre>`); } });
  act("explore", () => opts.onExplore?.(a.pathIds[0]));
}
function copy(t: string) { navigator.clipboard?.writeText(t).catch(() => {}); }
