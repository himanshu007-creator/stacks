import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Zero serious/critical axe violations on the main pages (5E).
// /packs and /packs/<name> now redirect into /app (one page, graph-first), so they're
// not scanned here — they're meta-refresh stubs, not content pages.
const pages = ["/", "/benchmark", "/docs", "/app", "/judges"];

for (const path of pages) {
  test(`axe: ${path}`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.waitForTimeout(1800); // let the one-time splash fully clear
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    if (serious.length) console.log(path, JSON.stringify(serious.map((v) => ({ id: v.id, nodes: v.nodes.length })), null, 2));
    expect(serious).toEqual([]);
  });
}
