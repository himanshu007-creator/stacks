"""Export real pack data for the website (/app chunks, tracker graph, demo,
pack metadata, benchmark numbers). All offline, no API key. Rule 4: only export
web data for packs whose licence allows redistribution.

All reads go through ONE QueryService so each .rl file has a single open
connection (relate allows only one per file)."""
from __future__ import annotations
import json
import re
import time
from pathlib import Path

from .load import REL_ENDPOINTS
from .service import QueryService

SECTION_TEXT_CAP = 1500

_EMOJI = re.compile("[\U0001F000-\U0001FAFF☀-➿←-⇿⬀-⯿]")


def clean_md(s: str) -> str:
    """Render inline markdown to plain text for display (1.5): drop backticks,
    emphasis and link syntax, decorative emoji, and glossary word-doubling."""
    if not s:
        return ""
    s = s.replace("\\_", "_").replace("\\*", "*").replace("\\`", "`")  # unescape md escapes
    s = re.sub(r"`([^`]*)`", r"\1", s)                      # inline code
    s = re.sub(r"(?<![A-Za-z0-9])[_*]{1,3}([^_*]+?)[_*]{1,3}(?![A-Za-z0-9])", r"\1", s)  # emphasis
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)          # links -> text
    s = _EMOJI.sub("", s)
    s = re.sub(r"\b([A-Za-z]{4,})\1\b", r"\1", s)           # "transactiontransaction" glossary dup
    s = re.sub(r"[ \t]+", " ", s).strip()
    return s
PRESETS = {
    "fastmcp": ["run an mcp server", "deploy a server", "cli commands", "write a tool",
                "authentication", "connect a client", "test a server", "server transport"],
    "drizzle": ["select query", "define a schema", "run migrations", "join tables",
                "insert data", "relations", "where filter", "transactions"],
    "aisdk": ["stream text", "generate text", "tool calling", "use anthropic",
              "structured output", "build an agent", "chat messages", "embeddings"],
    "typer": ["how do I add a CLI argument?", "how do I give a CLI argument a default value?",
              "how do I read a CLI argument from an environment variable?", "how do I add help text to a CLI argument?",
              "what is typer.Option?", "how do I use typer.run?", "how do I hide an env var from the help text?",
              "how do I group CLI arguments into help panels?"],
    "relate": ["open a single file store", "how do I run relate in the browser?", "connect relate over MCP to Claude Code",
               "read a store read-only while a writer commits", "back up a single-file store",
               "rules when one process is the writer", "create the memory store for agent memory",
               "choose a single-file or directory store layout"],
    "contextdev": ["scrape a page to markdown", "map the URLs of a site", "how do credits work?", "what is the answer shape?",
                   "set up an API key", "crawl a documentation site", "main content only option", "rate limits for scraping"],
}
WEB_LABELS = ["Pack", "Page", "Section", "CodeBlock", "Symbol", "Caveat", "Term"]
WEB_RELS = list(REL_ENDPOINTS) + ["LINKS_TO"]


def export_web(svc: QueryService, pack: str, out_root: Path) -> dict:
    """Chunked JSON of a pack for the in-browser Relate engine (plan 5C)."""
    out = out_root / pack
    out.mkdir(parents=True, exist_ok=True)
    manifest = {"pack": pack, "nodes": {}, "rels": {}, "files": []}
    total = 0
    for lbl in WEB_LABELS:
        rows = svc.rows(pack, f"MATCH (n:{lbl}) RETURN properties(n) AS p")
        data = []
        for r in rows:
            p = dict(r["p"])
            if lbl == "Section":
                if "heading" in p:
                    p["heading"] = clean_md(p["heading"])
                if "text" in p:
                    p["text"] = clean_md((p["text"] or ""))[:SECTION_TEXT_CAP]
            elif lbl == "Caveat" and "text" in p:
                p["text"] = clean_md(p["text"])
            elif lbl == "Symbol" and "name" in p:
                p["name"] = clean_md(p["name"])
            data.append(p)
        fn = f"nodes-{lbl}.json"
        (out / fn).write_text(json.dumps(data, separators=(",", ":")))
        manifest["nodes"][lbl] = len(data)
        manifest["files"].append(fn)
        total += (out / fn).stat().st_size
    for rtype in WEB_RELS:
        # Term nodes key on `text`, not `id`; HITS starts at a Term.
        rows = svc.rows(pack,
            f"MATCH (a)-[x:{rtype}]->(b) RETURN coalesce(a.id, a.text) AS f, "
            f"b.id AS t, coalesce(b.name, b.text) AS tk, properties(x) AS p")
        data = [{"f": r["f"], "t": (r["t"] if r["t"] is not None else r["tk"]),
                 "p": dict(r["p"]) if r["p"] else {}} for r in rows]
        fn = f"rels-{rtype}.json"
        (out / fn).write_text(json.dumps(data, separators=(",", ":")))
        manifest["rels"][rtype] = len(data)
        manifest["files"].append(fn)
        total += (out / fn).stat().st_size
    manifest["bytes"] = total
    (out / "manifest.json").write_text(json.dumps(manifest, indent=0))
    return manifest


def tracker_graph(svc: QueryService, pack: str, seed_query: str, limit: int = 30, anon: bool = False) -> dict:
    hits = svc.find(pack, seed_query, k=6)
    ids: list[str] = []
    for h in hits:
        if h["id"] not in ids:
            ids.append(h["id"])
        for nb in svc.neighbours(pack, h["id"], limit=6):
            if nb not in ids:
                ids.append(nb)
    ids = ids[:limit]
    nodes = []
    for sid in ids:
        r = svc.rows(pack,
            "MATCH (s:Section {id:$id}) "
            "OPTIONAL MATCH (s)-[:DEFINES|MENTIONS]->(y:Symbol) "
            "OPTIONAL MATCH (s)-[:HAS_CAVEAT]->(k:Caveat) "
            "RETURN s.heading AS heading, s.url AS url, "
            "collect(DISTINCT y.name)[..1] AS sym, count(DISTINCT k) AS caveats",
            {"id": sid})
        if not r:
            continue
        row = r[0]
        # anon: licence-safe — expose structure (kind, caveat count) but no docs text
        heading = ("section" if anon else clean_md(row["heading"]))
        symbol = None if anon else (row["sym"][0] if row["sym"] else None)
        nodes.append({"id": sid, "heading": heading, "url": (None if anon else row["url"]),
                      "symbol": symbol, "caveats": row["caveats"]})
    idset = {n["id"] for n in nodes}
    edges = []
    for sid in idset:
        for row in svc.rows(pack,
            "MATCH (s:Section {id:$id})-[e:LINKS_TO|NEXT|SUBSECTION_OF]->(t:Section) "
            "RETURN t.id AS t, type(e) AS ty", {"id": sid}):
            if row["t"] in idset:
                edges.append({"f": sid, "t": row["t"], "ty": row["ty"]})
    return {"pack": pack, "nodes": nodes, "edges": edges}


def demo_questions(svc: QueryService, pack: str, questions: list[str]) -> list[dict]:
    out = []
    for q in questions:
        t0 = time.perf_counter()
        hits = svc.find(pack, q, k=5)
        dt = (time.perf_counter() - t0) * 1000
        top = svc.read(pack, hits[0]["id"]) if hits else None
        exp = svc.expand(pack, hits[0]["id"]) if hits else None
        out.append({"q": q, "ms": round(dt, 2),
                    "hits": [{"id": h["id"], "heading": h["heading"], "page": h["page"],
                              "url": h["url"], "score": h["score"]} for h in hits],
                    "top": _trim_read(top), "expand": exp})
    return out


def _trim_read(r: dict | None) -> dict | None:
    if not r:
        return None
    return {"heading": clean_md(r["heading"]), "url": r["url"], "text": clean_md((r["text"] or ""))[:600],
            "code": [c for c in r["code"] if c.get("code")][:2],
            "caveats": [{**k, "text": clean_md(k.get("text", ""))} for k in r["caveats"] if k.get("text")][:3]}


def packs_meta(svc: QueryService, packs_dir: Path) -> list[dict]:
    out = []
    for p in sorted(packs_dir.glob("*.rl")):
        name = p.stem
        meta = svc.rows(name,
            "MATCH (p:Pack) RETURN p.name AS name, p.source_url AS source_url, "
            "p.licence AS licence, p.page_count AS pages, p.built_at AS built_at")[0]
        counts = {lbl.lower(): svc.rows(name, f"MATCH (n:{lbl}) RETURN count(n) AS c")[0]["c"]
                  for lbl in ("Section", "Symbol", "Caveat", "CodeBlock")}
        edges = svc.rows(name, "MATCH ()-[r]->() RETURN count(r) AS c")[0]["c"]
        out.append({**meta, **counts, "edges": edges})
    return out


def graph_answers(svc: QueryService, pack: str) -> list[dict]:
    """Real results for 'questions only the graph answers' (plan 1.4)."""
    out: list[dict] = []

    # 1. examples still using a deprecated symbol
    dep = svc.rows(pack,
        "MATCH (c:CodeBlock)-[:USES]->(y:Symbol)-[:DEPRECATED_BY]->(r:Symbol) "
        "MATCH (s:Section)-[:HAS_CODE]->(c) "
        "RETURN y.name AS deprecated, r.name AS use_instead, s.heading AS section, s.url AS url LIMIT 5")
    out.append({"q": "Which examples use a deprecated symbol?",
                "cypher": "MATCH (c:CodeBlock)-[:USES]->(y:Symbol)-[:DEPRECATED_BY]->(r:Symbol)\nMATCH (s:Section)-[:HAS_CODE]->(c)\nRETURN y.name, r.name, s.url",
                "rows": dep})

    # 2. caveats about a symbol (pick a symbol that has one)
    sym = svc.rows(pack,
        "MATCH (y:Symbol)<-[:ABOUT]-(k:Caveat) RETURN y.name AS name, y.norm AS norm, count(k) AS c "
        "ORDER BY c DESC LIMIT 1")
    if sym:
        norm = sym[0]["norm"]
        cav = svc.rows(pack,
            "MATCH (y:Symbol {norm:$n})<-[:ABOUT]-(k:Caveat) RETURN k.kind AS kind, k.text AS text LIMIT 4",
            {"n": norm})
        out.append({"q": f"What warnings apply to `{sym[0]['name']}`?",
                    "cypher": "MATCH (y:Symbol {norm:$norm})<-[:ABOUT]-(k:Caveat)\nRETURN k.kind, k.text",
                    "rows": cav})

    # 3. orphan pages (zero in-degree on LINKS_TO)
    orph = svc.rows(pack,
        "MATCH (p:Page) WHERE NOT ( ()-[:LINKS_TO]->(:Section)<-[:HAS_SECTION]-(p) ) "
        "AND NOT ( ()-[:LINKS_TO]->(p) ) RETURN p.title AS title, p.url AS url LIMIT 5")
    out.append({"q": "Which pages are orphans (nothing links in)?",
                "cypher": "MATCH (p:Page) WHERE NOT (()-[:LINKS_TO]->(p))\nRETURN p.title, p.url",
                "rows": orph})
    return out


def parse_benchmark(results_md: Path) -> dict:
    text = results_md.read_text() if results_md.exists() else ""
    tables: dict[str, dict] = {}
    current = None
    for line in text.splitlines():
        m = re.match(r"##\s+(.*?)\s*\(", line)
        if m:
            current = m.group(1).strip()
            tables[current] = {}
        row = re.match(r"\|\s*(all|single|multi)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|", line)
        if row and current:
            tables[current][row.group(1)] = {
                "a5": float(row.group(2)), "b5": float(row.group(3)),
                "a8": float(row.group(4)), "b8": float(row.group(5))}
    return tables


def export_all(packs_dir: Path, site_dir: Path, repo_root: Path) -> dict:
    data_dir = site_dir / "src" / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    svc = QueryService(packs_dir)

    packs = packs_meta(svc, packs_dir)
    (data_dir / "packs.json").write_text(json.dumps(packs, indent=2))

    tracker_pack = next((n for n in ("drizzle", "fastmcp", "aisdk", "typer") if (packs_dir / f"{n}.rl").exists()), packs[0]["name"])
    graph = tracker_graph(svc, tracker_pack, "select query schema join")
    (data_dir / "graph.json").write_text(json.dumps(graph, separators=(",", ":")))

    # a neighbourhood graph per pack for its page (anon labels unless committable)
    seeds = {"fastmcp": "run an mcp server tool", "drizzle": "select query schema",
             "aisdk": "stream text tool calling", "typer": "add a CLI argument option",
             "relate": "open a single file store read only", "contextdev": "scrape a page map a site"}
    for p in packs:
        name = p["name"]
        committable = p.get("licence") and p["licence"] != "UNKNOWN"
        g = tracker_graph(svc, name, seeds.get(name, "get started guide"), limit=28, anon=not committable)
        (data_dir / f"graph-{name}.json").write_text(json.dumps(g, separators=(",", ":")))

    qs = ["how do I add a CLI argument?",
          "how do I give a CLI argument a default value?",
          "how do I read a CLI argument from an environment variable?",
          "how do I add help text to a CLI argument?",
          "what is typer.Option?",
          "how do I use typer.run?"]
    (data_dir / "demo.json").write_text(json.dumps(
        {"pack": tracker_pack, "items": demo_questions(svc, tracker_pack, qs)}, indent=0))

    (data_dir / "benchmark.json").write_text(
        json.dumps(parse_benchmark(repo_root / "bench" / "results.md"), indent=2))

    (data_dir / "graph_answers.json").write_text(
        json.dumps(graph_answers(svc, tracker_pack), indent=0))

    # preset questions per pack (for /app and record-ai), mirrors site copy.ts
    pub = site_dir / "public" / "data"; pub.mkdir(parents=True, exist_ok=True)
    (pub / "presets.json").write_text(json.dumps(PRESETS, indent=2))

    web = {}
    for name in ("fastmcp", "drizzle", "aisdk", "typer"):  # Rule 4: committable (Apache/MIT) packs only
        if (packs_dir / f"{name}.rl").exists():
            web[name] = export_web(svc, name, site_dir / "public" / "packs")

    return {"packs": [p["name"] for p in packs], "tracker": tracker_pack,
            "graph_nodes": len(graph["nodes"]), "web_bytes": {k: v["bytes"] for k, v in web.items()}}
