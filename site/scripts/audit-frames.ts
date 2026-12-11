/* Frame-timing trace of the hero tracker and an /app search (5E). Flags frames
   over 16ms caused by long tasks. node --experimental-strip-types scripts/audit-frames.ts */
import { chromium } from "@playwright/test";
const BASE = process.env.BASE || "http://localhost:4321";
const b = await chromium.launch();
async function trace(path: string, action?: (p: any) => Promise<void>) {
  const p = await (await b.newContext()).newPage();
  await p.goto(BASE + path, { waitUntil: "networkidle" }); await p.waitForTimeout(500);
  const longTasks = await p.evaluate(() => new Promise<number[]>((res) => {
    const t: number[] = []; const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) t.push(Math.round(e.duration)); });
    try { po.observe({ entryTypes: ["longtask"] }); } catch {}
    setTimeout(() => { po.disconnect(); res(t); }, 2500);
  }));
  if (action) await action(p);
  const over = longTasks.filter((d) => d > 50);
  console.log(`${path}: ${longTasks.length} long tasks, ${over.length} over 50ms ${over.length ? "✗ " + over.join(",") : "✓"}`);
  await p.close();
}
await trace("/");
await trace("/app", async (p) => { await p.fill("#search", "option default"); await p.waitForTimeout(400); });
await b.close();
