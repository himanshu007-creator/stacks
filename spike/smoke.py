"""Spike smoke tests for Stacks (plan.md 6.1). Run: python spike/smoke.py
Covers S1-S5 (no API key needed). S6-S9 need relate CLI / CONTEXT_DEV_API_KEY
and are checked separately; S10/S11 are browser/MCP-availability checks.
Each check prints PASS/FAIL with real output. ponytail: one file, asserts inline.
"""
import time, tempfile, os, sys
import relate

results = []
def check(name, fn):
    try:
        detail = fn()
        results.append((name, "PASS", detail))
        print(f"[PASS] {name}: {detail}")
    except Exception as e:
        results.append((name, "FAIL", repr(e)))
        print(f"[FAIL] {name}: {e!r}")

def s1():
    c = relate.connect(":memory:")
    row = c.execute("RETURN 1 AS ok").single()
    assert row == {"ok": 1}, row
    c.close()
    return f"import relate + execute RETURN 1 -> {row}"

def s2():
    c = relate.connect(":memory:")
    c.execute("CREATE INDEX FOR (n:Section) ON (n.id)")
    c.autocommit = False
    nodes = [{"id": f"n{i}", "v": i} for i in range(10_000)]
    # 20k rels from 10k nodes: each node -> +1 and -> +2 (mod), all endpoints exist
    rels = ([{"f": f"n{i}", "t": f"n{(i+1)%10_000}"} for i in range(10_000)]
            + [{"f": f"n{i}", "t": f"n{(i+2)%10_000}"} for i in range(10_000)])
    t0 = time.time()
    for i in range(0, len(nodes), 1000):
        c.execute("UNWIND $rows AS r CREATE (n:Section) SET n = r", {"rows": nodes[i:i+1000]})
    c.commit()
    # need an index or MATCH will be O(n); create one first then rels
    for i in range(0, len(rels), 1000):
        c.execute(
            "UNWIND $rows AS r MATCH (a:Section {id:r.f}),(b:Section {id:r.t}) CREATE (a)-[:NEXT]->(b)",
            {"rows": rels[i:i+1000]},
        )
    c.commit()
    dt = time.time() - t0
    n = c.execute("MATCH (n:Section) RETURN count(n) AS c").single()["c"]
    m = c.execute("MATCH ()-[r:NEXT]->() RETURN count(r) AS c").single()["c"]
    c.close()
    assert n == 10_000 and m == 20_000, (n, m)
    assert dt < 30, f"too slow: {dt:.1f}s"
    return f"10k nodes + 20k rels in {dt:.1f}s (counts {n}/{m})"

def s3():
    c = relate.connect(":memory:")
    c.execute("CREATE INDEX FOR (n:Section) ON (n.id)")
    c.execute("UNWIND $r AS x CREATE (n:Section) SET n=x", {"r": [{"id": f"s{i}"} for i in range(1000)]})
    row = c.execute("MATCH (n:Section {id:$id}) RETURN n.id AS id", {"id": "s500"}).single()
    c.close()
    assert row == {"id": "s500"}, row
    return "CREATE INDEX FOR (n:Label) ON (n.prop) accepted; MATCH by id works"

def s4():
    c = relate.connect(":memory:")
    c.execute("UNWIND $r AS x CREATE (n:T) SET n=x", {"r": [{"id": i} for i in range(3)]})
    cur = c.execute("MATCH (n:T) RETURN n.id AS id ORDER BY id")
    rows = cur.fetchall()
    c.close()
    assert rows == [{"id": 0}, {"id": 1}, {"id": 2}], rows
    return f"cursor.fetchall() -> list of dicts: {rows}"

def s5():
    c = relate.connect(":memory:")
    c.execute("CREATE INDEX FOR (n:P) ON (n.id)")
    # chain p0->p1->...->p6
    c.execute("UNWIND $r AS x CREATE (n:P) SET n=x", {"r": [{"id": f"p{i}"} for i in range(7)]})
    c.execute(
        "UNWIND $r AS x MATCH (a:P {id:x.f}),(b:P {id:x.t}) CREATE (a)-[:LINKS_TO]->(b)",
        {"r": [{"f": f"p{i}", "t": f"p{i+1}"} for i in range(6)]},
    )
    sp = c.execute(
        "MATCH (a:P {id:'p0'}),(b:P {id:'p6'}) "
        "MATCH p=shortestPath((a)-[:LINKS_TO*..12]->(b)) "
        "RETURN [n IN nodes(p) | n.id] AS steps"
    ).single()
    vl = c.execute("MATCH (a:P {id:'p0'})-[:LINKS_TO*1..6]->(q:P) RETURN count(DISTINCT q) AS c").single()
    c.close()
    assert sp["steps"] == [f"p{i}" for i in range(7)], sp
    assert vl["c"] == 6, vl
    return f"shortestPath -> {sp['steps']}; *1..6 reaches {vl['c']} nodes"

if __name__ == "__main__":
    for name, fn in [("S1", s1), ("S2", s2), ("S3", s3), ("S4", s4), ("S5", s5)]:
        check(name, fn)
    failed = [r for r in results if r[1] == "FAIL"]
    sys.exit(1 if failed else 0)
