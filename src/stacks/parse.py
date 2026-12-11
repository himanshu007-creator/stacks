"""Markdown -> PageIR via markdown-it-py token stream (plan 5.4)."""
from __future__ import annotations
import hashlib
import re
from urllib.parse import urljoin, urlsplit

from markdown_it import MarkdownIt

from .config import normalise_url, page_id, slugify, url_path
from .models import CaveatIR, CodeIR, LinkIR, PageIR, RawPage, SectionIR

_md = MarkdownIt("commonmark").enable("table")

# Admonition lead-words -> caveat kind.
_ADMON = {
    "note": "note", "tip": "note", "info": "note", "important": "note",
    "warning": "warning", "caution": "warning", "danger": "warning",
    "deprecated": "deprecated",
}
_ADMON_RE = re.compile(r"^\s*(?:>\s*)?(?:\[!)?(" + "|".join(_ADMON) + r")\b", re.I)
_DIRECTIVE_RE = re.compile(r"^:::\s*(" + "|".join(_ADMON) + r")\b", re.I)


def _plain(tokens, i_open, i_close) -> str:
    """Concatenate inline/text content between two token indices."""
    out = []
    for t in tokens[i_open:i_close]:
        if t.type == "inline":
            out.append(t.content)
        elif t.type in ("text", "code_inline"):
            out.append(t.content)
    return " ".join(x for x in out if x).strip()


def parse_page(raw: RawPage) -> PageIR:
    domain = urlsplit(normalise_url(raw.url)).netloc
    prefix = url_path(raw.url).rsplit("/", 1)[0] or "/"
    tokens = _md.parse(raw.markdown)
    pid = page_id(raw.url)

    sections: list[SectionIR] = []
    anchors_seen: dict[str, int] = {}
    heading_stack: list[tuple[int, str]] = []  # (level, anchor)
    ord_n = 0

    # synthetic _top section for preamble
    cur = SectionIR(anchor="_top", heading=raw.title, level=0, ord=ord_n, text="")
    ord_n += 1
    text_parts: list[str] = []

    def flush_text():
        cur.text = re.sub(r"\s+\n", "\n", " ".join(text_parts))[:6000].strip()

    i = 0
    n = len(tokens)
    while i < n:
        tok = tokens[i]

        if tok.type == "heading_open":
            flush_text()
            if cur.text or cur.code or cur.links or cur.caveats or cur.anchor == "_top":
                sections.append(cur)
            level = int(tok.tag[1])
            inline = tokens[i + 1]
            heading = inline.content.strip()
            base = slugify(heading)
            if base in anchors_seen:
                anchors_seen[base] += 1
                anchor = f"{base}-{anchors_seen[base]}"
            else:
                anchors_seen[base] = 1
                anchor = base
            while heading_stack and heading_stack[-1][0] >= level:
                heading_stack.pop()
            parent = heading_stack[-1][1] if heading_stack else None
            heading_stack.append((level, anchor))
            cur = SectionIR(anchor=anchor, heading=heading, level=level, ord=ord_n,
                            text="", parent_anchor=parent)
            ord_n += 1
            text_parts = []
            # harvest inline code of the heading itself (kept separate for pass 1)
            for ch in (inline.children or []):
                if ch.type == "code_inline":
                    cur.heading_code.append(ch.content)
            i += 3  # heading_open, inline, heading_close
            continue

        if tok.type == "fence":
            lang = (tok.info or "").strip().split()[0] if tok.info else ""
            cur.code.append(CodeIR(lang=lang, code=tok.content, ord=len(cur.code)))
            i += 1
            continue

        if tok.type == "inline":
            text_parts.append(tok.content)
            for ch in (tok.children or []):
                if ch.type == "code_inline" and len(ch.content) >= 1:
                    cur.inline_code.append(ch.content)
                elif ch.type == "link_open":
                    href = ch.attrs.get("href", "")
                    _collect_link(cur, href, domain, raw.url)
            # admonition detection on paragraph/blockquote text
            m = _ADMON_RE.match(tok.content) or _DIRECTIVE_RE.match(tok.content)
            if m:
                kind = _ADMON[m.group(1).lower()]
                cur.caveats.append(CaveatIR(kind=kind, text=tok.content.strip()[:1000],
                                            ord=len(cur.caveats)))
            i += 1
            continue

        i += 1

    flush_text()
    if cur not in sections and (cur.text or cur.code or cur.links or cur.caveats):
        sections.append(cur)

    return PageIR(
        id=pid, url=normalise_url(raw.url), path=url_path(raw.url),
        title=raw.title, content_hash=hashlib.sha1(raw.markdown.encode()).hexdigest(),
        sections=sections,
    )


def _collect_link(cur: SectionIR, href: str, domain: str, base_url: str) -> None:
    if not href:
        return
    if href.startswith("#"):  # same-page anchor
        cur.links.append(LinkIR(text=href, target_url=normalise_url(base_url),
                                target_anchor=href[1:] or None))
        return
    if href.startswith(("mailto:", "tel:", "javascript:")):
        return
    s = urlsplit(urljoin(base_url, href))
    if s.netloc and s.netloc.lower() != domain:
        return  # external, drop
    cur.links.append(LinkIR(text=href, target_url=normalise_url(urljoin(base_url, href)),
                            target_anchor=s.fragment or None))
