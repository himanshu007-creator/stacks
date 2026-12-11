/* The only motion in the site. Three functions: show a path, confirm an action,
   show a load. Transform + opacity only. Reduced motion → final state, no loop.
   Durations: 90 hover · 160 tabs · 240 panels · 500 per hop. (Web Animations API;
   no runtime dep — see DECISIONS.) */

export const reduced = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export const D = { hover: 90, tab: 160, panel: 240, hop: 500 } as const;
const EASE = "cubic-bezier(0.2,0.6,0.2,1)";
const EASE_OUT = "cubic-bezier(0.16,1,0.3,1)";

/** Run `fn` once, when `el` first scrolls into view. */
export function onInView(el: Element, fn: () => void, threshold = 0.2) {
  if (reduced()) { fn(); return; }
  const io = new IntersectionObserver((ents) => {
    for (const e of ents) if (e.isIntersecting) { io.disconnect(); fn(); }
  }, { threshold });
  io.observe(el);
}

/** Brackets draw, then content fades up. */
export function enterFrame(el: HTMLElement, delay = 0) {
  if (reduced()) return;
  el.animate(
    [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
    { duration: D.panel, delay, easing: EASE_OUT, fill: "backwards" },
  );
}

/** Readout scrambles then settles on `value`. Writes into `el.textContent`. */
const GLYPHS = "ABCDEF0123456789:·xy";
export function scrambleText(el: HTMLElement, value: string, ms = 420) {
  if (reduced()) { el.textContent = value; return; }
  const n = value.length; const start = performance.now();
  const tick = (t: number) => {
    const p = Math.min(1, (t - start) / ms);
    const shown = Math.floor(n * p);
    let out = "";
    for (let i = 0; i < n; i++) out += i < shown ? value[i] : GLYPHS[(i * 7 + Math.floor(p * 97)) % GLYPHS.length];
    el.textContent = out;
    if (p < 1) requestAnimationFrame(tick); else el.textContent = value;
  };
  requestAnimationFrame(tick);
}

/** Count a number up to `value`. `fmt` formats each frame. */
export function countUp(el: HTMLElement, value: number, ms = 900, fmt = (n: number) => String(Math.round(n))) {
  if (reduced()) { el.textContent = fmt(value); return; }
  const start = performance.now();
  const tick = (t: number) => {
    const p = Math.min(1, (t - start) / ms);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(value * eased);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Draw an SVG <path>/<line> by animating stroke-dashoffset. */
export function drawLine(path: SVGGeometryElement, ms = D.hop, delay = 0) {
  const len = path.getTotalLength();
  path.style.strokeDasharray = String(len);
  if (reduced()) { path.style.strokeDashoffset = "0"; return; }
  path.style.strokeDashoffset = String(len);
  path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
    { duration: ms, delay, easing: EASE, fill: "forwards" });
}

/** A light travels along a line/path once (one hop). */
export function hopPulse(svg: SVGSVGElement, dot: SVGCircleElement, path: SVGGeometryElement, ms = D.hop, delay = 0) {
  if (reduced()) { dot.style.opacity = "0"; return; }
  const len = path.getTotalLength();
  const start = performance.now() + delay;
  const tick = (t: number) => {
    if (t < start) { requestAnimationFrame(tick); return; }
    const p = Math.min(1, (t - start) / ms);
    const pt = path.getPointAtLength(p * len);
    dot.setAttribute("cx", String(pt.x)); dot.setAttribute("cy", String(pt.y));
    dot.style.opacity = p < 1 ? "1" : "0";
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** A scan line sweeps across `el` once. */
export function scanSweep(el: HTMLElement, ms = 700) {
  if (reduced()) return;
  const bar = document.createElement("div");
  bar.style.cssText = "position:absolute;inset:0 auto 0 0;width:40%;pointer-events:none;background:linear-gradient(90deg,transparent,var(--accent-dim),transparent)";
  const pos = getComputedStyle(el).position; if (pos === "static") el.style.position = "relative";
  el.appendChild(bar);
  bar.animate([{ transform: "translateX(-100%)" }, { transform: "translateX(350%)" }],
    { duration: ms, easing: EASE }).finished.then(() => bar.remove()).catch(() => bar.remove());
}

/** Corner brackets close in on an element (lock-on). Adds a class the CSS animates. */
export function lockOn(el: HTMLElement) {
  if (reduced()) return;
  el.animate([{ transform: "scale(1.04)" }, { transform: "scale(1)" }],
    { duration: D.panel, easing: EASE_OUT });
}
