---
name: stacks
description: >
  Answer questions about a library that has a Stacks pack by walking its docs
  graph instead of guessing. Use for any "how do I / is it supported / what
  changed / what are the caveats" question about a library whose docs are
  packaged (e.g. relate, contextdev). Prevents outdated-code answers.
---

# Stacks — walk a docs graph before you write code

A Stacks pack is one Relate `.rl` file modelling a docs site: Pages, Sections,
CodeBlocks, Symbols, Caveats, Terms, and the edges between them. Query it over
MCP rather than recalling the library from training.

## When to use
Any question about a library that has a pack: usage, whether something is
supported, prerequisites, warnings, deprecations, or what examples exist.
**Always check caveats before writing code that uses a symbol.**

## Call sequence
1. `find(pack, query)` → ranked sections with ids.
2. `read(pack, section_id)` → heading, text, code, caveats, prev/next.
3. Then one of:
   - `expand(pack, section_id)` → linked pages, related caveats, prerequisites
     (the step keyword search can't do).
   - `symbol(pack, name)` → where defined, caveats, what it's replaced by, examples.
4. For deprecations across the pack: `deprecated(pack)`.
5. Reading order between pages: `prereqs(pack, page_id)`, `path(pack, from, to)`.
6. Escape hatch: `cypher(pack, query)` — read-only, must include `LIMIT`.

## Schema (labels / edges you can traverse)
Nodes: `Pack, Page, Section, CodeBlock, Symbol, Caveat, Term`.
Edges: `HAS_PAGE, CHILD_OF, HAS_SECTION, SUBSECTION_OF, NEXT, LINKS_TO, PREREQ,
HAS_CODE, DEFINES, MENTIONS, USES, MEMBER_OF, DEPRECATED_BY, HAS_CAVEAT, ABOUT,
HITS`.

## Questions only the graph answers (recipes)
Caveats about a symbol:
```cypher
MATCH (y:Symbol {norm:$norm})<-[:ABOUT]-(k:Caveat) RETURN k.kind, k.text LIMIT 20
```
Examples still using a deprecated symbol:
```cypher
MATCH (c:CodeBlock)-[:USES]->(y:Symbol)-[:DEPRECATED_BY]->(r:Symbol)
MATCH (s:Section)-[:HAS_CODE]->(c)
RETURN y.name AS deprecated, r.name AS use_instead, s.url LIMIT 50
```
What to read first:
```cypher
MATCH (p:Page {id:$id})-[:PREREQ*1..6]->(q:Page) RETURN DISTINCT q.title, q.url
```

## Zero-code path (native Relate MCP)
A pack can also be served directly without Stacks:
```
claude mcp add relate -- relate serve --mcp stdio --database ./packs/relate.rl --read-only
```
That exposes `read_cypher` and `get_schema`; use the schema and recipes above.
Stacks' own server adds the task-level tools so you need fewer calls.
