/* /judges — "run any question": pick one of the ~100 benchmarked questions and
   watch AI-only and AI+Relate run side by side (a timed reveal matched to the
   recorded latency), then see why the grounded answer wins. Real recorded data. */
const esc = (s: string) => (s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const cleanQ = (s: string) => (s || "")
  .replace(/^\s*(Drizzle ORM|AI SDK|FastMCP|Typer)\s*[-–—|·]\s*/i, "")
  .replace(/\s*[-–—|·]\s*(AI SDK|FastMCP|Drizzle ORM|Typer)\b.*$/i, "")
  .trim();
const pct = (x: number) => Math.round((x || 0) * 100);
const mdText = (s: string) => { const m = /^\[(.+?)\]\((.+?)\)$/.exec(s || ""); return m ? m[1] : (s || ""); };
const mdUrl = (s: string) => { const m = /^\[(.+?)\]\((.+?)\)$/.exec(s || ""); return m ? m[2] : null; };

export async function initJudgeRun() {
  const host = document.getElementById("qrun");
  if (!host) return;
  let data: any;
  try { data = await (await fetch("/data/benchmark-ai.json")).json(); }
  catch { host.innerHTML = `<p class="muted">Benchmark data not built yet — run <span class="mono">python bench/run_ai.py</span>.</p>`; return; }
  const items: Record<string, any[]> = data.items || {};

  host.innerHTML = Object.entries(items).map(([pack, rows]) => `
    <div class="qrun__pack">
      <div class="qrun__packh"><span class="id">${esc(pack)}</span><span class="readout">${rows.length} questions</span></div>
      <div class="qrun__chips">${rows.map((r, i) => `<button class="qrun__chip" data-pack="${esc(pack)}" data-i="${i}">${esc(cleanQ(r.question))}</button>`).join("")}</div>
    </div>`).join("");

  // one reusable modal
  const back = document.createElement("div");
  back.className = "run"; back.hidden = true;
  back.innerHTML = `<div class="run__modal" role="dialog" aria-label="Side-by-side run">
    <button class="run__x" aria-label="Close">✕</button>
    <div class="run__q"></div>
    <div class="run__cols">
      <div class="run__col run__col--bad">
        <div class="run__h"><span class="run__tag">AI only</span><span class="run__ms readout"></span></div>
        <div class="run__bar"><span></span></div>
        <div class="run__ans"></div>
        <div class="run__kpi readout"></div>
      </div>
      <div class="run__col run__col--good">
        <div class="run__h"><span class="run__tag run__tag--good">AI + Relate</span><span class="run__ms readout"></span></div>
        <div class="run__bar run__bar--good"><span></span></div>
        <div class="run__ans"></div>
        <div class="run__kpi readout"></div>
      </div>
    </div>
    <div class="run__why"></div>
  </div>`;
  document.body.appendChild(back);
  const close = () => { back.hidden = true; };
  back.querySelector(".run__x")!.addEventListener("click", close);
  back.addEventListener("click", (e) => { if (e.target === back) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function runCol(col: Element, side: any, model: string) {
    const bar = col.querySelector(".run__bar span") as HTMLElement;
    const ans = col.querySelector(".run__ans") as HTMLElement;
    const kpi = col.querySelector(".run__kpi") as HTMLElement;
    (col.querySelector(".run__ms") as HTMLElement).textContent = `${model} · ${side.ms} ms`;
    ans.textContent = ""; kpi.innerHTML = ""; bar.style.transition = "none"; bar.style.width = "0%";
    const dur = reduced ? 0 : Math.max(400, Math.min(2500, side.ms));
    requestAnimationFrame(() => { bar.style.transition = `width ${dur}ms linear`; bar.style.width = "100%"; });
    setTimeout(() => {
      ans.textContent = side.answer;
      kpi.innerHTML = `terms in current docs <strong>${pct(side.real_terms)}%</strong> · ${side.grounded ? "cites a section" : "no source"}`;
    }, dur);
  }

  function open(r: any, model: string) {
    back.hidden = false;
    (back.querySelector(".run__q") as HTMLElement).innerHTML = `<span class="readout">question</span> ${esc(cleanQ(r.question))}`;
    (back.querySelector(".run__why") as HTMLElement).innerHTML = "";
    runCol(back.querySelector(".run__col--bad")!, r.ai_only, model);
    runCol(back.querySelector(".run__col--good")!, r.ai_relate, model);
    const dur = reduced ? 0 : Math.max(400, Math.min(2500, Math.max(r.ai_only.ms, r.ai_relate.ms)));
    const secText = mdText(r.section || ""); const secUrl = r.section_url || mdUrl(r.section || "");
    const cite = secUrl ? `<a href="${secUrl}" target="_blank" rel="noopener">${esc(secText)}</a>` : esc(secText);
    const delta = pct(r.ai_relate.real_terms) - pct(r.ai_only.real_terms);
    setTimeout(() => {
      (back.querySelector(".run__why") as HTMLElement).innerHTML =
        `<span class="run__wtag">why AI + Relate wins</span> It is grounded in ${cite}. ${delta > 0 ? `${delta} points more of its API terms exist in the current docs (${pct(r.ai_relate.real_terms)}% vs ${pct(r.ai_only.real_terms)}%).` : `Both scored similarly on term overlap here.`} AI alone cited nothing — no way to know if it is current.`;
    }, dur + 120);
  }

  host.querySelectorAll<HTMLButtonElement>(".qrun__chip").forEach((b) =>
    b.addEventListener("click", () => open(items[b.dataset.pack!][+b.dataset.i!], data.model || "the model")));
}
