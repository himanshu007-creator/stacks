import { test, expect } from "@playwright/test";

// Suppress the one-time guided tour so its overlay never intercepts test clicks.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("stacks-tour", "1"); } catch {} });
});

// /app v3 workbench: one search box over the Relate WASM engine.
test("workbench: Relate WASM status, instant results, answer + graph", async ({ page }) => {
  await page.goto("/app", { waitUntil: "networkidle" });
  await expect(page.locator("#engine-status")).toContainText(/Relate WASM|fallback/, { timeout: 30_000 });
  // type and get results with no extra click
  await page.fill("#search", "mcp");
  await expect(page.locator(".wb__res").first()).toBeVisible({ timeout: 8_000 });
  await page.waitForTimeout(700); // let the answer card settle (fade-in + any re-render)
  await expect(page.locator(".ac__sentence").first()).toBeVisible();
  // the answer graph lazy-renders when scrolled into view
  await page.locator("#ac-graph").scrollIntoViewIfNeeded().catch(() => {});
  await expect(page.locator("#ac-graph canvas").first()).toBeVisible({ timeout: 12_000 });
});

test("workbench: ranking — 'add a CLI argument' is the top result", async ({ page }) => {
  await page.goto("/app?pack=typer&q=how%20do%20I%20add%20a%20CLI%20argument", { waitUntil: "networkidle" });
  await expect(page.locator(".ac__sentence").first()).toHaveText(/Add a CLI argument/i, { timeout: 30_000 });
});

test("workbench: Cypher drawer runs a user query and returns rows", async ({ page }) => {
  await page.goto("/app?q=cli%20argument", { waitUntil: "networkidle" });
  await expect(page.locator("#engine-status")).toContainText(/Relate WASM|fallback/, { timeout: 30_000 });
  await page.locator('.ac__actions button:has-text("Cypher")').click();
  await expect(page.locator("#drawer")).toBeVisible();
  await expect(page.locator("#cy-out table tbody tr")).not.toHaveCount(0, { timeout: 8_000 });
});

test("workbench: Compare shows recorded AI-only vs AI+Relate + keyword/graph", async ({ page }) => {
  await page.goto("/app?pack=drizzle&q=select%20query", { waitUntil: "networkidle" });
  await expect(page.locator(".ac__sentence").first()).toBeVisible({ timeout: 30_000 });
  await page.locator('.ac__actions button:has-text("Compare")').click();
  await expect(page.locator("#cmpmodal")).toBeVisible();           // roomy modal, not the cramped drawer
  await expect(page.locator(".cmpai__col")).toHaveCount(2);        // AI only + AI+Relate, recorded (in a fold)
  await expect(page.locator("#cmp-body")).toContainText("AI + Relate");
  await expect(page.locator("#cmp-body")).toContainText("Keyword search"); // the retrieval proof (in a fold)
});

test("landing: h1 + live demo box + hero canvas + why-wins", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("h1")).toContainText("outdated code");
  await expect(page.locator("#hero-q")).toBeVisible();        // live demo above the fold
  await expect(page.locator("#tracker")).toBeAttached();
  await expect(page.locator(".win")).toHaveCount(3);          // why-this-wins strip
});

test("app: guided tour shows once, Next advances, Done dismisses", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.removeItem("stacks-tour"); } catch {} }); // opt back in
  await page.goto("/app?pack=drizzle", { waitUntil: "networkidle" }); // deep link skips the chooser → tour runs
  const tour = page.locator(".tour");
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".tour__step")).toHaveText("step 1 / 4");
  await page.click('.tour [data-t="next"]');
  await expect(page.locator(".tour__step")).toHaveText("step 2 / 4");
  await page.click('.tour [data-t="skip"]');
  await expect(tour).toHaveCount(0);
});

test("workbench: switching packs reloads the engine + results in place", async ({ page }) => {
  await page.goto("/app?pack=drizzle&q=write%20a%20tool", { waitUntil: "networkidle" });
  await expect(page.locator(".ac__sentence").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "fastmcp", exact: true }).click();
  await expect(page.locator(".wb__packs .chip[aria-pressed=true]")).toHaveText("fastmcp");
  await expect(page.locator(".wb__group")).toContainText(/sections in fastmcp/i, { timeout: 30_000 });
  await expect(page.locator(".wb__res").first()).toBeVisible();
});

test("judges: proof KPIs + vision stack + run-a-question modal", async ({ page }) => {
  await page.goto("/judges", { waitUntil: "networkidle" });
  await expect(page.locator(".bc__kpi")).toHaveCount(4);        // benchmark KPI tiles
  await expect(page.locator(".bc__bar--good").first()).toBeVisible(); // win bars
  await expect(page.locator(".stack__row")).toHaveCount(2);     // RAG vs pack retrieval-stack comparison
  await expect(page.locator(".vision__c")).toHaveCount(3);      // hybrid search / reranking / one file
  await expect(page.locator(".jud__tests a").first()).toHaveAttribute("href", /\/app\?/);
  // click a question -> side-by-side run modal with the "why" verdict
  const chip = page.locator(".qrun__chip").first();
  await expect(chip).toBeVisible({ timeout: 10_000 });
  await chip.click();
  await expect(page.locator(".run__modal")).toBeVisible();
  await expect(page.locator(".run__why")).toContainText(/why AI . Relate wins/i, { timeout: 5_000 });
});
