/* Hero instrument — real pack sections as tracked points an instrument scans.
   Canvas 2D, own code, FIXED SEED (identical every load). Nodes fill the frame and
   drift gently; real links join them with a light travelling along each; a scan
   marker sweeps and locks onto a section to read its real ID + heading. No clicks
   needed — it animates itself. Static frame for reduced motion / Save-Data / 2g.
   Decoration only — never blocks the h1 (the LCP). */

interface Node { id: string; heading: string; url: string; bx: number; by: number; ph: number; sid: string; }
interface Edge { f: string; t: string; }

function mulberry32(seed: number) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const css = (el: HTMLElement, v: string, fb: string) => getComputedStyle(el).getPropertyValue(v).trim() || fb;
function wantsStatic() { const c = (navigator as any).connection || {}; return matchMedia("(prefers-reduced-motion: reduce)").matches || c.saveData === true || /^(slow-)?2g$/.test(c.effectiveType || ""); }
const sidOf = (id: string) => { let h = 2166136261; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return "SEC_" + (h >>> 0).toString(16).toUpperCase().slice(0, 5); };

export function initHero(canvas: HTMLCanvasElement, data: { nodes: any[]; edges: any[] }) {
  const parent = canvas.parentElement || canvas;
  const col = (v: string, fb: string) => css(parent, v, fb);
  const rng = mulberry32(0x57AC75); // fixed seed → identical scene every load
  const ctx = canvas.getContext("2d")!;
  let W = 0, H = 0, dpr = 1, t0 = performance.now();

  // real sections spread across the frame (seeded spiral + jitter), each with a drift phase
  const take = Math.min(18, data.nodes.length);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const nodes: Node[] = data.nodes.slice(0, take).map((n, i) => {
    const r = 0.12 + 0.36 * Math.sqrt(i / Math.max(1, take));
    const a = i * golden;
    return {
      id: n.id, heading: n.heading || "", url: n.url || "#", sid: sidOf(n.id),
      bx: Math.min(0.88, Math.max(0.12, 0.5 + r * Math.cos(a) * 1.15 + (rng() - 0.5) * 0.04)),
      by: Math.min(0.9, Math.max(0.1, 0.5 + r * Math.sin(a) * 1.05 + (rng() - 0.5) * 0.04)),
      ph: rng() * Math.PI * 2,
    };
  });
  const idset = new Set(nodes.map((n) => n.id));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const dist = (e: Edge) => { const a = byId.get(e.f)!, b = byId.get(e.t)!; return Math.hypot(a.bx - b.bx, a.by - b.by); };
  // prefer short links (calmer, less crossing); keep the clearest 13
  const edges: Edge[] = (data.edges || []).filter((e: any) => idset.has(e.f) && idset.has(e.t)).sort((x: Edge, y: Edge) => dist(x) - dist(y)).slice(0, 13);
  // live drifted position
  const px = (n: Node, el: number) => n.bx + Math.sin(el / 2600 + n.ph) * 0.012;
  const py = (n: Node, el: number) => n.by + Math.cos(el / 3100 + n.ph * 1.3) * 0.012;

  function resize() { const r = canvas.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2); W = Math.max(1, r.width | 0); H = Math.max(1, r.height | 0); canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }

  let pointer = { x: -1, y: -1, on: false };
  let locked: Node | null = null;

  function bracket(x: number, y: number, s: number, c: string) {
    ctx.strokeStyle = c; ctx.lineWidth = 1;
    const k = s * 0.5;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath(); ctx.moveTo(x + sx * s - sx * k, y + sy * s); ctx.lineTo(x + sx * s, y + sy * s); ctx.lineTo(x + sx * s, y + sy * s - sy * k); ctx.stroke();
    }
  }

  function draw(now: number) {
    const el = now - t0;
    ctx.clearRect(0, 0, W, H);
    const hair = col("--hairline", "#2a2e35"), hairS = col("--hairline-strong", "#3a3f48"),
      accent = col("--accent", "#ff6a1f"), muted = col("--muted", "#969ca6");

    // faint dotted grid for depth (replaces the old shelves clutter)
    ctx.fillStyle = hair; ctx.globalAlpha = 0.5;
    const G = 34;
    for (let gx = G; gx < W; gx += G) for (let gy = G; gy < H; gy += G) ctx.fillRect(gx, gy, 1, 1);
    ctx.globalAlpha = 1;

    // scan marker sweeps across; locks whatever section it crosses
    const scanX = ((el / 1000 * 0.11) % 1) * W;
    ctx.strokeStyle = accent; ctx.globalAlpha = 0.45; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(scanX, 0); ctx.lineTo(scanX, H); ctx.stroke();
    ctx.globalAlpha = 0.12; ctx.fillStyle = accent; ctx.fillRect(scanX - 16, 0, 16, H); ctx.globalAlpha = 1;

    // edges + a light travelling along each
    edges.forEach((e, i) => {
      const a = byId.get(e.f)!, b = byId.get(e.t)!;
      const ax = px(a, el) * W, ay = py(a, el) * H, bx = px(b, el) * W, by = py(b, el) * H;
      ctx.strokeStyle = hair; ctx.globalAlpha = 0.6; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.globalAlpha = 1;
      const phase = ((el / 1600 + i * 0.37) % 1);
      ctx.fillStyle = accent; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(ax + (bx - ax) * phase, ay + (by - ay) * phase, 1.8, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    });

    // which node the scan marker is on
    let scanned: Node | null = null;
    for (const n of nodes) if (Math.abs(px(n, el) * W - scanX) < W * 0.025) scanned = n;
    const show = locked || scanned;

    // nodes: breathing brackets + crosshair
    for (const n of nodes) {
      const x = px(n, el) * W, y = py(n, el) * H; const on = n === show;
      if (on) {
        ctx.strokeStyle = accent; ctx.globalAlpha = 0.9; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x, y, 16 + Math.sin(el / 300) * 2, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
        bracket(x, y, 11, accent);
      } else {
        bracket(x, y, 5 + Math.sin(el / 900 + n.ph) * 0.6, hairS);
      }
      ctx.strokeStyle = on ? accent : hairS; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.lineTo(x + 3, y); ctx.moveTo(x, y - 3); ctx.lineTo(x, y + 3); ctx.stroke();
    }
    if (show) {
      const x = px(show, el) * W, y = py(show, el) * H;
      ctx.font = '11px ui-monospace, "JetBrains Mono", monospace';
      ctx.fillStyle = accent; ctx.fillText(show.sid, x + 16, y - 10);
      ctx.fillStyle = muted; ctx.fillText(show.heading.slice(0, 30), x + 16, y + 5);
    }

    // corner framing (instrument)
    ctx.strokeStyle = hairS; ctx.lineWidth = 1; const m = 10, c = 16;
    for (const [cx, cy, dx, dy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]] as any) {
      ctx.beginPath(); ctx.moveTo(cx + dx * c, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * c); ctx.stroke();
    }
  }

  function staticFrame() { resize(); draw(1500); }

  let raf = 0, running = false;
  const loop = (now: number) => { if (pointer.on) locked = nearest(pointer.x, pointer.y, now); draw(now); raf = requestAnimationFrame(loop); };
  function nearest(ptx: number, pty: number, now: number) { const el = now - t0; let best: Node | null = null, bd = 1e9; for (const n of nodes) { const dx = px(n, el) * W - ptx, dy = py(n, el) * H - pty; const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = n; } } return bd < 60 * 60 ? best : null; }

  function start() { resize(); if (wantsStatic()) { staticFrame(); return; } if (running) return; running = true; t0 = performance.now(); raf = requestAnimationFrame(loop); }
  function stop() { running = false; cancelAnimationFrame(raf); }

  canvas.addEventListener("pointermove", (e) => { const r = canvas.getBoundingClientRect(); pointer = { x: e.clientX - r.left, y: e.clientY - r.top, on: true }; });
  canvas.addEventListener("pointerleave", () => { pointer.on = false; locked = null; });
  canvas.addEventListener("click", () => { if (locked) location.href = `/app?s=${encodeURIComponent(locked.id)}`; });
  new IntersectionObserver((es) => { for (const e of es) e.isIntersecting ? start() : stop(); }, { threshold: 0.02 }).observe(canvas);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  addEventListener("resize", resize, { passive: true });
  return { start, stop };
}
