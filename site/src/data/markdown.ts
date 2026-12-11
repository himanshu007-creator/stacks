// Markdown builders for the .md versions of content pages and llms-full.txt (GEO).
// All text is Stacks' own copy, so it is licence-safe to publish.
import { DEFINITION, FAQ, INSTALL } from "./copy";

const NODES = "Pack, Page, Section, CodeBlock, Symbol, Caveat, Term";
const EDGES = "HAS_SECTION, NEXT, SUBSECTION_OF, LINKS_TO, PREREQ, CHILD_OF, HAS_CODE, DEFINES, MENTIONS, USES, MEMBER_OF, DEPRECATED_BY, HAS_CAVEAT, ABOUT, HITS";

export function homeMarkdown(base: string): string {
  return `# Stacks

${DEFINITION}

## How it works
build → pack → walk. At build time Stacks maps and scrapes a docs site with
Context.dev and extracts structure deterministically (no model): headings become
sections, code fences become code blocks, admonitions become caveats, code-like
headings and spans become symbols, links and prerequisites become edges, and a
keyword Term index lives inside the graph. At run time an agent only traverses —
no API calls.

## Why Relate, single-file mode
A pack is one .rl file: the unit you build, commit, attach to a release and point
an agent at with one read-only command. The whole graph lives in memory.

## FAQ
${FAQ.map((f) => `### ${f.q}\n${f.a}`).join("\n\n")}

Source: ${base} · built by himanshu007-creator.
`;
}

export function docsMarkdown(base: string): string {
  const cli = [
    ["build <domain> --name <n>", "fetch, parse, extract, write packs/<n>.rl (needs CONTEXT_DEV_API_KEY)"],
    ["query <pack> <text> [-k]", "ranked keyword search"],
    ["show <pack> <section_id>", "full section: text, code, caveats, neighbours"],
    ["cypher <pack> <query>", "read-only Cypher; writes rejected, LIMIT required"],
    ["stats <pack>", "node + relationship counts"],
    ["mcp [--packs-dir]", "start the MCP server on stdio"],
  ];
  return `# Stacks documentation

${DEFINITION}

## Quick start
\`\`\`bash
# not on PyPI yet — install from source
git clone https://github.com/himanshu007-creator/stash
cd stash && pip install -e .
stacks query drizzle "define a schema"
# build your own (needs CONTEXT_DEV_API_KEY)
export CONTEXT_DEV_API_KEY=...
stacks build docs.yourlib.com --name yourlib --cli-name yourlib
\`\`\`

## CLI reference
${cli.map(([c, d]) => `- \`stacks ${c}\` — ${d}`).join("\n")}

## MCP setup
\`\`\`bash
claude mcp add stacks -- stacks mcp
\`\`\`
Tools: list_packs, find, read, symbol, expand, prereqs, path, deprecated, cypher.
The agent flow is find → read → expand|symbol, checking caveats before writing code.

Zero-code path:
\`\`\`bash
claude mcp add relate -- relate serve --mcp stdio --database ./packs/relate.rl --read-only
\`\`\`

## Schema
Nodes: ${NODES}
Edges: ${EDGES}

## Install methods
${Object.entries(INSTALL).map(([k, steps]) => `### ${k}\n${steps.map((s) => "`" + s.cmd.replace(/\n/g, " ") + "`").join("\n")}`).join("\n\n")}
`;
}

export function benchmarkMarkdown(base: string, bench: Record<string, any>): string {
  const tbl = (t: any) => ["all", "single", "multi"].filter((k) => t[k])
    .map((k) => `| ${k} | ${t[k].a5.toFixed(2)} | ${t[k].b5.toFixed(2)} | ${t[k].a8.toFixed(2)} | ${t[k].b8.toFixed(2)} |`).join("\n");
  return `# Benchmark: graph expansion vs keyword-only

Recall of gold documentation sections. Arm A = keyword find; Arm B = find(k=3) plus
one graph hop (links, next/sub-sections, prerequisites, shared caveats), capped at +5.
Questions and gold sections were written before running the graph arm. Reproduce with
\`python bench/run.py\` (no API key).

${Object.entries(bench).map(([name, t]) => `## ${name}\n| subset | A@5 | B@5 | A@8 | B@8 |\n|---|---|---|---|---|\n${tbl(t)}`).join("\n\n")}

Source: ${base}/benchmark/
`;
}
