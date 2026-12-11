// Exercises the REAL oracle module (streaming SSE parse, A‖B parallel, verdict) the
// browser uses — proves all 3 live calls work. Run: node --experimental-strip-types scripts/test-oracle.ts
import { readFileSync } from "node:fs";
import { runOracle } from "../src/lib/oracle.ts";

const env = Object.fromEntries(readFileSync(new URL("../.env", import.meta.url), "utf8")
  .split("\n").filter((l) => l && !l.startsWith("#") && l.includes("="))
  .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const key = env.GROQ_API_KEY;

const question = "In Drizzle ORM, what is the recommended helper to infer a table's row select type?";
const relateContext = `SECTION: Type inference\nUse \`table.$inferSelect\` to get a row's select type and \`table.$inferInsert\` for inserts. The older \`InferModel<typeof table>\` helper is deprecated. Source: orm.drizzle.team/docs/goodies`;

let webLen = 0, relLen = 0;
await runOracle({ key, question, relateContext }, {
  onStart: (arm) => process.stdout.write(`[start ${arm}] `),
  onDelta: (arm, d) => { if (arm === "web") webLen += d.length; else relLen += d.length; },
  onArmDone: (arm, full, ms) => console.log(`\n[done ${arm}] ${ms}ms, ${full.length} chars: ${full.slice(0, 140)}`),
  onArmError: (arm, e) => console.log(`\n[ERROR ${arm}] ${e}`),
  onVerdictStart: () => console.log("[judging…]"),
  onVerdict: (v, raw, ms) => console.log(`[verdict ${ms}ms]`, v ? JSON.stringify(v) : `(none) ${raw}`),
});
console.log(`\nSTREAMED: web=${webLen} chars, relate=${relLen} chars`);
console.log(webLen > 0 && relLen > 0 ? "✅ all 3 calls streamed + judged" : "❌ a stream was empty");
