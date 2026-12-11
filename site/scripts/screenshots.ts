/* QA screenshots: every route at every breakpoint in dark + light.
   Usage: node --experimental-strip-types scripts/screenshots.ts [route ...]
   Server must be running at BASE (default http://localhost:4321). */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:4321";
const WIDTHS = (process.env.WIDTHS || "360,390,768,1024,1440,1920").split(",").map(Number);
const THEMES = ["dark", "light"] as const;
const routes = process.argv.slice(2).length ? process.argv.slice(2)
  : ["/", "/packs", "/benchmark", "/docs", "/app", "/styleguide", "/404"];

const out = "screenshots";
mkdirSync(out, { recursive: true });

const slug = (r: string) => (r === "/" ? "home" : r.replace(/\//g, "_").replace(/^_/, ""));

const browser = await chromium.launch();
let n = 0;
for (const theme of THEMES) {
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: theme,
    });
    const page = await ctx.newPage();
    await page.addInitScript((t) => { localStorage.setItem("theme", t); try { sessionStorage.setItem("splash-seen", "1"); } catch (e) {} }, theme);
    for (const route of routes) {
      const url = BASE + route;
      const resp = await page.goto(url, { waitUntil: "networkidle" }).catch(() => null);
      if (!resp || !resp.ok()) { console.log(`skip ${route} (${resp?.status()})`); continue; }
      await page.waitForTimeout(400);
      const file = `${out}/${slug(route)}-${width}-${theme}.png`;
      await page.screenshot({ path: file, fullPage: true });
      n++;
    }
    await ctx.close();
  }
}
await browser.close();
console.log(`wrote ${n} screenshots to ${out}/`);
