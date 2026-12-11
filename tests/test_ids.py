from stacks.extract import extract


def test_ids_stable(raw_pages, meta):
    from stacks.parse import parse_page
    g1 = extract([parse_page(r) for r in raw_pages], meta)
    g2 = extract([parse_page(r) for r in raw_pages], meta)

    def ids(g, label):
        return sorted(r["id"] for r in g.nodes.get(label, []) if "id" in r)

    for label in ("Page", "Section", "CodeBlock", "Symbol", "Caveat"):
        assert ids(g1, label) == ids(g2, label), label


def test_page_id_from_url(raw_pages, meta):
    from stacks.config import page_id
    from stacks.parse import parse_page
    p = parse_page(raw_pages[0])
    assert p.id == page_id(raw_pages[0].url)
