/* Lighthouse mobile audit (ready-to-run). Needs `lighthouse` installed:
   npm i -D lighthouse chrome-launcher   then: node scripts/audit-lighthouse.mjs
   Budgets: perf/a11y/best-practices/SEO >= 95 on / and /packs/*, perf >= 90 on /app. */
const BASE = process.env.BASE || "http://localhost:4321";
const TARGETS = [["/", 95], ["/packs/typer", 95], ["/benchmark", 95], ["/docs", 95], ["/app", 90]];
let lighthouse, launch;
try { ({ default: lighthouse } = await import("lighthouse")); ({ launch } = await import("chrome-launcher")); }
catch { console.error("Install first: npm i -D lighthouse chrome-launcher"); process.exit(2); }
const chrome = await launch({ chromeFlags: ["--headless=new"] });
let fail = 0;
for (const [path, budget] of TARGETS) {
  const r = await lighthouse(BASE + path, { port: chrome.port, preset: "desktop", onlyCategories: ["performance", "accessibility", "best-practices", "seo"], formFactor: "mobile", screenEmulation: { mobile: true } });
  const c = r.lhr.categories;
  const perf = Math.round(c.performance.score * 100), a11y = Math.round(c.accessibility.score * 100), bp = Math.round(c["best-practices"].score * 100), seo = Math.round(c.seo.score * 100);
  const need = path === "/app" ? perf >= 90 : perf >= 95 && a11y >= 95 && bp >= 95 && seo >= 95;
  if (!need) fail++;
  console.log(`${need ? "✓" : "✗"} ${path}  perf ${perf} a11y ${a11y} bp ${bp} seo ${seo}  (budget ${budget})`);
}
await chrome.kill();
process.exit(fail ? 1 : 0);
