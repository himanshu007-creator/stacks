"""Tokenise, stopwords, light stemmer, term weights (plan 5.5 pass 7)."""
from __future__ import annotations
import re
from collections import Counter

STOPWORDS = frozenset("""
a an and are as at be but by for from has have how in into is it its of on or
that the this to was were will with you your can we our not if then than they
them their there here over under between each both all any some more most such
do does done using use used via per one two about above below after before when
what which who whom whose why where while so no yes may might must should would
could also only just like other same new get set let run see read write open
""".split())

_TOKEN = re.compile(r"[a-z0-9]+")


def stem(tok: str) -> str:
    for suf in ("ing", "es", "ed", "s"):
        if tok.endswith(suf) and len(tok) - len(suf) >= 3:
            return tok[: -len(suf)]
    return tok


def tokenise(text: str) -> list[str]:
    out = []
    for m in _TOKEN.findall(text.lower()):
        if len(m) < 3 or m in STOPWORDS:
            continue
        out.append(stem(m))
    return out


def section_terms(heading: str, title: str, body: str, symbol_names: list[str]) -> dict[str, int]:
    """Return {term: summed_weight}. Weights: symbol 5, heading 3, title 2, body 1 (top 15)."""
    weights: Counter[str] = Counter()
    for name in symbol_names:
        for t in tokenise(name):
            weights[t] += 5
    for t in tokenise(heading):
        weights[t] += 3
    for t in tokenise(title):
        weights[t] += 2
    body_freq = Counter(tokenise(body))
    for t, _ in body_freq.most_common(15):
        weights[t] += 1
    return dict(weights)
