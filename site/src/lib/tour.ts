/* A 4-step guided tour: spotlight an element, one line per step. Shown once per
   visitor (localStorage), replayable. Reduced motion → no transitions. Every
   control is labelled text, never icon-only. */
import { reduced } from "./motion";

export interface Step { sel: string; text: string; }

export function runTour(steps: Step[], opts: { key?: string; force?: boolean } = {}) {
  const key = opts.key || "stacks-tour";
  if (!opts.force) { try { if (localStorage.getItem(key)) return; } catch {} }
  let i = 0;
  const back = document.createElement("div");
  back.className = "tour";
  back.innerHTML = `<div class="tour__hole"></div>
    <div class="tour__box" role="dialog" aria-label="Guided tour">
      <div class="tour__step readout"></div>
      <div class="tour__text"></div>
      <div class="tour__ctl"><button class="btn" data-t="skip">Skip</button>
        <span style="flex:1"></span>
        <button class="btn" data-t="prev">Back</button>
        <button class="btn btn--primary" data-t="next">Next</button></div>
    </div>`;
  document.body.appendChild(back);
  const hole = back.querySelector<HTMLElement>(".tour__hole")!;
  const box = back.querySelector<HTMLElement>(".tour__box")!;
  const done = () => { try { localStorage.setItem(key, "1"); } catch {} back.remove(); window.removeEventListener("resize", place); };

  function place() {
    const step = steps[i];
    const el = document.querySelector(step.sel) as HTMLElement | null;
    if (!el) { if (i < steps.length - 1) { i++; place(); } else done(); return; }
    el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
    const r = el.getBoundingClientRect();
    const pad = 6;
    hole.style.cssText = `top:${r.top - pad}px;left:${r.left - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
    back.querySelector(".tour__step")!.textContent = `step ${i + 1} / ${steps.length}`;
    back.querySelector(".tour__text")!.textContent = step.text;
    // place the caption box below the target (or above if no room)
    const below = r.bottom + 160 < innerHeight;
    box.style.top = (below ? r.bottom + 14 : Math.max(12, r.top - 150)) + "px";
    box.style.left = Math.min(Math.max(12, r.left), innerWidth - 340) + "px";
    (back.querySelector('[data-t="prev"]') as HTMLButtonElement).style.visibility = i ? "visible" : "hidden";
    (back.querySelector('[data-t="next"]') as HTMLElement).textContent = i === steps.length - 1 ? "Done" : "Next";
  }
  back.querySelector('[data-t="skip"]')!.addEventListener("click", done);
  back.querySelector('[data-t="prev"]')!.addEventListener("click", () => { if (i) { i--; place(); } });
  back.querySelector('[data-t="next"]')!.addEventListener("click", () => { if (i < steps.length - 1) { i++; place(); } else done(); });
  back.addEventListener("click", (e) => { if (e.target === back) done(); });
  document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { done(); document.removeEventListener("keydown", esc); } });
  window.addEventListener("resize", place);
  place();
}
