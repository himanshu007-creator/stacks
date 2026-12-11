import relate


def test_counts_match_ir(graph, pack):
    c = relate.connect(str(pack))
    try:
        for label, rows in graph.nodes.items():
            n = c.execute(f"MATCH (n:{label}) RETURN count(n) AS c").single()["c"]
            assert n == len(rows), (label, n, len(rows))
    finally:
        c.close()


def test_file_reopens(pack):
    assert pack.is_file()
    c = relate.connect(str(pack))
    assert c.execute("MATCH (p:Pack) RETURN p.name AS n").single()["n"] == "demo"
    c.close()


def test_licence_on_pack(pack):
    c = relate.connect(str(pack))
    lic = c.execute("MATCH (p:Pack) RETURN p.licence AS l").single()["l"]
    c.close()
    assert lic == "CC-BY-4.0"
