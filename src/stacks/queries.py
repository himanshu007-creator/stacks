"""Named Cypher recipes (plan 5.7) and the read-only guard for `cypher`."""
from __future__ import annotations
import re

from .terms import tokenise

FIND = """
UNWIND $terms AS t
MATCH (:Term {text: t})-[h:HITS]->(s:Section)<-[:HAS_SECTION]-(p:Page)
RETURN s.id AS id, p.title AS page, s.heading AS heading, s.url AS url,
       count(DISTINCT t) AS matched, sum(h.w) AS score
ORDER BY matched DESC, score DESC, id LIMIT $k
"""

READ = """
MATCH (s:Section {id: $id})
OPTIONAL MATCH (s)-[:HAS_CODE]->(c:CodeBlock)
OPTIONAL MATCH (s)-[:HAS_CAVEAT]->(k:Caveat)
OPTIONAL MATCH (s)-[:NEXT]->(n:Section)
OPTIONAL MATCH (prev:Section)-[:NEXT]->(s)
RETURN s.heading AS heading, s.text AS text, s.url AS url,
       collect(DISTINCT {lang: c.lang, code: c.code}) AS code,
       collect(DISTINCT {kind: k.kind, text: k.text}) AS caveats,
       n.id AS next_id, prev.id AS prev_id
"""

SYMBOL = """
MATCH (y:Symbol {norm: $norm})
OPTIONAL MATCH (d:Section)-[:DEFINES]->(y)
OPTIONAL MATCH (k:Caveat)-[:ABOUT]->(y)
OPTIONAL MATCH (y)-[:DEPRECATED_BY]->(r:Symbol)
OPTIONAL MATCH (c:CodeBlock)-[:USES]->(y)
OPTIONAL MATCH (ex:Section)-[:HAS_CODE]->(c)
RETURN y.name AS name, y.kind AS kind,
       collect(DISTINCT {id: d.id, heading: d.heading, url: d.url}) AS defined_in,
       collect(DISTINCT {kind: k.kind, text: k.text}) AS caveats,
       collect(DISTINCT r.name) AS replaced_by,
       collect(DISTINCT {section: ex.id, url: ex.url})[..5] AS examples
"""

EXPAND = """
MATCH (s:Section {id: $id})
OPTIONAL MATCH (s)-[:LINKS_TO]->(t)
OPTIONAL MATCH (s)-[:MENTIONS|DEFINES]->(y:Symbol)<-[:ABOUT]-(k:Caveat)
OPTIONAL MATCH (s)<-[:HAS_SECTION]-(p:Page)-[:PREREQ]->(q:Page)
RETURN collect(DISTINCT coalesce(t.heading, t.title)) AS links,
       collect(DISTINCT {symbol: y.name, caveat: k.text}) AS related_caveats,
       collect(DISTINCT q.title) AS prereqs
"""

PREREQS = """
MATCH (p:Page {id: $id})-[:PREREQ*1..6]->(q:Page)
RETURN DISTINCT q.id AS id, q.title AS title, q.url AS url
"""

PATH = """
MATCH (a:Page {id: $from}), (b:Page {id: $to})
MATCH p = shortestPath((a)-[:LINKS_TO|PREREQ|CHILD_OF|HAS_SECTION*..12]-(b))
RETURN [n IN nodes(p) | coalesce(n.title, n.heading)] AS steps
"""

DEPRECATED = """
MATCH (c:CodeBlock)-[:USES]->(y:Symbol)-[:DEPRECATED_BY]->(r:Symbol)
MATCH (s:Section)-[:HAS_CODE]->(c)
RETURN y.name AS deprecated, r.name AS use_instead, s.heading AS section, s.url AS url
LIMIT 50
"""

NEIGHBOURS = """
MATCH (s:Section {id: $id})
OPTIONAL MATCH (s)-[:LINKS_TO]->(t:Section)
OPTIONAL MATCH (s)-[:NEXT|SUBSECTION_OF]-(nb:Section)
OPTIONAL MATCH (s)<-[:HAS_SECTION]-(:Page)-[:PREREQ]->(:Page)-[:HAS_SECTION]->(pq:Section)
OPTIONAL MATCH (s)-[:MENTIONS|DEFINES]->(:Symbol)<-[:ABOUT]-(:Caveat)<-[:HAS_CAVEAT]-(cs:Section)
RETURN [x IN collect(DISTINCT t.id) + collect(DISTINCT nb.id)
          + collect(DISTINCT pq.id) + collect(DISTINCT cs.id) WHERE x IS NOT NULL] AS ids
"""

LIST_PACKS = "MATCH (p:Pack) RETURN p.name AS name, p.source_url AS source_url, p.licence AS licence, p.page_count AS page_count, p.built_at AS built_at"

_WRITE_KW = re.compile(r"\b(CREATE|MERGE|SET|DELETE|REMOVE|DROP|DETACH|CALL\s*\{|LOAD\s+CSV)\b", re.I)


def is_read_only(query: str) -> bool:
    return not _WRITE_KW.search(query)


def guard_read_only(query: str) -> None:
    if not is_read_only(query):
        raise ValueError("write statements are not allowed (read-only connection)")
    if not re.search(r"\bLIMIT\b", query, re.I):
        raise ValueError("ad-hoc cypher must include a LIMIT")


def query_terms(text: str) -> list[str]:
    return list(dict.fromkeys(tokenise(text)))
