def _syms(graph):
    return {r["norm"]: r for r in graph.nodes.get("Symbol", [])}


def test_symbol_kinds(graph):
    syms = _syms(graph)
    assert syms["db.connect"]["kind"] in ("method", "function")
    assert syms["store"]["kind"] == "class"
    assert syms["server.port"]["kind"] == "config_key"
    assert any(s["kind"] == "endpoint" for s in syms.values())
    assert "demo serve" in syms and syms["demo serve"]["kind"] == "cli_command"
    assert "--port" in syms and syms["--port"]["kind"] == "cli_flag"


def test_defines_and_mentions(graph):
    assert graph.rels.get("DEFINES"), "no DEFINES"
    assert graph.rels.get("MENTIONS"), "no MENTIONS"
    assert graph.rels.get("USES"), "no USES"


def test_member_of(graph):
    # db.connect -> db ; --port -> demo serve
    pairs = {(r["from"], r["to"]) for r in graph.rels.get("MEMBER_OF", [])}
    assert any(f.startswith(("method:", "function:")) and f.endswith("db.connect") for f, _ in pairs)
    assert any("--port" in f for f, _ in pairs)


def test_deprecated_by(graph):
    pairs = {(r["from"], r["to"]) for r in graph.rels.get("DEPRECATED_BY", [])}
    assert any("db.connect" in f and "db.open" in t for f, t in pairs), pairs


def test_prereq_only_from_prereq_sections(graph):
    # guide has a Prerequisites section linking to install -> PREREQ edge
    assert graph.rels.get("PREREQ"), "no PREREQ"


def test_term_weights(graph):
    # defined-symbol terms should outweigh body-only terms
    hits = graph.rels.get("HITS", [])
    assert hits and all(h["props"]["w"] >= 1 for h in hits)
    assert any(h["props"]["w"] >= 3 for h in hits)
