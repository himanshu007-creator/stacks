/* Generate per-page OG images (1200x630) in the blob-tracking style, with a real
   stat per page. Run: node --experimental-strip-types scripts/og.ts
   Output: public/og/<path>.png  (matches Head.astro's og URL scheme). */
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import packs from "../src/data/packs.json" with { type: "json" };
import bench from "../src/data/benchmark.json" with { type: "json" };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const all = (bench as any)["All packs"]?.multi;

type Page = { out: string; title: string; stat: string };
const pages: Page[] = [
  { out: "index", title: "Docs sites as Relate graph packs your agent can walk", stat: `graph recall@5 ${all?.b5?.toFixed(2) ?? "0.61"} vs ${all?.a5?.toFixed(2) ?? "0.50"} keyword · multi-hop` },
  { out: "packs", title: "Documentation, packed as graphs", stat: `${(packs as any[]).length} packs · one .rl file each` },
  { out: "benchmark", title: "Graph expansion vs keyword-only retrieval", stat: `multi-hop recall@5 ${all?.b5?.toFixed(2) ?? "0.61"} · reproducible, no API key` },
  { out: "docs", title: "Stacks documentation — build, query, MCP, schema", stat: "quick start · CLI · MCP setup · schema" },
  { out: "app", title: "Run a docs graph in your browser", stat: "the real pack, queried client-side" },
  { out: "judges", title: "Judge Stacks in ten minutes", stat: "where to look, expected answers, CLI commands" },
  { out: "404", title: "Signal lost — no node at this path", stat: "ERR_404" },
  { out: "styleguide", title: "Stacks styleguide", stat: "internal" },
];
for (const p of packs as any[])
  pages.push({ out: `packs/${p.name}`, title: `${p.name} — ${p.pages} pages as one Relate graph`,
    stat: `${p.section} sections · ${p.symbol} symbols · ${p.edges} edges · ${p.licence}` });

function svg(title: string, stat: string): string {
  // wrap title to ~26 chars/line
  const words = title.split(" ");
  const lines: string[] = []; let cur = "";
  for (const w of words) { if ((cur + " " + w).trim().length > 26) { lines.push(cur.trim()); cur = w; } else cur += " " + w; }
  if (cur.trim()) lines.push(cur.trim());
  const tspans = lines.slice(0, 4).map((l, i) => `<tspan x="80" dy="${i === 0 ? 0 : 68}">${esc(l)}</tspan>`).join("");
  return `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="#0a0b0d"/>
  <g fill="none" stroke="#2a2e35" stroke-width="1">
    <path d="M40 40h40M40 40v40M1160 40h-40M1160 40v40M40 590h40M40 590v-40M1160 590h-40M1160 590v-40"/>
  </g>
  <g stroke="#2a2e35" stroke-width="1" opacity="0.5">
    <circle cx="980" cy="200" r="90"/><path d="M980 150v100M930 200h100"/>
    <path d="M700 420 L980 200 M980 200 L1050 380" stroke="#ff6a1f" opacity="0.6"/>
    <rect x="680" y="400" width="44" height="44"/><rect x="1030" y="360" width="44" height="44"/>
    <path d="M960 180h16v16M1000 220v-16h-16" stroke="#ff6a1f"/>
  </g>
  <text x="80" y="90" font-family="monospace" font-size="26" fill="#ff6a1f" letter-spacing="2">[stacks]</text>
  <text x="80" y="250" font-family="sans-serif" font-size="56" font-weight="700" fill="#e8eaed" letter-spacing="-1">${tspans}</text>
  <rect x="80" y="520" width="14" height="14" fill="#ff6a1f"/>
  <text x="106" y="532" font-family="monospace" font-size="24" fill="#969ca6">${esc(stat)}</text>
</svg>`;
}

for (const p of pages) {
  const path = `public/og/${p.out}.png`;
  mkdirSync(dirname(path), { recursive: true });
  await sharp(Buffer.from(svg(p.title, p.stat))).png().toFile(path);
}
console.log(`generated ${pages.length} OG images in public/og/`);
