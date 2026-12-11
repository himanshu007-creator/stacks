// The live oracle: three Groq calls that make Relate sell itself, client-side.
//   A) AI + web search  — gpt-oss-120b with Groq's built-in browser_search tool
//   B) AI + Relate      — same model, grounded on the pack section the WASM graph found
//   C) comparator       — same model, judges A vs B against the ground-truth docs
// Runs A‖B in parallel (streamed), then C. Browser calls Groq directly (CORS is open);
// the key is the user's own, pasted in the browser. Backoff on 429 TPM bursts.
// Verified end-to-end in scripts/verify-groq.mjs.

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
// 20b has much higher free-tier TPM than 120b → the 3-call run reliably completes.
export const ORACLE_MODEL = "openai/gpt-oss-20b";

export type Arm = "web" | "relate";
export interface Verdict {
  winner: "A" | "B" | "tie";
  a_correct: boolean;
  b_correct: boolean;
  why: string;
}
export interface OracleCallbacks {
  onStart?(arm: Arm): void;
  onDelta(arm: Arm, text: string): void;
  onArmDone(arm: Arm, full: string, ms: number): void;
  onArmError(arm: Arm, err: string): void;
  onVerdictStart?(): void;
  onVerdict(v: Verdict | null, raw: string, ms: number): void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Low-level streamed POST with 429 backoff. Calls onDelta for each content chunk.
async function stream(
  body: Record<string, unknown>,
  key: string,
  onDelta: (t: string) => void,
  signal?: AbortSignal,
  tries = 3,
): Promise<string> {
  for (let attempt = 0; attempt < tries; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ ...body, stream: true }),
      signal,
    });
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 2500 * (attempt + 1);
      await sleep(wait);
      continue;
    }
    if (!res.ok || !res.body) {
      const txt = await res.text().catch(() => "");
      throw new Error(`${res.status} ${txt.slice(0, 200)}`);
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let full = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        const s = line.trim();
        if (!s.startsWith("data:")) continue;
        const data = s.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const j = JSON.parse(data);
          const delta: string = j?.choices?.[0]?.delta?.content || "";
          if (delta) { full += delta; onDelta(delta); }
        } catch { /* keep partial line in buf next round */ }
      }
    }
    return full;
  }
  throw new Error("429 — rate limited, out of retries");
}

// Non-streamed POST (for the comparator's JSON verdict). Backoff on 429.
async function once(body: Record<string, unknown>, key: string, tries = 3): Promise<string> {
  for (let attempt = 0; attempt < tries; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 2500 * (attempt + 1);
      await sleep(wait);
      continue;
    }
    const txt = await res.text();
    if (!res.ok) throw new Error(`${res.status} ${txt.slice(0, 200)}`);
    try { return JSON.parse(txt)?.choices?.[0]?.message?.content || ""; }
    catch { return ""; }
  }
  throw new Error("429 — rate limited, out of retries");
}

export function stripCitations(s: string): string {
  // Groq browser_search emits 【1†L12-L18】 markers — drop them for display.
  return s.replace(/【[^】]*】/g, "").replace(/\s{2,}/g, " ").trim();
}

// Fallback verdict when the judge call is rate-limited: grounded-term overlap.
// Not an LLM judgement — labelled as such — but guarantees a run always completes.
function localVerdict(web: string, relate: string, truth: string): Verdict {
  const toks = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9_.$]{3,}/g) || []));
  const T = toks(truth);
  const overlap = (s: string) => { let n = 0; for (const t of toks(s)) if (T.has(t)) n++; return n; };
  const a = overlap(web), b = overlap(relate);
  const winner: "A" | "B" | "tie" = b > a ? "B" : a > b ? "A" : "tie";
  const why = "quick check (the judge call was rate-limited): " +
    (winner === "B" ? "the Relate answer reuses more of the current-docs terms."
      : winner === "A" ? "the web answer overlaps the docs more here."
      : "both answers overlap the current docs about equally.");
  return { winner, a_correct: a > 0, b_correct: b > 0, why };
}

const SYS_WEB =
  "You are a senior engineer answering a coding question. Search the web for the current, " +
  "version-correct answer. Be concise and specific: name exact APIs, properties, flags. " +
  "If unsure, say so rather than guessing. 2-4 sentences.";

const SYS_RELATE =
  "You are a senior engineer. Answer ONLY from the DOCUMENTATION CONTEXT provided — it is the " +
  "current, authoritative source for this library. Name exact APIs, properties and flags from it. " +
  "If the context does not cover it, say so. Do not use outside/training knowledge. 2-4 sentences.";

const SYS_JUDGE =
  "You are a strict technical judge. Given a question, two candidate answers, and the ground-truth " +
  "documentation, decide which answer is actually correct and current. Reply with ONLY compact JSON: " +
  '{"winner":"A|B|tie","a_correct":true|false,"b_correct":true|false,"why":"one factual sentence naming the deciding detail"}.';

export interface OracleInput {
  key: string;
  question: string;
  relateContext: string;   // the section text/code/caveat the WASM graph retrieved
  groundTruth?: string;    // defaults to relateContext (the docs are the truth)
  signal?: AbortSignal;
}

export async function runOracle(input: OracleInput, cb: OracleCallbacks): Promise<void> {
  const { key, question, relateContext, signal } = input;
  const groundTruth = input.groundTruth || relateContext;

  const t0 = performance.now();
  let webText = "", relateText = "";
  let webErr = "", relateErr = "";

  const web = (async () => {
    cb.onStart?.("web");
    const start = performance.now();
    try {
      webText = await stream(
        {
          model: ORACLE_MODEL,
          messages: [{ role: "system", content: SYS_WEB }, { role: "user", content: question }],
          tools: [{ type: "browser_search" }],
          tool_choice: "auto",
          temperature: 0.2,
          max_tokens: 320, // keep answers short → stay under the free-tier TPM burst
        },
        key,
        (d) => cb.onDelta("web", d),
        signal,
      );
      cb.onArmDone("web", stripCitations(webText), Math.round(performance.now() - start));
    } catch (e: any) { webErr = String(e?.message || e); cb.onArmError("web", webErr); }
  })();

  const relate = (async () => {
    cb.onStart?.("relate");
    const start = performance.now();
    try {
      relateText = await stream(
        {
          model: ORACLE_MODEL,
          messages: [
            { role: "system", content: SYS_RELATE },
            { role: "user", content: `DOCUMENTATION CONTEXT (from the Relate graph):\n${relateContext.slice(0, 1400)}\n\nQUESTION: ${question}` },
          ],
          temperature: 0,
          max_tokens: 320,
        },
        key,
        (d) => cb.onDelta("relate", d),
        signal,
      );
      cb.onArmDone("relate", relateText.trim(), Math.round(performance.now() - start));
    } catch (e: any) { relateErr = String(e?.message || e); cb.onArmError("relate", relateErr); }
  })();

  await Promise.all([web, relate]);

  // C) comparator — only if at least one arm produced something
  cb.onVerdictStart?.();
  const vStart = performance.now();
  if (webErr && relateErr) { cb.onVerdict(null, "", 0); return; }
  try {
    const raw = await once(
      {
        model: ORACLE_MODEL,
        messages: [
          { role: "system", content: SYS_JUDGE },
          {
            role: "user",
            content:
              `QUESTION: ${question}\n\n` +
              `ANSWER A (AI + web search): ${(stripCitations(webText) || "(failed)").slice(0, 700)}\n\n` +
              `ANSWER B (AI + Relate): ${(relateText.trim() || "(failed)").slice(0, 700)}\n\n` +
              `GROUND-TRUTH DOCUMENTATION: ${groundTruth.slice(0, 1200)}`,
          },
        ],
        temperature: 0,
        max_tokens: 200,
        response_format: { type: "json_object" },
      },
      key,
    );
    let v: Verdict | null = null;
    try { v = JSON.parse(raw); } catch { v = null; }
    if (!v) v = localVerdict(stripCitations(webText), relateText, groundTruth);
    cb.onVerdict(v, raw, Math.round(performance.now() - vStart));
  } catch {
    // judge rate-limited → always show a (clearly-labelled) heuristic verdict
    cb.onVerdict(localVerdict(stripCitations(webText), relateText, groundTruth), "heuristic", Math.round(performance.now() - vStart));
  }
  void t0;
}
