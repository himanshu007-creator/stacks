// Palantir-grade graph view (separate from answer-graph.ts, which stays for the answer card).
// Real layouts (concentric for the ontology meta-graph, cose for instance subgraphs), per-type
// colour coding, directional labelled edges, focus+context hover, selection glow, zoom/fit controls.
import { TYPES } from "./ontology";

export interface GVNode { id: string; type: string; title: string; count?: number; meta?: boolean; sub?: string; }
export interface GVEdge { f: string; t: string; rel: string; label?: string; count?: number; }
export interface GVOpts {
  layout?: "concentric" | "cose";
  onSelect?: (n: GVNode) => void;
  onExpand?: (n: GVNode) => void;
}

const cssVar = (root: HTMLElement, name: string, fb: string) =>
  getComputedStyle(root).getPropertyValue(name).trim() || fb;
// resolve a "var(--x)" (or raw colour) to an actual value
const resolve = (root: HTMLElement, v: string, fb: string) => {
  const m = /var\((--[a-z0-9-]+)\)/i.exec(v);
  return m ? cssVar(root, m[1], fb) : v || fb;
};

export async function renderGraphView(
  container: HTMLElement,
  g: { nodes: GVNode[]; edges: GVEdge[] },
  opts: GVOpts = {},
): Promise<{ cy: any; fit: () => void; destroy: () => void }> {
  const cytoscape = (await import("cytoscape")).default;
  const root = container;
  const C = (name: string, fb: string) => cssVar(root, name, fb);
  const text = C("--text", "#e8eaed"), muted = C("--muted", "#969ca6"),
    surface = C("--surface", "#121418"), hair = C("--hairline-strong", "#3a3f48"),
    accent = C("--accent", "#ff6a1f");
  const colorOf = (type: string) => resolve(root, TYPES[type]?.color || "var(--accent)", accent);

  const counts = g.nodes.map((n) => n.count || 0);
  const maxCount = Math.max(1, ...counts);
  const sizeOf = (n: GVNode) => n.meta
    ? Math.round(46 + 46 * (Math.log((n.count || 0) + 1) / Math.log(maxCount + 1)))
    : 30;

  const nodes = g.nodes.map((n) => ({
    data: {
      id: n.id, label: n.meta ? `${n.title}${n.count != null ? "  " + fmt(n.count) : ""}` : twoLines(n.title),
      type: n.type, color: colorOf(n.type), size: sizeOf(n), meta: !!n.meta, full: n.title, sub: n.sub || "",
    },
  }));
  const edges = g.edges.map((e, i) => ({
    data: { id: "e" + i, source: e.f, target: e.t, rel: e.rel, label: e.label || e.rel, w: 1 + Math.min(4, Math.log((e.count || 1) + 1) / 2) },
  }));

  const cy = cytoscape({
    container, elements: [...nodes, ...edges], minZoom: 0.25, maxZoom: 2.6, wheelSensitivity: 0.2,
    layout: layoutFor(opts.layout || (g.nodes[0]?.meta ? "concentric" : "cose")),
    style: [
      { selector: "node", style: {
        shape: "round-rectangle", "background-color": surface, width: "data(size)", height: "data(size)",
        "border-width": 2, "border-color": "data(color)", label: "data(label)", color: text,
        "font-family": "JetBrains Mono, monospace", "font-size": (n: any) => n.data("meta") ? 12 : 9,
        "font-weight": 500, "text-wrap": "wrap", "text-max-width": (n: any) => n.data("meta") ? "120" : "96",
        "text-valign": "center", "text-halign": "center", "corner-radius": "3", padding: "6",
        "transition-property": "opacity, border-width", "transition-duration": "140ms" as any,
      } },
      { selector: "node[meta]", style: { shape: "ellipse", "background-color": (n: any) => mix(n.data("color"), surface) } },
      { selector: "node:selected", style: { "border-width": 3, "border-color": accent, "overlay-color": accent, "overlay-opacity": 0.18, "overlay-padding": 8 } },
      { selector: "edge", style: {
        width: "data(w)", "line-color": hair, "target-arrow-color": hair, "target-arrow-shape": "triangle",
        "arrow-scale": 0.9, "curve-style": "bezier", label: "data(label)", "font-family": "JetBrains Mono, monospace",
        "font-size": 8, color: muted, "text-background-color": surface, "text-background-opacity": 1,
        "text-background-padding": "2", "text-rotation": "autorotate" as any,
        "transition-property": "opacity, line-color, width", "transition-duration": "140ms" as any,
      } },
      { selector: ".faded", style: { opacity: 0.1 } },
      { selector: ".hl", style: { opacity: 1 } },
      { selector: "node.hl", style: { "border-width": 3 } },
      { selector: "edge.hl", style: { "line-color": accent, "target-arrow-color": accent, color: text, width: (e: any) => e.data("w") + 1 } },
    ] as any,
  });

  // focus + context: hover a node → neighbours bright, everything else fades
  cy.on("mouseover", "node", (ev: any) => {
    const n = ev.target; const near = n.closedNeighborhood();
    cy.elements().addClass("faded"); near.removeClass("faded").addClass("hl");
  });
  cy.on("mouseout", "node", () => cy.elements().removeClass("faded hl"));
  cy.on("tap", "node", (ev: any) => { const n = g.nodes.find((x) => x.id === ev.target.id()); if (n) opts.onSelect?.(n); });
  cy.on("dbltap", "node", (ev: any) => { const n = g.nodes.find((x) => x.id === ev.target.id()); if (n) opts.onExpand?.(n); });

  // on-screen zoom / fit controls
  const ctl = document.createElement("div"); ctl.className = "gv__ctl";
  ctl.innerHTML = `<button class="gv__btn" data-z="in" aria-label="Zoom in">+</button><button class="gv__btn" data-z="out" aria-label="Zoom out">−</button><button class="gv__btn" data-z="fit" aria-label="Fit">⤢</button>`;
  container.style.position = "relative"; container.appendChild(ctl);
  ctl.querySelector('[data-z="in"]')!.addEventListener("click", () => cy.zoom({ level: cy.zoom() * 1.3, renderedPosition: { x: container.clientWidth / 2, y: container.clientHeight / 2 } }));
  ctl.querySelector('[data-z="out"]')!.addEventListener("click", () => cy.zoom({ level: cy.zoom() / 1.3, renderedPosition: { x: container.clientWidth / 2, y: container.clientHeight / 2 } }));
  ctl.querySelector('[data-z="fit"]')!.addEventListener("click", () => cy.fit(undefined, 40));

  cy.fit(undefined, 40);
  return { cy, fit: () => cy.fit(undefined, 40), destroy: () => { try { cy.destroy(); } catch { /* noop */ } } };
}

function layoutFor(name: "concentric" | "cose"): any {
  if (name === "concentric") return {
    name: "concentric", concentric: (n: any) => TYPES[n.data("type")]?.ring ?? 1,
    levelWidth: () => 1, minNodeSpacing: 90, equidistant: true, avoidOverlap: true, spacingFactor: 1.1,
  };
  return { name: "cose", animate: false, idealEdgeLength: 120, nodeRepulsion: 14000, gravity: 0.5, numIter: 1000, padding: 36, componentSpacing: 120, randomize: false };
}

const fmt = (n: number) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n));
// blend a colour toward the surface for softer meta fills
function mix(c: string, surface: string): string { return `color-mix(in srgb, ${c} 26%, ${surface})`; }
function twoLines(s: string): string {
  if (s.length <= 16) return s;
  const words = s.split(" "); let a = "", b = "";
  for (const w of words) { if (a.length < 14 && (a + " " + w).length <= 16) a += (a ? " " : "") + w; else b += (b ? " " : "") + w; }
  return (a + "\n" + b).slice(0, 34) + (s.length > 34 ? "…" : "");
}
