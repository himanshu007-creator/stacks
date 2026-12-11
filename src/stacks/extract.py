"""PageIR[] -> GraphIR. Deterministic extraction, passes 1-7 (plan 5.5)."""
from __future__ import annotations
import re

from .config import normalise_url, page_id
from .models import GraphIR, PackMeta, PageIR, SectionIR
from .terms import section_terms, tokenise

# --- symbol classification patterns (pass 1) ---
RE_ENDPOINT = re.compile(r"^(GET|POST|PUT|PATCH|DELETE)\s+/\S+")
RE_FLAG = re.compile(r"^--?[a-z][\w-]*$")
RE_CALL = re.compile(r"^[A-Za-z_]\w*(\.\w+)*\(.*\)$")
RE_CLASS = re.compile(r"^[A-Z][A-Za-z0-9]+$")
RE_CONFIG = re.compile(r"^[a-z_]+(\.[a-z_]+)+$")
RE_IDENT = re.compile(r"[A-Za-z_][\w.]*")
CYPHER_KW = frozenset("MATCH MERGE CREATE RETURN WHERE UNWIND SET DELETE REMOVE "
                      "DETACH OPTIONAL WITH CALL SELECT INSERT UPDATE".split())
SECTION_LIMIT_RE = re.compile(r"limitations|known issues|differences|unsupported|caveats", re.I)
PREREQ_RE = re.compile(r"prerequisites|before you begin|requirements", re.I)
# `A` ... deprecated ... (use|replaced by|instead) ... `B`  -> A deprecated_by B
DEP_PAIR = re.compile(
    r"`([^`<>]{2,60})`[^`]{0,80}?deprecat\w*[^`]{0,160}?(?:use|replaced by|instead)[^`]{0,40}?`([^`<>]{2,60})`",
    re.I | re.S,
)


def _norm(name: str) -> str:
    """lowercase, strip () and args."""
    return re.sub(r"\(.*\)$", "", name.strip()).strip().lower()


def classify(text: str, cli_name: str, in_code_span: bool) -> tuple[str, str] | None:
    """Return (kind, name) or None. `in_code_span` relaxes the class/config rules."""
    t = text.strip()
    if not t:
        return None
    if RE_ENDPOINT.match(t):
        return "endpoint", t
    first = t.split()[0] if t.split() else ""
    if cli_name and first == cli_name and len(t.split()) >= 2:
        return "cli_command", " ".join(t.split()[:3])
    if RE_FLAG.match(t):
        return "cli_flag", t
    if RE_CALL.match(t):
        return ("method" if "." in t.split("(")[0] else "function"), t
    if in_code_span and RE_CONFIG.match(t):
        return "config_key", t
    if in_code_span and RE_CLASS.match(t):
        return "class", t
    if in_code_span and t.upper() == t and t in CYPHER_KW:
        return "keyword", t
    return None


def extract(pages: list[PageIR], pack: PackMeta) -> GraphIR:
    g = GraphIR()
    cli = pack.cli_name

    # Pack + Pages + sections + code + structure scaffolding
    g.add_node("Pack", {"name": pack.name, "source_url": pack.source_url,
                        "licence": pack.licence, "built_at": pack.built_at,
                        "page_count": len(pages), "stacks_version": pack.stacks_version})

    # symbol table: norm -> (kind, name)
    symtab: dict[str, tuple[str, str]] = {}
    section_defines: dict[str, str] = {}  # section_id -> defined symbol norm

    def ensure_symbol(kind: str, name: str) -> str:
        norm = _norm(name)
        if not norm:
            return ""
        sid = f"{kind}:{norm}"
        if norm not in symtab:
            symtab[norm] = (kind, name)
            g.add_node("Symbol", {"id": sid, "name": name, "kind": kind, "norm": norm})
            base = name.split("(")[0]
            if kind in ("method", "function") and "." in base:
                parent = base.rsplit(".", 1)[0]
                if _norm(parent):
                    g.add_rel("MEMBER_OF", sid, ensure_symbol("class", parent))
        return f"{symtab[norm][0]}:{norm}"

    # --- nodes: pages, sections, codeblocks + Pass 1 (defines) ---
    for page in pages:
        g.add_node("Page", {"id": page.id, "url": page.url, "path": page.path,
                            "title": page.title, "depth": page.path.count("/"),
                            "content_hash": page.content_hash, "word_count": len(page.title.split())})
        g.add_rel("HAS_PAGE", pack.name, page.id)

        for sec in page.sections:
            sid = f"{page.id}:{sec.anchor}"
            g.add_node("Section", {"id": sid, "anchor": sec.anchor, "heading": sec.heading,
                                   "level": sec.level, "ord": sec.ord,
                                   "text": sec.text[:6000], "url": page.url + ("#" + sec.anchor if sec.anchor != "_top" else "")})
            g.add_rel("HAS_SECTION", page.id, sid)
            for c in sec.code:
                cid = f"{sid}:c{c.ord}"
                g.add_node("CodeBlock", {"id": cid, "lang": c.lang, "code": c.code[:8000], "ord": c.ord})
                g.add_rel("HAS_CODE", sid, cid)

            # Pass 1: defined symbol from heading text, then heading code spans
            cand = classify(sec.heading, cli, in_code_span=False)
            if not cand:
                for span in sec.heading_code:
                    cand = classify(span, cli, in_code_span=True)
                    if cand:
                        break
            if cand:
                kind, name = cand
                sym_id = ensure_symbol(kind, name)
                norm = _norm(name)
                g.add_rel("DEFINES", sid, sym_id)
                section_defines[sid] = norm
                # flag -> command of nearest ancestor heading (A.b->A done in ensure_symbol)
                if kind == "cli_flag":
                    anc = _ancestor_command(page.sections, sec, cli)
                    if anc:
                        g.add_rel("MEMBER_OF", sym_id, ensure_symbol("cli_command", anc))

            # Register API-shaped body inline code as symbols too (feeds
            # MENTIONS/USES/ABOUT; DEFINES stays heading-only).
            for span in sec.inline_code:
                hit = classify(span, cli, in_code_span=True)
                if hit:
                    ensure_symbol(hit[0], hit[1])

    # second loop over sections for passes 2-7 (symtab now complete)
    for page in pages:
        sec_by_anchor = {s.anchor: s for s in page.sections}
        ordered = sorted(page.sections, key=lambda s: s.ord)
        for idx, sec in enumerate(ordered):
            sid = f"{page.id}:{sec.anchor}"

            # Pass 2: mentions (inline code in body)
            seen_mentions: dict[str, int] = {}
            for span in sec.inline_code:
                if len(span) < 3:
                    continue
                norm = _norm(span)
                if norm in symtab:
                    seen_mentions[norm] = seen_mentions.get(norm, 0) + 1
            for norm, cnt in seen_mentions.items():
                g.add_rel("MENTIONS", sid, f"{symtab[norm][0]}:{norm}", {"count": cnt})

            # Pass 3: uses (tokens + whole-line in code blocks)
            for c in sec.code:
                cid = f"{sid}:c{c.ord}"
                used = set()
                for line in c.code.splitlines():
                    ls = line.strip()
                    for pat in (RE_ENDPOINT,):
                        m = pat.match(ls)
                        if m and _norm(ls) in symtab:
                            used.add(_norm(ls))
                for tok in RE_IDENT.findall(c.code):
                    n = _norm(tok)
                    if n in symtab:
                        used.add(n)
                for norm in used:
                    g.add_rel("USES", cid, f"{symtab[norm][0]}:{norm}")

            # Pass 4: caveats
            limit_section = bool(SECTION_LIMIT_RE.search(sec.heading))
            caveats = list(sec.caveats)
            if limit_section:
                # turn bullet-ish lines of body into limitation caveats
                for ln in [l.strip("-* ").strip() for l in sec.text.splitlines() if l.strip().startswith(("-", "*"))]:
                    if ln:
                        from .models import CaveatIR
                        caveats.append(CaveatIR(kind="limitation", text=ln[:1000], ord=len(caveats)))
            for cav in caveats:
                kid = f"{sid}:k{cav.ord}"
                g.add_node("Caveat", {"id": kid, "kind": cav.kind, "text": cav.text})
                g.add_rel("HAS_CAVEAT", sid, kid)
                about = set()
                for tok in RE_IDENT.findall(cav.text):
                    n = _norm(tok)
                    if n in symtab:
                        about.add(n)
                if sid in section_defines:
                    about.add(section_defines[sid])
                for norm in about:
                    g.add_rel("ABOUT", kid, f"{symtab[norm][0]}:{norm}")

                # Pass 5: deprecations in caveat text
                if "deprecat" in cav.text.lower():
                    _deprecate(g, cav.text, symtab, ensure_symbol)

            # Pass 5 also scans section text
            if "deprecat" in sec.text.lower():
                _deprecate(g, sec.text, symtab, ensure_symbol)

            # Pass 6: structure (NEXT, SUBSECTION_OF, LINKS_TO, PREREQ)
            if idx + 1 < len(ordered):
                nxt = ordered[idx + 1]
                g.add_rel("NEXT", sid, f"{page.id}:{nxt.anchor}")
            if sec.parent_anchor and sec.parent_anchor in sec_by_anchor:
                g.add_rel("SUBSECTION_OF", sid, f"{page.id}:{sec.parent_anchor}")
            is_prereq = bool(PREREQ_RE.search(sec.heading))
            for lk in sec.links:
                tpid = page_id(lk.target_url)
                if lk.target_anchor:
                    g.add_rel("LINKS_TO", sid, f"{tpid}:{lk.target_anchor}", {"text": lk.text})
                else:
                    g.add_rel("LINKS_TO", sid, tpid, {"text": lk.text})
                if is_prereq:
                    g.add_rel("PREREQ", page.id, tpid)

            # Pass 7: terms
            symbol_names = [symtab[section_defines[sid]][1]] if sid in section_defines else []
            for term, w in section_terms(sec.heading, page.title, sec.text, symbol_names).items():
                g.add_node("Term", {"text": term})
                g.add_rel("HITS", term, sid, {"w": w})

    # CHILD_OF from URL path hierarchy
    by_path = {p.path: p.id for p in pages}
    for page in pages:
        parent_path = page.path.rsplit("/", 1)[0] or "/"
        if parent_path in by_path and by_path[parent_path] != page.id:
            g.add_rel("CHILD_OF", page.id, by_path[parent_path])

    _dedupe_terms(g)
    return g


def _ancestor_command(sections: list[SectionIR], sec: SectionIR, cli: str) -> str | None:
    by_anchor = {s.anchor: s for s in sections}
    cur = sec
    while cur and cur.parent_anchor:
        parent = by_anchor.get(cur.parent_anchor)
        if parent is None:
            break
        hit = classify(parent.heading, cli, in_code_span=False)
        if hit and hit[0] == "cli_command":
            return hit[1]
        for span in parent.heading_code:
            hit = classify(span, cli, in_code_span=True)
            if hit and hit[0] == "cli_command":
                return hit[1]
        cur = parent
    return None


def _deprecate(g, text, symtab, ensure_symbol):
    """Catch `A` ... deprecated ... use `B` pairs; register both as symbols."""
    for m in DEP_PAIR.finditer(text):
        dep, repl = m.group(1).strip(), m.group(2).strip()
        if dep.lower() == repl.lower():
            continue
        dk = classify(dep, "", in_code_span=True) or ("keyword" if dep.isupper() else "function", dep)
        rk = classify(repl, "", in_code_span=True) or ("keyword" if repl.isupper() else "function", repl)
        frm = ensure_symbol(dk[0], dk[1])
        to = ensure_symbol(rk[0], rk[1])
        if frm and to and frm != to:
            g.add_rel("DEPRECATED_BY", frm, to)


def _dedupe_terms(g: GraphIR) -> None:
    """One Term node per text; one HITS edge per (term, section) with summed w."""
    if "Term" in g.nodes:
        seen = {}
        for row in g.nodes["Term"]:
            seen[row["text"]] = row
        g.nodes["Term"] = list(seen.values())
    hits = g.rels.get("HITS", [])
    merged: dict[tuple[str, str], dict] = {}
    for h in hits:
        key = (h["from"], h["to"])
        if key in merged:
            merged[key]["props"]["w"] += h["props"]["w"]
        else:
            merged[key] = {"from": h["from"], "to": h["to"], "props": {"w": h["props"]["w"]}}
    g.rels["HITS"] = list(merged.values())

    # collapse duplicate symbol-pair edges to one each
    for rtype in ("DEPRECATED_BY", "MEMBER_OF", "ABOUT", "DEFINES", "CHILD_OF", "PREREQ"):
        rows = g.rels.get(rtype)
        if not rows:
            continue
        seen = {}
        for r in rows:
            seen[(r["from"], r["to"])] = r
        g.rels[rtype] = list(seen.values())
