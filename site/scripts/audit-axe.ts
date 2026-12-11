/* Standalone axe audit (same as the Playwright a11y spec, runnable alone).
   node --experimental-strip-types scripts/audit-axe.ts  (server must be up) */
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const BASE = process.env.BASE || "http://localhost:4321";
const pages = ["/", "/packs", "/packs/typer", "/benchmark", "/docs", "/app"];
const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
let bad = 0;
for (const path of pages) {
  await p.goto(BASE + path, { waitUntil: "networkidle" }); await p.waitForTimeout(1800);
  const r = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const s = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  console.log(`${s.length ? "✗" : "✓"} ${path}  (${s.length} serious/critical)`);
  for (const v of s) { bad++; console.log(`    ${v.id} · ${v.nodes.length} · ${v.nodes[0]?.target?.join(" ")}`); }
}
await b.close();
process.exit(bad ? 1 : 0);
