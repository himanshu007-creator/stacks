"""AI-only vs AI+Relate benchmark across packs, with honest KPIs.

Same model (Groq), one question at a time. For each question we record TWO real
answers — the model from memory (no docs) and the SAME model given the section
Relate retrieved — plus measured KPIs. Never fabricates. Reads GROQ_API_KEY from
env only. Incremental: writes after every pack, and resumes (skips questions
already recorded) so a rate-limit stop never loses progress.

KPIs (all computed from real outputs, no extra model calls):
  - latency_ms         : wall-clock of the real call
  - doc_overlap (0..1) : fraction of the answer's code-ish tokens that appear in
                         the CURRENT doc section -> a freshness/grounding proxy
  - grounded           : the answer cites a real doc section (AI+Relate: yes)
  - win                : AI+Relate's doc_overlap > AI-only's (grounded in current docs)

Usage:  GROQ_API_KEY=... python bench/run_ai.py [per_pack]   # default 25 -> ~100 Q
"""
from __future__ import annotations

import json
import re
import sys
import time
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from stacks.service import QueryService  # noqa: E402
from stacks.record_ai import _ask, DEFAULT_MODEL  # noqa: E402  (reuses the backoff caller)

PACKS = ["drizzle", "fastmcp", "aisdk", "typer"]
OUT = ROOT / "site" / "public" / "data" / "benchmark-ai.json"
PACE_S = 0.8  # polite gap between calls on the free tier (backoff handles 429)

ONLY_SYS = ("You are a coding assistant answering from memory — no tools, no documentation lookup. "
            "Answer in 2-3 sentences, with a short code snippet if it helps. Answer as you would in an IDE.")
RELATE_SYS = ("You are a coding assistant. Answer ONLY from the documentation context provided. "
              "2-3 sentences plus a short snippet. Include any required option, caveat, or current API exactly. "
              "Add nothing the context does not support.")

# code-ish tokens: dotted paths, camelCase, snake_case, backticked spans
_CODE = re.compile(r"`[^`]+`|[A-Za-z_][\w]*(?:\.[\w]+)+|[a-z]+[A-Z][A-Za-z0-9]*|[A-Za-z]+_[\w]+")
_STOP = {"const", "import", "from", "return", "function", "await", "async", "export", "await", "true", "false"}


def code_tokens(text: str) -> set[str]:
    out = set()
    for t in _CODE.findall(text or ""):
        t = t.strip("`").lower()
        if len(t) >= 3 and t not in _STOP:
            out.add(t)
    return out


def overlap(answer: str, doc: str) -> float:
    a, d = code_tokens(answer), code_tokens(doc)
    return round(len(a & d) / len(a), 3) if a else 0.0


def overlap_set(answer: str, vocab: set[str]) -> float:
    a = code_tokens(answer)
    return round(len(a & vocab) / len(a), 3) if a else 0.0


def pack_vocab(svc: QueryService, pack: str) -> set[str]:
    """Every code-ish token that appears anywhere in this pack's current docs."""
    rows = svc.rows(pack, "MATCH (s:Section) RETURN s.heading AS h, s.text AS t", {})
    v: set[str] = set()
    for r in rows:
        v |= code_tokens((r.get("h") or "") + " " + (r.get("t") or ""))
    return v


def questions(svc: QueryService, pack: str, n: int) -> list[str]:
    """Real dev questions: the preset queries, then distinct section headings."""
    pub = ROOT / "site" / "public" / "data"
    presets = json.loads((pub / "presets.json").read_text()).get(pack, [])
    rows = svc.rows(pack, "MATCH (s:Section) WHERE size(s.heading) > 6 RETURN s.heading AS h ORDER BY s.id LIMIT 200", {})
    seen = {q.lower() for q in presets}
    qs = list(presets)
    for r in rows:
        h = (r.get("h") or "").strip()
        # strip markdown-link headings -> their text
        m = re.match(r"^\[(.+?)\]\(.+\)$", h)
        if m:
            h = m.group(1).strip()
        words = h.split()
        if 2 <= len(words) <= 7 and h.lower() not in seen and h[0].isalpha():
            seen.add(h.lower())
            qs.append(h)
        if len(qs) >= n:
            break
    return qs[:n]


def load() -> dict:
    if OUT.exists() and OUT.read_text().strip():
        return json.loads(OUT.read_text())
    return {"model": DEFAULT_MODEL, "date": date.today().isoformat(), "items": {}}


def main(per_pack: int = 25) -> None:
    import os
    key = os.environ.get("GROQ_API_KEY")
    if not key:
        raise SystemExit("GROQ_API_KEY not set (env only) — recorded nothing")
    svc = QueryService(ROOT / "packs")
    data = load()
    items = data.setdefault("items", {})
    for pack in PACKS:
        qs = questions(svc, pack, per_pack)
        vocab = pack_vocab(svc, pack)
        done = {it["question"] for it in items.get(pack, [])}
        bucket = items.setdefault(pack, [])
        for q in qs:
            if q in done:
                continue
            hits = svc.find(pack, q, 1)
            sec = svc.read(pack, hits[0]["id"]) if hits else None
            doc = (f"# {sec['heading']}\n{sec['text']}" if sec and sec.get("text") else (sec["heading"] if sec else ""))
            only_a, only_ms = _ask(key, data["model"], ONLY_SYS, f"In the {pack} library: {q}")
            time.sleep(PACE_S)
            rel_a, rel_ms = _ask(key, data["model"], RELATE_SYS, f"Documentation context:\n{doc[:1600]}\n\nQuestion about {pack}: {q}")
            time.sleep(PACE_S)
            bucket.append({
                "question": q,
                "section": sec["heading"] if sec else None,
                "section_url": (sec.get("url") if sec else None),
                "ai_only": {"answer": only_a, "ms": only_ms, "doc_overlap": overlap(only_a, doc),
                            "real_terms": overlap_set(only_a, vocab), "grounded": False},
                "ai_relate": {"answer": rel_a, "ms": rel_ms, "doc_overlap": overlap(rel_a, doc),
                              "real_terms": overlap_set(rel_a, vocab), "grounded": bool(sec)},
                "win": overlap_set(rel_a, vocab) >= overlap_set(only_a, vocab),
            })
            OUT.parent.mkdir(parents=True, exist_ok=True)
            OUT.write_text(json.dumps(data, indent=2))  # incremental: safe to stop anytime
            it = bucket[-1]
            print(f"[{pack}] {len(bucket)}/{len(qs)}  real only={it['ai_only']['real_terms']} relate={it['ai_relate']['real_terms']}  {q[:36]}", flush=True)
    summarise(data)
    OUT.write_text(json.dumps(data, indent=2))
    print("DONE", {p: len(items.get(p, [])) for p in PACKS}, flush=True)


def summarise(data: dict) -> None:
    items = data["items"]
    agg = {}
    allrows = []
    for pack, rows in items.items():
        allrows += rows
        agg[pack] = _agg(rows)
    agg["All"] = _agg(allrows)
    data["summary"] = agg
    data["total"] = len(allrows)


def _agg(rows: list[dict]) -> dict:
    n = len(rows) or 1
    def avg(f):
        return round(sum(f(r) for r in rows) / n, 3)
    return {
        "n": len(rows),
        "ms_only": round(avg(lambda r: r["ai_only"]["ms"])),
        "ms_relate": round(avg(lambda r: r["ai_relate"]["ms"])),
        "overlap_only": avg(lambda r: r["ai_only"]["doc_overlap"]),
        "overlap_relate": avg(lambda r: r["ai_relate"]["doc_overlap"]),
        "real_only": avg(lambda r: r["ai_only"].get("real_terms", 0)),
        "real_relate": avg(lambda r: r["ai_relate"].get("real_terms", 0)),
        "ground_only": 0.0,
        "ground_relate": avg(lambda r: 1.0 if r["ai_relate"]["grounded"] else 0.0),
        "win_rate": avg(lambda r: 1.0 if r["win"] else 0.0),
    }


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 25)
