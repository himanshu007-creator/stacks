"""Dataclasses: RawPage, PageIR, SectionIR, GraphIR (plan 5.2)."""
from __future__ import annotations
from dataclasses import dataclass, field


@dataclass
class RawPage:
    url: str
    title: str
    markdown: str
    fetched_at: str  # ISO 8601


@dataclass
class LinkIR:
    text: str
    target_url: str  # absolute, normalised
    target_anchor: str | None


@dataclass
class CodeIR:
    lang: str
    code: str
    ord: int


@dataclass
class CaveatIR:
    kind: str  # warning | note | deprecated | limitation
    text: str
    ord: int


@dataclass
class SectionIR:
    anchor: str
    heading: str
    level: int  # 1..6
    ord: int
    text: str
    inline_code: list[str] = field(default_factory=list)
    heading_code: list[str] = field(default_factory=list)  # code spans inside the heading
    code: list[CodeIR] = field(default_factory=list)
    links: list[LinkIR] = field(default_factory=list)
    caveats: list[CaveatIR] = field(default_factory=list)
    parent_anchor: str | None = None


@dataclass
class PageIR:
    id: str
    url: str
    path: str
    title: str
    content_hash: str
    sections: list[SectionIR] = field(default_factory=list)


@dataclass
class PackMeta:
    name: str
    source_url: str
    licence: str
    built_at: str
    stacks_version: str
    cli_name: str = ""  # e.g. "relate", used to detect cli_command symbols


@dataclass
class GraphIR:
    nodes: dict[str, list[dict]] = field(default_factory=dict)  # label -> rows
    rels: dict[str, list[dict]] = field(default_factory=dict)   # type -> rows {from,to,props}

    def add_node(self, label: str, row: dict) -> None:
        self.nodes.setdefault(label, []).append(row)

    def add_rel(self, rtype: str, frm: str, to: str, props: dict | None = None) -> None:
        self.rels.setdefault(rtype, []).append({"from": frm, "to": to, "props": props or {}})
