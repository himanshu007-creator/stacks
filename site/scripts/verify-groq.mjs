// Local verification only (git-ignored key via site/.env). Proves the 3-call oracle
// pipeline works before building UI:
//   A) AI + web search   (gpt-oss-120b + built-in browser_search tool)
//   B) AI + Relate        (gpt-oss-120b, grounded on retrieved pack context)
//   C) comparator         (gpt-oss-120b judges A vs B vs ground truth)
// Run: node scripts/verify-groq.mjs
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env", import.meta.url), "utf8")
    .split("\n").filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const KEY = env.GROQ_API_KEY;
const URL_CHAT = "https://api.groq.com/openai/v1/chat/completions";
const URL_RESP = "https://api.groq.com/openai/v1/responses";
const MODEL = "openai/gpt-oss-120b";
if (!KEY) { console.error("no GROQ_API_KEY"); process.exit(1); }

const t = () => performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function post(url, body, tries = 3) {
  const started = t();
  for (let i = 0; i < tries; i++) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = null; }
    if (r.ok || (r.status !== 429 && r.status < 500)) return { ok: r.ok, status: r.status, ms: Math.round(t() - started), json, text };
    const wait = Number(r.headers.get("retry-after")) * 1000 || 2500 * (i + 1);
    await sleep(wait);
  }
  return { ok: false, status: 429, ms: Math.round(t() - started), json: null, text: "exhausted retries" };
}

// a deliberately tricky, recency/version-sensitive question
const Q = "In the Vercel AI SDK v5, what is the correct property name to read a streamed text response from streamText() — is it .textStream, .text, or .fullStream? Answer in one sentence.";

function answerOf(j) {
  // chat completions
  const c = j?.choices?.[0]?.message;
  if (c) return (c.content || "") + (c.reasoning ? "" : "");
  // responses API
  if (Array.isArray(j?.output)) {
    return j.output.filter((o) => o.type === "message")
      .map((o) => (o.content || []).map((x) => x.text || "").join("")).join("\n");
  }
  return "";
}

console.log("MODEL:", MODEL, "\nQ:", Q, "\n");

// ---- A) web search via built-in browser_search. Try chat-completions tool form, then responses API. ----
async function webSearch() {
  // form 1: chat completions with built-in tool
  let r = await post(URL_CHAT, {
    model: MODEL,
    messages: [{ role: "user", content: Q }],
    tools: [{ type: "browser_search" }],
    tool_choice: "auto",
    temperature: 0.2,
  });
  if (r.ok && answerOf(r.json)) return { form: "chat+browser_search", ...r, answer: answerOf(r.json) };
  const err1 = r.text?.slice(0, 300);

  // form 2: responses API with built-in tool
  r = await post(URL_RESP, {
    model: MODEL,
    input: Q,
    tools: [{ type: "browser_search" }],
  });
  if (r.ok && answerOf(r.json)) return { form: "responses+browser_search", ...r, answer: answerOf(r.json) };
  const err2 = r.text?.slice(0, 300);

  return { form: "NONE", ok: false, err1, err2 };
}

const a = await webSearch();
console.log("── A) AI + web search ──");
console.log("form:", a.form, "| ok:", a.ok, "| ms:", a.ms);
if (a.ok) console.log("answer:", a.answer?.trim().slice(0, 400));
else console.log("err1:", a.err1, "\nerr2:", a.err2);
console.log();

// ---- B) AI + Relate grounding (context would come from in-browser WASM retrieval) ----
const RELATE_CTX = `SECTION: streamText — AI SDK Core
The streamText function returns a result object. Read the streamed text via \`result.textStream\`
(an async iterable). \`result.text\` is a Promise that resolves to the full string after streaming.
\`result.fullStream\` yields typed parts (text-delta, tool-call, finish). Source: ai-sdk.dev/docs/reference/ai-sdk-core/stream-text`;
const b = await post(URL_CHAT, {
  model: MODEL,
  messages: [
    { role: "system", content: "Answer ONLY from the provided documentation context. Cite the property names exactly. One sentence." },
    { role: "user", content: `CONTEXT:\n${RELATE_CTX}\n\nQUESTION: ${Q}` },
  ],
  temperature: 0,
});
console.log("── B) AI + Relate ──");
console.log("ok:", b.ok, "| ms:", b.ms);
console.log("answer:", answerOf(b.json)?.trim().slice(0, 400));
console.log();

// ---- C) comparator: judge both ----
const c = await post(URL_CHAT, {
  model: MODEL,
  messages: [
    { role: "system", content: "You are a strict judge. Given a question, two answers, and the ground-truth docs, decide which answer is correct and why. Reply as JSON: {\"winner\":\"A|B|tie\",\"a_correct\":bool,\"b_correct\":bool,\"why\":\"one sentence\"}." },
    { role: "user", content: `QUESTION: ${Q}\n\nANSWER A (web search): ${a.answer || "(failed)"}\n\nANSWER B (Relate-grounded): ${answerOf(b.json)}\n\nGROUND TRUTH: ${RELATE_CTX}` },
  ],
  temperature: 0,
  response_format: { type: "json_object" },
});
console.log("── C) comparator ──");
console.log("ok:", c.ok, "| ms:", c.ms);
console.log("verdict:", answerOf(c.json)?.trim());
console.log();

console.log("=== SUMMARY ===");
console.log("A web-search:", a.ok ? `OK (${a.form})` : "FAILED — fall back to memory-only AI arm");
console.log("B grounded  :", b.ok ? "OK" : "FAILED");
console.log("C comparator:", c.ok ? "OK" : "FAILED");
