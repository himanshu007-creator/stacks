/* Answer graph — Cytoscape with a computed LANE layout (no force; same query →
   same picture). Lanes left→right: Page · Section · Symbol · Caveat · Code.
   On run, the path lights hop by hop in the hop-ramp colours; others dim to 15%.
   Lazy: cytoscape is dynamic-imported, never in a first load. */
import { reduced } from "./motion";

export interface GNode { id: string; type: "Page" | "Section" | "Symbol" | "Caveat" | "Code"; title: string; readout?: string; badge?: "warning" | "danger" | "success" | null; }
export interface GEdge { f: string; t: string; rel: string; }
export interface AnswerGraph { nodes: GNode[]; edges: GEdge[]; path?: string[]; }

const LANES = ["Page", "Section", "Symbol", "Caveat", "Code"] as const;
const LANE_X = 230, LANE_Y = 150, TOP = 70;
const REL_STYLE: Record<string, { line: string; label: string }> = {
  HAS_SECTION: { line: "solid", label: "has" }, NEXT: { line: "solid", label: "next" },
  LINKS_TO: { line: "dashed", label: "links" }, SUBSECTION_OF: { line: "dotted", label: "sub" },
  DEFINES: { line: "solid", label: "defines" }, MENTIONS: { line: "dotted", label: "mentions" },
  HAS_CODE: { line: "solid", label: "code" }, HAS_CAVEAT: { line: "solid", label: "caveat" },
  ABOUT: { line: "dashed", label: "about" }, USES: { line: "dotted", label: "uses" },
  DEPRECATED_BY: { line: "dashed", label: "deprecated" },
};

function css(el: HTMLElement, v: string, fb: string) { return getComputedStyle(el).getPropertyValue(v).trim() || fb; }

export async function renderAnswerGraph(
  container: HTMLElement, g: AnswerGraph,
  opts: { onSelect?: (n: GNode) => void; onAskFrom?: (n: GNode) => void } = {},
) {
  const cytoscape = (await import("cytoscape")).default;
  const root = container;
  const C = (v: string, fb: string) => css(root, v, fb);
  const hop = [1, 2, 3, 4, 5].map((i) => C(`--hop-${i}`, "#ff6a1f"));
  const neutral = C("--hairline-strong", "#3a3f48"), text = C("--text", "#e8eaed"),
    muted = C("--muted", "#969ca6"), surface = C("--surface", "#121418"),
    warn = C("--warning", "#f4bf4f"), danger = C("--danger", "#ff5a5a"), success = C("--success", "#35d07f");

  // lane layout — y index within each lane
  const perLane: Record<string, number> = {};
  const narrow = container.clientWidth < 560;
  const nodes = g.nodes.map((n) => {
    const lane = LANES.indexOf(n.type as any);
    const idx = (perLane[n.type] = (perLane[n.type] ?? 0) + 1) - 1;
    const x = narrow ? TOP + idx * 210 : 120 + lane * LANE_X;
    const y = narrow ? TOP + lane * LANE_Y : TOP + idx * 120;
    return { data: { id: n.id, label: twoLines(n.title), type: n.type, badge: n.badge, full: n.title, readout: n.readout || "" }, position: { x, y } };
  });
  const edges = g.edges.map((e, i) => ({ data: { id: "e" + i, source: e.f, target: e.t, rel: e.rel, label: REL_STYLE[e.rel]?.label || e.rel } }));

  const badgeColor = (b: string) => b === "warning" ? warn : b === "danger" ? danger : b === "success" ? success : neutral;

  const cy = cytoscape({
    container, elements: [...nodes, ...edges], minZoom: 0.3, maxZoom: 2.5, wheelSensitivity: 0.2,
    layout: { name: "preset" },
    style: [
      { selector: "node", style: {
        shape: "round-rectangle", width: 168, height: 56, "background-color": surface,
        "border-width": 1, "border-color": (n: any) => n.data("badge") ? badgeColor(n.data("badge")) : neutral,
        label: "data(label)", color: text, "font-family": "JetBrains Mono, monospace", "font-size": 10,
        "text-wrap": "wrap", "text-max-width": "150", "text-valign": "center", "text-halign": "center",
        "corner-radius": "2", padding: "6",
      } },
      { selector: "node[type='Symbol']", style: { "border-style": "double" } },
      { selector: "edge", style: {
        width: 1, "line-color": neutral, "target-arrow-color": neutral, "target-arrow-shape": "triangle",
        "arrow-scale": 0.7, "curve-style": "bezier", label: "data(label)", "font-family": "JetBrains Mono, monospace",
        "font-size": 8, color: muted, "text-background-color": surface, "text-background-opacity": 1, "text-background-padding": "2",
      } },
      { selector: "edge[rel='LINKS_TO'],edge[rel='ABOUT'],edge[rel='DEPRECATED_BY']", style: { "line-style": "dashed" } },
      { selector: "edge[rel='SUBSECTION_OF'],edge[rel='MENTIONS'],edge[rel='USES']", style: { "line-style": "dotted" } },
      { selector: ".dim", style: { opacity: 0.15 } },
      { selector: ".lit", style: { opacity: 1 } },
      ...hop.map((c, i) => ({ selector: `.hop${i + 1}`, style: { "border-color": c, "border-width": 2, "line-color": c, "target-arrow-color": c, color: text } })),
    ] as any,
  });

  cy.on("tap", "node", (ev: any) => {
    const n = g.nodes.find((x) => x.id === ev.target.id());
    if (n) opts.onSelect?.(n);
  });
  // tooltip = full title via title attr on container not trivial; use cxttapend/qtip-free: native title
  cy.nodes().forEach((n: any) => n.on("mouseover", () => (container.title = n.data("full"))));
  cy.nodes().forEach((n: any) => n.on("mouseout", () => (container.title = "")));

  function replay() {
    const path = g.path || [];
    cy.elements().removeClass("lit dim hop1 hop2 hop3 hop4 hop5");
    if (!path.length) return;
    if (reduced()) { path.forEach((id, i) => cy.$id(id).addClass("hop" + Math.min(i + 1, 5))); return; }
    cy.elements().addClass("dim");
    path.forEach((id, i) => {
      setTimeout(() => {
        const node = cy.$id(id); node.removeClass("dim").addClass("lit hop" + Math.min(i + 1, 5));
        if (i > 0) { const e = cy.edges(`[source='${path[i - 1]}'][target='${id}'],[source='${id}'][target='${path[i - 1]}']`); e.removeClass("dim").addClass("lit hop" + Math.min(i + 1, 5)); }
      }, i * 500);
    });
    setTimeout(() => cy.elements().removeClass("dim"), path.length * 500 + 400);
  }

  cy.fit(undefined, 30);
  replay();
  return { cy, replay, fit: () => cy.fit(undefined, 30), destroy: () => cy.destroy() };
}

function twoLines(s: string): string {
  if (s.length <= 22) return s;
  const words = s.split(" "); let a = "", b = "";
  for (const w of words) { if (a.length < 20 && (a + " " + w).length <= 22) a += (a ? " " : "") + w; else b += (b ? " " : "") + w; }
  return (a + "\n" + b).slice(0, 44) + (s.length > 44 ? "…" : "");
}
