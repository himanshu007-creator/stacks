// Spot-check: does the web-search AI arm actually get these wrong? (the USP)
import { readFileSync } from "node:fs";
const env = Object.fromEntries(readFileSync(new URL("../.env", import.meta.url), "utf8")
  .split("\n").filter((l) => l && !l.startsWith("#") && l.includes("="))
  .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const KEY = env.GROQ_API_KEY;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const Q = [
  ["aisdk", "In AI SDK 5, what property defines a tool's input schema — parameters or inputSchema?", "inputSchema"],
  ["aisdk", "In AI SDK 5, which package exports the useChat hook?", "@ai-sdk/react"],
  ["drizzle", "In Drizzle ORM, what is the recommended helper to infer a table's row select type?", "$inferSelect"],
  ["fastmcp", "In FastMCP, what transport string do you pass to mcp.run() to serve over HTTP?", "http (not sse)"],
  ["typer", "In Typer, how do you hide an option's environment variable from the --help output?", "show_envvar=False"],
  ["typer", "In Typer, what is the current recommended way to declare a parameter — default-value style or Annotated?", "Annotated"],
];

async function web(q, tries = 3) {
  for (let i = 0; i < tries; i++) {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        messages: [{ role: "system", content: "Answer the coding question concisely with the exact current API. 1-2 sentences." },
          { role: "user", content: q }],
        tools: [{ type: "browser_search" }], tool_choice: "auto", temperature: 0.2,
      }),
    });
    if (r.status === 429 || r.status >= 500) { await sleep(3000 * (i + 1)); continue; }
    const j = await r.json();
    return (j?.choices?.[0]?.message?.content || "").replace(/【[^】]*】/g, "").trim();
  }
  return "(rate-limited)";
}

for (const [pack, q, correct] of Q) {
  const a = await web(q);
  console.log(`\n### [${pack}] ${q}`);
  console.log(`CORRECT: ${correct}`);
  console.log(`WEB AI : ${a.slice(0, 360)}`);
  await sleep(2000);
}
