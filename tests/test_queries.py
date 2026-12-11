import pytest
from stacks.service import QueryService


@pytest.fixture
def svc(pack):
    return QueryService(pack.parent)


def test_find(svc):
    rows = svc.find("demo", "open a store", k=5)
    assert rows
    assert any("store" in (r["heading"] or "").lower() for r in rows)


def test_read(svc, graph):
    sec = next(s for s in graph.nodes["Section"] if "connect" in s["heading"].lower())
    r = svc.read("demo", sec["id"])
    assert r and r["heading"]
    assert any(c.get("code") for c in r["code"])


def test_symbol(svc):
    s = svc.symbol("demo", "db.connect")
    assert s and s["name"]
    assert any("db.open" in x for x in (s.get("replaced_by") or []))


def test_expand(svc, graph):
    sec = next(s for s in graph.nodes["Section"] if s["anchor"] == "prerequisites")
    r = svc.expand("demo", sec["id"])
    assert r is not None


def test_deprecated_recipe(svc):
    # db.connect is used in a code block and deprecated -> should appear
    rows = svc.deprecated("demo")
    assert any("db.connect" in (r["deprecated"] or "") for r in rows), rows


def test_cypher_rejects_writes(svc):
    with pytest.raises(ValueError):
        svc.cypher("demo", "CREATE (n:Hack) RETURN n LIMIT 1")
    with pytest.raises(ValueError):
        svc.cypher("demo", "MATCH (n) RETURN n")  # missing LIMIT


def test_cypher_allows_read(svc):
    rows = svc.cypher("demo", "MATCH (p:Pack) RETURN p.name AS n LIMIT 1")
    assert rows and rows[0]["n"] == "demo"
