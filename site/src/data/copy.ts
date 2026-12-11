// Shared copy. The one-sentence definition appears verbatim on the landing and
// the docs page (GEO: identical wording in the first 100 words).
// Lead with Relate's core concept: docs become a graph the agent WALKS.
export const DEFINITION =
  "Stacks turns any documentation site into a Relate graph your coding agent walks — pages, sections and symbols linked by their prerequisites, caveats and deprecations. Walking those links, the agent finds what keyword search misses and answers from the current docs instead of stale training data.";

// 2-3 curated starter questions per pack for the "try it" page. Each is chosen to
// show the graph walking (to a caveat, a prerequisite, or a deprecation) — not just
// matching a keyword. A couple are version gotchas where plain AI tends to answer
// from an older major. Used in /app empty-state + hint chips.
export const EXAMPLES: Record<string, string[]> = {
  aisdk: [
    "stream text",
    "what property defines a tool's input schema in AI SDK 5?",
    "what should I read before building an agent?",
  ],
  drizzle: [
    "define a schema",
    "the recommended way to infer a table's row select type",
    "how do I run migrations, and what must I set up first?",
  ],
  fastmcp: [
    "write a tool",
    "what transport serves a FastMCP server over HTTP?",
    "run an mcp server — what do I need first?",
  ],
  typer: [
    "how do I add a CLI argument?",
    "hide an option's env var from the --help output",
    "the recommended way to declare a Typer parameter",
  ],
};

export const QUICKSTART = [
  { cmd: "git clone https://github.com/himanshu007-creator/stash && cd stash", out: "the Stacks repo" },
  { cmd: "pip install -e .", out: "installs the stacks CLI (Python 3.10+)" },
  { cmd: 'stacks query typer "add a CLI argument"', out: "ranked sections, no API key" },
];

export const INSTALL: Record<string, { cmd: string; note: string }[]> = {
  pip: [{ cmd: "git clone https://github.com/himanshu007-creator/stash\ncd stash && pip install -e .", note: "Python 3.10+ (not yet on PyPI)" },
        { cmd: 'stacks query typer "add a CLI argument"', note: "runs offline" }],
  "Claude Code": [{ cmd: "# after installing from source (above) — the server is not published\nclaude mcp add stacks -- stacks mcp", note: "works locally, not on a registry" },
                  { cmd: "# ask: 'use stacks to check the drizzle pack'", note: "agent calls find/read/expand" }],
  Cursor: [{ cmd: '// .cursor/mcp.json — stacks must be installed from source first\n{ "mcpServers": { "stacks": { "command": "stacks", "args": ["mcp"] } } }', note: "then reload" }],
  "native Relate": [{ cmd: "# needs the relate CLI installed; zero-code path\nclaude mcp add relate -- \\\n  relate serve --mcp stdio --database ./packs/drizzle.rl --read-only", note: "uses skill/SKILL.md (ships in the repo, not published)" }],
};

// Preset questions per pack (shown as chips in /app Ask + Compare).
export const PRESETS: Record<string, string[]> = {
  fastmcp: ["run an mcp server", "deploy a server", "cli commands", "write a tool",
            "authentication", "connect a client", "test a server", "server transport"],
  drizzle: ["select query", "define a schema", "run migrations", "join tables",
            "insert data", "relations", "where filter", "transactions"],
  aisdk: ["stream text", "generate text", "tool calling", "use anthropic",
          "structured output", "build an agent", "chat messages", "embeddings"],
  typer: [
    "how do I add a CLI argument?",
    "how do I give a CLI argument a default value?",
    "how do I read a CLI argument from an environment variable?",
    "how do I add help text to a CLI argument?",
    "what is typer.Option?",
    "how do I use typer.run?",
    "how do I hide an env var from the help text?",
    "how do I group CLI arguments into help panels?",
  ],
  relate: [
    "open a single file store",
    "how do I run relate in the browser?",
    "connect relate over MCP to Claude Code",
    "read a store read-only while a writer commits",
    "back up a single-file store",
    "rules when one process is the writer",
    "create the memory store for agent memory",
    "choose a single-file or directory store layout",
  ],
  contextdev: [
    "scrape a page to markdown",
    "map the URLs of a site",
    "how do credits work?",
    "what is the answer shape?",
    "set up an API key",
    "crawl a documentation site",
    "main content only option",
    "rate limits for scraping",
  ],
};

// Honest status of every feature (V4 step 1). One of three groups.
export const STATUS: { group: "works" | "local" | "planned"; label: string; items: string[] }[] = [
  { group: "works", label: "Works now", items: [
    "Query a committed pack offline — stacks query / show / cypher / stats",
    "Run the real Relate WASM engine in the browser — /app",
    "Build a pack from any docs site — stacks build (needs CONTEXT_DEV_API_KEY)",
    "Reproducible benchmark — python bench/run.py (no key)",
    "4 committed packs: fastmcp, drizzle, aisdk, typer",
  ] },
  { group: "local", label: "Works locally — not published", items: [
    "The CLI — install from source (git clone … && pip install -e .); not on PyPI",
    "MCP server — stacks mcp, run from the cloned repo; not on any registry",
    "Agent skill — skill/SKILL.md ships in the repo; not published",
  ] },
  { group: "planned", label: "Planned — not built", items: [
    "Publish the CLI to PyPI and the MCP server to a registry",
    "stacks refresh / lint / pull (change tracking)",
    "One unified search across all packs in /app",
    "Recorded AI-comparison column (needs a model key via stacks record-ai)",
  ] },
];

export interface FAQ { q: string; a: string; }
export const FAQ: FAQ[] = [
  { q: "What is Stacks?",
    a: "Stacks turns a documentation site into one Relate graph file (a pack). A coding agent connects over MCP and answers by walking the graph — finding a section, then following its prerequisites, warnings, linked pages and examples — instead of guessing from stale training data." },
  { q: "Do I need an API key to use a pack?",
    a: "No. Building a pack needs a Context.dev key, but querying, the MCP server and the benchmark all run fully offline on the committed .rl files. No network calls at run time." },
  { q: "How is this different from searching scraped docs chunks?",
    a: "Keyword search over chunks finds text that shares words with your question. A graph also returns what links to that section — the caveat attached to a symbol, the prerequisite page, the example that uses a deprecated call — even when it shares no keywords. That is what the benchmark measures." },
  { q: "Why Relate, and in which mode?",
    a: "Single-file mode. One .rl file per docs site is the unit you build, commit, attach to a release and point an agent at with one read-only command. The whole graph lives in memory, which keeps packs fast and portable." },
  { q: "Which docs can I turn into a pack?",
    a: "Any documentation site. Stacks maps and scrapes it with Context.dev, then extracts structure deterministically — no model, reproducible builds. Three packs ship: relate, contextdev and typer." },
  { q: "Can I redistribute a pack?",
    a: "Only if the source docs' licence allows it. Each committed pack stores its licence on its Pack node; packs whose licence is unclear ship as a one-line build command instead." },
  { q: "Does it keep up when the docs change?",
    a: "Rebuild the pack — the disk cache means an unchanged page costs nothing, so a refresh only pays for what moved. Change tracking is on the roadmap." },
  { q: "How do I add my own library?",
    a: "Run `stacks build docs.yourlib.com --name yourlib --cli-name yourlib` with a Context.dev key set. It writes packs/yourlib.rl, which your agent can read immediately." },
];
