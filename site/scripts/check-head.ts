/* Crawl site/dist and fail if any indexable page is missing a title, meta
   description, canonical, OG image, or valid JSON-LD. Run after build:
   node --experimental-strip-types scripts/check-head.ts */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const DIST = "dist";
if (!existsSync(DIST)) { console.error("no dist/ — run `astro build` first"); process.exit(1); }

function htmlFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...htmlFiles(p));
    else if (e.endsWith(".html")) out.push(p);
  }
  return out;
}

const problems: string[] = [];
let checked = 0;

for (const f of htmlFiles(DIST)) {
  const h = readFileSync(f, "utf8");
  const noindex = /<meta[^>]+name=["']robots["'][^>]+noindex/i.test(h);
  if (noindex) continue; // 404, styleguide
  checked++;
  const miss: string[] = [];
  const title = h.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
  if (!title) miss.push("title");
  else if (title.length > 60) miss.push(`title>60 (${title.length})`);
  const desc = h.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/)?.[1] ?? "";
  if (!desc) miss.push("description");
  else if (desc.length > 160) miss.push(`description>160 (${desc.length})`);
  if (!/<link\s+rel=["']canonical["']\s+href=["']https?:\/\//.test(h)) miss.push("canonical");
  if (!/<meta\s+property=["']og:image["']\s+content=["']https?:\/\//.test(h)) miss.push("og:image");

  const ld = [...h.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)];
  if (!ld.length) miss.push("json-ld");
  else for (const m of ld) { try { JSON.parse(m[1]); } catch { miss.push("invalid json-ld"); } }

  if (miss.length) problems.push(`${f.replace(DIST + "/", "")}: ${miss.join(", ")}`);
}

if (problems.length) {
  console.error(`check-head FAILED — ${problems.length} page(s):`);
  for (const p of problems) console.error("  ✗ " + p);
  process.exit(1);
}
console.log(`check-head OK — ${checked} indexable pages have title, description, canonical, OG image, valid JSON-LD.`);
