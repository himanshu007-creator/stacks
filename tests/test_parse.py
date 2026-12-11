def test_sections_and_levels(pages):
    api = next(p for p in pages if p.url.endswith("/api"))
    headings = {s.heading for s in api.sections}
    assert "API reference" in headings
    assert "`db.connect()`" in headings or "db.connect()" in headings
    # levels captured
    assert any(s.level == 1 for s in api.sections)
    assert any(s.level == 2 for s in api.sections)


def test_anchors_unique(pages):
    for p in pages:
        anchors = [s.anchor for s in p.sections]
        assert len(anchors) == len(set(anchors)), anchors


def test_code_fences_with_lang(pages):
    api = next(p for p in pages if p.url.endswith("/api"))
    langs = {c.lang for s in api.sections for c in s.code}
    assert "python" in langs


def test_relative_links_resolved(pages):
    guide = next(p for p in pages if p.url.endswith("/guide"))
    targets = [lk.target_url for s in guide.sections for lk in s.links]
    assert any(t.endswith("/docs/install") for t in targets), targets
    # anchor split out
    anchored = [lk for s in guide.sections for lk in s.links if lk.target_anchor]
    assert any(lk.target_anchor == "db-connect" for lk in anchored)


def test_admonition_detected(pages):
    guide = next(p for p in pages if p.url.endswith("/guide"))
    kinds = [c.kind for s in guide.sections for c in s.caveats]
    assert "warning" in kinds
