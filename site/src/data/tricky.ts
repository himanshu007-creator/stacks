// Curated "stump the AI" questions per pack — version-specific gotchas where a
// web-searching model tends to answer from an older major version or conflate
// two libraries, while the current docs (in the Relate pack) have the exact answer.
// `expect` is the current-correct detail (used to label "why Relate wins"); the live
// comparator judges against the section the WASM graph actually retrieved.
export interface Tricky {
  q: string;
  trap: string;      // one line: why plain/web AI gets this wrong
  expect: string;    // the current-correct answer detail
}

export const TRICKY: Record<string, Tricky[]> = {
  aisdk: [
    { q: "In AI SDK 5, what property defines a tool's input schema — parameters or inputSchema?",
      trap: "Most answers say `parameters` — that was AI SDK 4. v5 renamed it.",
      expect: "`inputSchema` (renamed from `parameters` in v5)" },
    { q: "In AI SDK 5, how do you turn useChat UIMessages into messages for streamText?",
      trap: "AI often says convertToCoreMessages — the v4 name.",
      expect: "`convertToModelMessages()` (v4's `convertToCoreMessages` is gone)" },
    { q: "In AI SDK 5, which package exports the useChat hook?",
      trap: "AI frequently says `ai/react` — that export was removed.",
      expect: "`@ai-sdk/react`" },
    { q: "In AI SDK 5, what field on the usage object holds the output token count?",
      trap: "AI usually says completionTokens (OpenAI/v4 naming).",
      expect: "`outputTokens` (on `usage`; `completionTokens` is gone)" },
  ],
  drizzle: [
    { q: "In Drizzle ORM, what is the recommended helper to infer a table's row select type?",
      trap: "AI often reaches for the deprecated `InferModel`.",
      expect: "`table.$inferSelect` (and `$inferInsert`); `InferModel` is deprecated" },
    { q: "In Drizzle with Postgres, which column builder gives an identity primary key instead of serial?",
      trap: "AI defaults to `serial()`, which the docs now advise against.",
      expect: "`integer().generatedAlwaysAsIdentity()`" },
    { q: "To use db.query relational queries in Drizzle, what must you pass to the drizzle() initializer?",
      trap: "AI forgets the schema argument, so db.query is undefined at runtime.",
      expect: "the `{ schema }` option: `drizzle(client, { schema })`" },
    { q: "In Drizzle, how do you upsert — insert and update columns on conflict?",
      trap: "AI invents `.onDuplicateKeyUpdate` (MySQL) for Postgres.",
      expect: "`.onConflictDoUpdate({ target, set })` (Postgres/SQLite)" },
  ],
  fastmcp: [
    { q: "In FastMCP, what transport string do you pass to mcp.run() to serve over HTTP?",
      trap: "AI says `sse` (deprecated) or conflates the MCP SDK's 1.0 FastMCP.",
      expect: "`transport=\"http\"` (streamable HTTP); SSE is deprecated" },
    { q: "In FastMCP, how does a tool function access the MCP context?",
      trap: "AI invents globals; it's a typed parameter.",
      expect: "annotate a parameter `ctx: Context` (injected automatically)" },
    { q: "In FastMCP, how do you compose another FastMCP server into a parent server?",
      trap: "AI makes up router APIs from other frameworks.",
      expect: "`mcp.mount(subserver)` (live) or `import_server()` (static copy)" },
    { q: "In FastMCP, what decorator exposes a function as a resource with a URI template?",
      trap: "AI confuses resources with tools.",
      expect: "`@mcp.resource(\"data://{id}\")` with the param in the function signature" },
  ],
  typer: [
    { q: "In Typer, how do you let a CLI option read its value from an environment variable?",
      trap: "AI reaches for os.environ or argparse patterns.",
      expect: "`typer.Option(envvar=\"NAME\")`" },
    { q: "In Typer, how do you hide an option's environment variable from the --help output?",
      trap: "AI guesses `hidden=True`, which hides the whole option.",
      expect: "`show_envvar=False` on `typer.Option(...)`" },
    { q: "In Typer, what is the current recommended way to declare a parameter — default-value style or Annotated?",
      trap: "AI shows the old `name: str = typer.Option(...)` default style.",
      expect: "`Annotated[str, typer.Option(...)]` (the recommended style)" },
    { q: "In Typer, how do you run a single-command app without creating a Typer() instance?",
      trap: "AI builds a full app() + command boilerplate.",
      expect: "`typer.run(main)`" },
  ],
};
