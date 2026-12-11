import type { APIRoute } from "astro";
import { DEFINITION } from "../data/copy";
import packs from "../data/packs.json";

export const GET: APIRoute = ({ site }) => {
  const base = (site?.toString() || "http://localhost:4321").replace(/\/$/, "");
  const packLines = (packs as any[]).map((p) => `- [${p.name} pack](${base}/packs/${p.name}/): ${p.pages} pages, ${p.section} sections, ${p.symbol} symbols — ${p.licence}`).join("\n");
  const body = `# Stacks

> ${DEFINITION}

Stacks packages a documentation site as one Relate graph file (a "pack"). A coding
agent connects over MCP and answers by walking the graph — find a section, then
follow its prerequisites, warnings, linked pages and examples — instead of guessing
from stale training data. Building a pack needs a Context.dev API key; querying, the
MCP server and the benchmark run fully offline with no key.

## Key pages
- [Home](${base}/): what Stacks is, the problem, how it works.
- [Docs](${base}/docs/): quick start, CLI reference, MCP setup, graph schema. Markdown: ${base}/docs.md
- [Benchmark](${base}/benchmark/): graph vs keyword retrieval, reproducible. Markdown: ${base}/benchmark.md
- [Packs](${base}/packs/): the committed packs.
- [Try in browser](${base}/app/): run a pack client-side.
- [Full docs text](${base}/llms-full.txt)

## Packs
${packLines}

## Facts
- Storage: Relate single-file mode, one .rl file per docs site.
- Extraction is deterministic (no model); builds are reproducible.
- Benchmark is reproducible with: python bench/run.py (no API key).
- Source: ${base} · built by himanshu007-creator.
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
