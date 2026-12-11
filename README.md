# Stacks

> **Turn any documentation site into a single Relate graph your coding agent can walk — offline, over MCP.**

[![Live demo](https://img.shields.io/badge/demo-live-ff6a1f?style=flat-square&logo=vercel&logoColor=white)](https://stacks-do-relate.vercel.app/app)
[![Devpost](https://img.shields.io/badge/Devpost-Stacks-003E54?style=flat-square&logo=devpost&logoColor=white)](https://devpost.com/software/stacks-4py97m)
[![Demo video](https://img.shields.io/badge/YouTube-2--min%20demo-FF0000?style=flat-square&logo=youtube&logoColor=white)](https://youtu.be/cyI-wuKrxkQ)
[![Built on Relate](https://img.shields.io/badge/built%20on-Relate%20%C3%97%20Neo4j-018bff?style=flat-square&logo=neo4j&logoColor=white)](https://relate.devpost.com)
[![MCP server](https://img.shields.io/badge/MCP-server-6E56CF?style=flat-square)](#3-serve-the-graph-to-an-agent-over-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-3fb950?style=flat-square)](#license)

Your coding agent is confidently wrong. It learned from last year's docs, so it reaches for a
method that's been renamed or a setting that's been deprecated — and you find out at runtime.

**Stacks** fixes that. It turns any documentation site into **one Relate graph file** (a *pack*):
pages, sections and symbols linked by their **prerequisites, caveats and deprecations**. An agent
connects over **MCP** and answers by *walking those links* — finding what keyword search misses
and citing the current docs instead of guessing from stale training data.

Built for the **Relate by Neo4j** hackathon.

**[▶ Live demo](https://stacks-do-relate.vercel.app/app)** · **[2-minute video](https://youtu.be/cyI-wuKrxkQ)** · **[Devpost](https://devpost.com/software/stacks-4py97m)** · **[GitHub](https://github.com/himanshu007-creator/stacks)**

---

## Use case

LLM coding agents hallucinate APIs because their training data is stale and flat keyword/vector
search returns passages, not the *relationships* that actually matter in docs:

- **PREREQ** — you can't do X before setting up Y
- **HAS_CAVEAT** — this section has a warning you'll otherwise miss
- **DEPRECATED_BY** — this symbol was replaced; here's the current one
- **NEXT / SUBSECTION_OF / LINKS_TO** — the real reading order and cross-references

Stacks models a docs site as a graph of those relationships so an agent can start from a keyword
hit and **hop one or two edges** to the caveat, the prerequisite, or the current replacement —
the context that makes the difference between correct and plausible-but-wrong code.

**What connects to what — the ontology (8 node types, 17 relations):**

| | |
|---|---|
| **Nodes** | `Pack` · `Page` · `Section` · `CodeBlock` · `Symbol` · `Caveat` · `Term` · `Change` |
| **Relations** | `HAS_PAGE` · `HAS_SECTION` · `CHILD_OF` · `PREREQ` · `NEXT` · `SUBSECTION_OF` · `LINKS_TO` · `HAS_CODE` · `DEFINES` · `MENTIONS` · `USES` · `MEMBER_OF` · `DEPRECATED_BY` · `HAS_CAVEAT` · `ABOUT` · `HITS` · `AFFECTS` |

The edges that carry the ranking signal — `PREREQ`, `HAS_CAVEAT`, `DEPRECATED_BY`, `NEXT` — are
exactly the ones keyword search throws away.

---

## How it uses Relate

- **Mode: single file.** Each pack is one portable **`.rl` Relate store** (`packs/<name>.rl`).
- **Why this mode:** a docs graph should travel with the agent. One file is **offline, embeddable,
  and inspectable** — no server to run, nothing to host. The *same* `.rl` file is queried three ways:
  by the Python CLI and MCP server (via **`relate-db`**), and **in the browser via Relate WASM** (the
  `/app` explorer boots the whole graph client-side in ~1.6 s, no key, no backend). A single artifact
  does the job of a vector DB **plus** a reranker.
- **What the graph models:** the ontology above — every documentation section as a node, wired to its
  code, symbols, caveats, prerequisites and neighbours, so retrieval is a graph walk, not a similarity scan.

---

## Setup and run

**Prerequisites:** Node ≥ 20 and Python ≥ 3.10. The four demo packs are already committed, so you can
explore immediately — no API key required.

### 1. Explore a pack in your browser (in-browser Relate WASM)

```bash
cd site
npm install
npm run dev          # → http://localhost:4321   (open /app)
```

Pick a pack → **Explore** the ontology, **build a graph query** by picking relations
("Section —HAS_CAVEAT→ Caveat"), or run the **AI vs AI + Relate** grounding showdown.
Production build (what Vercel runs): `npm run build && npm run preview`.

### 2. Query the `.rl` store from the CLI / inspect it (via `relate-db`)

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e .                      # installs the `stacks` CLI (deps: relate-db, typer, mcp, httpx…)

stacks stats   drizzle                                   # node/relation counts in the store
stacks query   drizzle "define a schema"                 # ranked keyword search
stacks show    drizzle <section_id>                       # full section: text, code, caveats, neighbours
stacks cypher  drizzle "MATCH (s:Section)-[:HAS_CAVEAT]->(c:Caveat) RETURN s.heading, c.text LIMIT 5"
```

### 3. Serve the graph to an agent over MCP

```bash
stacks mcp        # stdio FastMCP server
```

Exposes tools `list_packs`, `find`, `read`, `symbol`, `expand`, `prereqs`, `path`, `deprecated`.
Example client config (Claude Desktop / Claude Code):

```json
{ "mcpServers": { "stacks": { "command": "stacks", "args": ["mcp"] } } }
```

### 4. Build a pack from any docs site

```bash
export CONTEXT_DEV_API_KEY=...        # from https://context.dev (site crawler)
stacks build orm.drizzle.team --name drizzle --licence Apache-2.0
stacks export-web drizzle             # emit chunked JSON for the in-browser engine
```

### 5. Reproduce the benchmark (no key)

```bash
python bench/run.py                   # regenerates site/src/data/benchmark.json + bench/results.md
```

---

## Where the data lives

The **persistent Relate stores** — single files, inspectable by judges:

| Pack | File | Source docs | Licence |
|------|------|-------------|---------|
| aisdk | `packs/aisdk.rl` (17 MB) | ai-sdk.dev | Apache-2.0 |
| drizzle | `packs/drizzle.rl` (11 MB) | orm.drizzle.team | Apache-2.0 |
| fastmcp | `packs/fastmcp.rl` (15 MB) | gofastmcp.com | Apache-2.0 |
| typer | `packs/typer.rl` (4.5 MB) | typer.tiangolo.com | MIT |

Inspect any of them directly: `stacks stats drizzle` or `stacks cypher drizzle "<query>"`.
The same graphs, chunked for the browser engine, live in `site/public/packs/<pack>/`.

---

## Does the graph actually help? (benchmarks)

- **Multi-hop recall@8: 0.67 → 0.85 (+18 pts)** — one graph hop over 152 questions across 4 packs.
  Single-hop is a wash by design (0.91 → 0.91); the graph earns its keep where the answer lives a hop away.
  Reproduce with `python bench/run.py`.
- **Grounding (100 recorded answers, AI-only vs AI+Relate):** AI+Relate grounded better **79%** of the
  time and cited a real documentation section in **99%** of answers, versus **0%** without it.

---

## How it works

```
docs site  ──►  stacks build  ──►  packs/<name>.rl   ──►  agent walks it
(context.dev)   (fetch·parse·      (one Relate          • in the browser (Relate WASM, /app)
                 extract·load)      single-file store)    • over MCP (stacks mcp)
                                                          • from the CLI (stacks query/cypher)
```

**Code map:** `src/stacks/` — `fetch.py` (crawl via context.dev) · `parse.py` + `extract.py` (markdown →
ontology) · `load.py` (write the `.rl` graph) · `service.py` + `queries.py` (ranked find + graph walks) ·
`mcp_server.py` (FastMCP tools) · `cli.py` (the `stacks` CLI). `site/` — the Astro app + in-browser Relate
engine. `bench/run.py` — the retrieval benchmark.

## Tech

Relate (Neo4j embedded graph DB, via `relate-db` + WASM) · MCP (FastMCP) · Python (Typer) ·
Astro + TypeScript · Cytoscape (graph UI) · Groq (the live AI showdown).

## License

Code: MIT. Each docs pack keeps its source documentation's licence (see the table above).
