"""GraphIR -> .rl file via batched UNWIND (plan 5.6). Labels/types from whitelist."""
from __future__ import annotations
import os
from pathlib import Path

import relate

from .config import INDEXES, assert_label, assert_rel
from .models import GraphIR

# Relationship type -> (from_label, to_label) for the MATCH. LINKS_TO is split.
REL_ENDPOINTS: dict[str, tuple[str, str]] = {
    "HAS_PAGE": ("Pack", "Page"), "CHILD_OF": ("Page", "Page"),
    "HAS_SECTION": ("Page", "Section"), "SUBSECTION_OF": ("Section", "Section"),
    "NEXT": ("Section", "Section"), "PREREQ": ("Page", "Page"),
    "HAS_CODE": ("Section", "CodeBlock"), "DEFINES": ("Section", "Symbol"),
    "MENTIONS": ("Section", "Symbol"), "USES": ("CodeBlock", "Symbol"),
    "MEMBER_OF": ("Symbol", "Symbol"), "DEPRECATED_BY": ("Symbol", "Symbol"),
    "HAS_CAVEAT": ("Section", "Caveat"), "ABOUT": ("Caveat", "Symbol"),
    "HITS": ("Term", "Section"), "AFFECTS": ("Change", "Section"),
    # LINKS_TO handled specially (two target labels)
}
# key property used to match each label
KEY = {"Pack": "name", "Page": "id", "Section": "id", "CodeBlock": "id",
       "Symbol": "id", "Caveat": "id", "Term": "text", "Change": "id"}


def write_pack(graph: GraphIR, out_path: Path, pack_cli: str = "", batch: int = 1000) -> dict:
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    # relate keys file-vs-directory store on the .rl suffix, so the temp must
    # also end in .rl (not .rl.tmp, which creates a directory store).
    tmp = out_path.with_name(out_path.stem + ".tmp.rl")
    if tmp.exists():
        tmp.unlink()

    counts: dict[str, int] = {}
    conn = relate.connect(str(tmp))
    try:
        conn.autocommit = False
        for label, prop in INDEXES:
            conn.execute(f"CREATE INDEX FOR (n:{assert_label(label)}) ON (n.{_safe(prop)})")
        conn.commit()

        for label, rows in graph.nodes.items():
            assert_label(label)
            for i in range(0, len(rows), batch):
                conn.execute(f"UNWIND $rows AS r CREATE (n:{label}) SET n = r",
                             {"rows": rows[i:i + batch]})
                conn.commit()
            counts[f"node:{label}"] = len(rows)

        for rtype, rows in graph.rels.items():
            assert_rel(rtype)
            if rtype == "LINKS_TO":
                _load_links_to(conn, rows, batch)
                counts[f"rel:{rtype}"] = len(rows)
                continue
            a_lbl, b_lbl = REL_ENDPOINTS[rtype]
            ak, bk = KEY[a_lbl], KEY[b_lbl]
            q = (f"UNWIND $rows AS r MATCH (a:{a_lbl} {{{ak}: r.from}}), "
                 f"(b:{b_lbl} {{{bk}: r.to}}) CREATE (a)-[x:{rtype}]->(b) SET x = r.props")
            n = 0
            for i in range(0, len(rows), batch):
                cur = conn.execute(q, {"rows": rows[i:i + batch]})
                conn.commit()
            counts[f"rel:{rtype}"] = len(rows)

        conn.commit()
    finally:
        conn.close()

    os.replace(tmp, out_path)
    return counts


def _load_links_to(conn, rows, batch) -> None:
    """LINKS_TO targets a Section (id has ':') or a Page (12-hex id)."""
    to_sec = [r for r in rows if ":" in r["to"]]
    to_page = [r for r in rows if ":" not in r["to"]]
    for target_label, subset in (("Section", to_sec), ("Page", to_page)):
        k = KEY[target_label]
        q = (f"UNWIND $rows AS r MATCH (a:Section {{id: r.from}}), "
             f"(b:{target_label} {{{k}: r.to}}) CREATE (a)-[x:LINKS_TO]->(b) SET x = r.props")
        for i in range(0, len(subset), batch):
            conn.execute(q, {"rows": subset[i:i + batch]})
            conn.commit()


def _safe(prop: str) -> str:
    if not prop.isidentifier():
        raise ValueError(f"bad property name: {prop!r}")
    return prop
