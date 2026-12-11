/* Tracked-graph canvas: blob-tracking overlay over a real pack neighbourhood.
   Decoration only — never blocks content. Honors reduced-motion / Save-Data /
   slow connections by drawing one static frame and not starting the loop. */

export interface GNode { id: string; heading: string; url: string; symbol: string | null; caveats: number; }
export interface GEdge { f: string; t: string; ty: string; }
export interface Graph { pack: string; nodes: GNode[]; edges: GEdge[]; }

interface P extends GNode { x: number; y: number; vx: number; vy: number; sid: string; }

const css = (el: HTMLElement, v: string, fb: string) =>
  getComputedStyle(el).getPropertyValue(v).trim() || fb;

function wantsStatic(): boolean {
  const m = (q: string) => window.matchMedia && window.matchMedia(q).matches;
  const conn = (navigator as any).connection || {};
  return m("(prefers-reduced-motion: reduce)") || conn.saveData === true ||
    /^(slow-)?2g$/.test(conn.effectiveType || "");
}

function deviceNodeCap(): number {
  const mem = (navigator as any).deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  if (window.innerWidth < 720 || mem <= 2 || cores <= 2) return 12;
  if (mem <= 4 || cores <= 4) return 18;
  return 24;
}

// stable, unique short id per section id (fixes SEC_ collisions)
function fnv(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const sidOf = (id: string) => "SEC_" + fnv(id).toString(16).toUpperCase().padStart(8, "0").slice(0, 5);

export function initTracker(canvas: HTMLCanvasElement, graph: Graph, opts: { walk?: boolean; appHref?: boolean } = {}) {
  const parent = canvas.parentElement || canvas;
  const colMuted = () => css(parent, "--muted", "#969ca6");
  const colHair = () => css(parent, "--hairline-strong", "#3a3f48");
  const colAccent = () => css(parent, "--accent", "#ff6a1f");

  const cap = Math.min(deviceNodeCap(), graph.nodes.length);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const nodes: P[] = graph.nodes.slice(0, cap).map((n, i) => {
    const r = 0.16 + 0.26 * Math.sqrt(i / cap);     // spiral spread, not a ring
    const a = i * golden;
    return { ...n, sid: sidOf(n.id), x: 0.5 + r * Math.cos(a), y: 0.5 + r * Math.sin(a), vx: 0, vy: 0 };
  });
  const idset = new Set(nodes.map((n) => n.id));
  const edges = graph.edges.filter((e) => idset.has(e.f) && idset.has(e.t));
  const byId = new Map(nodes.map((n) => [n.id, n]));

  let W = 0, H = 0, dpr = 1;
  const ctx = canvas.getContext("2d", { alpha: true })!;

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, Math.floor(r.width)); H = Math.max(1, Math.floor(r.height));
    canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const REST = 0.22; // edge rest length (normalised)
  function step() {
    for (const a of nodes) {
      let fx = (0.5 - a.x) * 0.0016, fy = (0.5 - a.y) * 0.0016; // gentle center
      for (const b of nodes) {
        if (a === b) continue;
        const dx = a.x - b.x, dy = a.y - b.y;
        const d2 = dx * dx + dy * dy + 0.001;
        const f = 0.00028 / d2;                                 // stronger repulsion
        fx += dx * f; fy += dy * f;
      }
      a.vx = (a.vx + fx) * 0.84; a.vy = (a.vy + fy) * 0.84;
    }
    for (const e of edges) {
      const a = byId.get(e.f)!, b = byId.get(e.t)!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1e-4;
      const k = (d - REST) * 0.012 / d;                         // spring to rest length
      a.vx += dx * k; a.vy += dy * k; b.vx -= dx * k; b.vy -= dy * k;
    }
    for (const a of nodes) {
      a.x = Math.min(0.94, Math.max(0.06, a.x + a.vx));
      a.y = Math.min(0.9, Math.max(0.1, a.y + a.vy));
    }
  }

  const SX = (v: number) => v * W, SY = (v: number) => v * H;
  let locked: P | null = null;
  let pointer = { x: -1, y: -1, on: false };
  const litEdges = new Map<string, number>();

  function nearest(px: number, py: number): P | null {
    let best: P | null = null, bd = 1e9;
    for (const n of nodes) { const dx = SX(n.x) - px, dy = SY(n.y) - py; const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = n; } }
    return bd < 130 * 130 ? best : null;
  }

  function bracket(x: number, y: number, s: number, col: string) {
    ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash([]);
    const c = Math.max(4, s * 0.36);
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(x + sx * s - sx * c, y + sy * s);
      ctx.lineTo(x + sx * s, y + sy * s);
      ctx.lineTo(x + sx * s, y + sy * s - sy * c);
      ctx.stroke();
    }
  }
  function cross(x: number, y: number, col: string, r = 4) {
    ctx.strokeStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke();
  }

  function draw(now: number) {
    ctx.clearRect(0, 0, W, H);
    const hair = colHair(), accent = colAccent(), muted = colMuted();
    ctx.font = '11px ui-monospace, "JetBrains Mono", monospace';

    for (const e of edges) {
      const a = byId.get(e.f)!, b = byId.get(e.t)!;
      const key = e.f + ">" + e.t;
      const lit = (locked && (e.f === locked.id || e.t === locked.id)) || litEdges.has(key);
      ctx.globalAlpha = lit ? 0.9 : 0.28;
      ctx.strokeStyle = lit ? accent : hair; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(SX(a.x), SY(a.y)); ctx.lineTo(SX(b.x), SY(b.y)); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const n of nodes) {
      const x = SX(n.x), y = SY(n.y);
      const isLocked = n === locked;
      if (isLocked) {
        ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.globalAlpha = 0.9;
        ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        bracket(x, y, 15, accent); cross(x, y, accent, 5);
      } else {
        bracket(x, y, 7, n.caveats > 0 ? muted : hair);
        cross(x, y, hair, 3);
        if (n.caveats > 0) { ctx.fillStyle = accent; ctx.fillRect(x + 8, y - 9, 2, 2); } // caveat tick
      }
    }
    // ONE readout — the locked node only (declutters)
    if (locked) {
      const x = SX(locked.x), y = SY(locked.y);
      ctx.fillStyle = accent;
      ctx.fillText(`${locked.sid}  ${locked.symbol || locked.heading}`.slice(0, 40), x + 22, y - 18);
      ctx.fillStyle = muted;
      const sub = locked.caveats > 0 ? `${locked.caveats} caveat${locked.caveats > 1 ? "s" : ""} · x:${locked.x.toFixed(2)} y:${locked.y.toFixed(2)}`
                                     : `x:${locked.x.toFixed(2)} y:${locked.y.toFixed(2)}`;
      ctx.fillText(sub, x + 22, y - 5);
    }
    ctx.globalAlpha = 1;
  }

  // periodic walk through the graph
  const walkPath: string[] = (() => {
    if (!opts.walk || !nodes.length) return [];
    let cur = nodes.find((n) => n.caveats > 0) || nodes[0];
    const path = [cur.id];
    for (let i = 0; i < 3; i++) {
      const nx = edges.find((e) => e.f === cur.id && byId.get(e.t) && !path.includes(e.t));
      if (!nx) break; cur = byId.get(nx.t)!; path.push(cur.id);
    }
    return path;
  })();

  const caption = document.getElementById("tracker-caption");
  function setCaption() {
    if (!caption || !locked) return;
    caption.textContent = locked.caveats > 0
      ? `MATCH (s)-[:HAS_CAVEAT]->(k)  ·  ${locked.sid}`
      : `MATCH (s)-[:LINKS_TO]->(t)  ·  ${locked.sid}`;
  }

  let raf = 0, running = false, lastWalk = 0, walkIdx = 0;
  function frame(now: number) {
    step();
    if (walkPath.length && now - lastWalk > 1500) {
      lastWalk = now; walkIdx = (walkIdx + 1) % walkPath.length;
      const a = walkPath[walkIdx], b = walkPath[(walkIdx + 1) % walkPath.length];
      if (!pointer.on) locked = byId.get(a) || null;
      litEdges.set(a + ">" + b, now);
      for (const [k, t] of litEdges) if (now - t > 1700) litEdges.delete(k);
      setCaption();
    }
    if (pointer.on) { const n = nearest(pointer.x, pointer.y); if (n) { locked = n; setCaption(); } }
    draw(now);
    raf = requestAnimationFrame(frame);
  }

  function start() {
    resize();
    if (wantsStatic()) { for (let i = 0; i < 60; i++) step(); locked = nodes.find((n) => n.caveats > 0) || nodes[0] || null; setCaption(); draw(performance.now()); return; }
    if (running) return; running = true; raf = requestAnimationFrame(frame);
  }
  function stop() { running = false; cancelAnimationFrame(raf); }

  canvas.addEventListener("pointermove", (e) => { const r = canvas.getBoundingClientRect(); pointer = { x: e.clientX - r.left, y: e.clientY - r.top, on: true }; });
  canvas.addEventListener("pointerleave", () => { pointer.on = false; });
  canvas.style.cursor = "crosshair";
  canvas.addEventListener("click", () => {
    if (!locked) return;
    // clicking a node carries URL params into /app (shareable state)
    location.href = opts.appHref ? `/app?pack=${encodeURIComponent(graph.pack)}&s=${encodeURIComponent(locked.id)}` : locked.url;
  });

  const io = new IntersectionObserver((ents) => { for (const en of ents) en.isIntersecting ? start() : stop(); }, { threshold: 0.05 });
  io.observe(canvas);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  window.addEventListener("resize", resize, { passive: true });
  return { start, stop };
}
