"""Retrieval benchmark: graph expansion vs keyword-only, at scale.

Questions are GENERATED from the real pack sections (no hand-labelling):
  single — query = a section heading, gold = that section.
  multi  — query = a section heading, gold = that section + a section it links to
           (next / links-to / prereq / shared-caveat neighbour).
Keyword `find` locates the first; graph expansion recovers the linked one.
This measures, honestly and at scale, how often keyword alone misses a linked
section that one graph hop recovers. Reported as measured, not tuned.

Arm A (keyword): find(k). Arm B (graph): find(k=min(k,5)) + one hop, capped at k.
Writes bench/results.md and site/src/data/benchmark.json (what the site renders).
Reproducible, no API key: `python bench/run.py`.
"""
from __future__ import annotations
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from stacks.service import QueryService  # noqa: E402

BENCH = Path(__file__).parent
RESULTS = BENCH / "results.md"
BENCH_JSON = Path(__file__).resolve().parents[1] / "site" / "src" / "data" / "benchmark.json"

# The packs the site showcases (committable). Deterministic order.
PACKS = ["aisdk", "drizzle", "fastmcp", "typer"]
CAP_MULTI, CAP_SINGLE = 24, 14  # per pack


def clean(h: str) -> str:
    h = re.sub(r"^\s*step\s*\d+\s*[-–—:]\s*", "", h or "", flags=re.I)
    return h.strip()


def generate(svc: QueryService, pack: str) -> list[dict]:
    secs = svc.cypher(pack, "MATCH (s:Section) RETURN s.id AS id, s.heading AS heading ORDER BY s.id LIMIT 5000")
    secs = [s for s in secs if len(clean(s.get("heading", ""))) >= 4]
    sec_ids = {s["id"] for s in secs}
    multi, used = [], set()
    for s in secs:
        if len(multi) >= CAP_MULTI:
            break
        nbs = [n for n in svc.neighbours(pack, s["id"], limit=5) if n in sec_ids and n != s["id"]]
        if nbs:
            multi.append({"question": clean(s["heading"]), "type": "multi", "gold": [s["id"], nbs[0]]})
            used.add(s["id"])
    single = []
    for s in secs:
        if len(single) >= CAP_SINGLE:
            break
        if s["id"] in used:
            continue
        single.append({"question": clean(s["heading"]), "type": "single", "gold": [s["id"]]})
    return multi + single


def arm_a(svc, pack, q, n):
    return [h["id"] for h in svc.find(pack, q, k=n)]


def arm_b(svc, pack, q, n):
    keep = min(n, 5)
    hits = [h["id"] for h in svc.find(pack, q, k=keep)]
    out = list(hits)
    if len(out) < n:
        for h in hits:
            for nb in svc.neighbours(pack, h, limit=3):
                if nb not in out:
                    out.append(nb)
                    if len(out) >= n:
                        break
            if len(out) >= n:
                break
    return out[:n]


def recall(retrieved, gold):
    gold = set(gold)
    return (len(gold & set(retrieved)) / len(gold)) if gold else None


def mean(xs):
    xs = [x for x in xs if x is not None]
    return round(sum(xs) / len(xs), 2) if xs else 0.0


def agg(rows):
    """rows: list of (type, a5, b5, a8, b8) → {all/single/multi: {a5,b5,a8,b8}}."""
    out = {}
    for name, pred in (("all", lambda r: True), ("single", lambda r: r[0] == "single"), ("multi", lambda r: r[0] == "multi")):
        sub = [r for r in rows if pred(r)]
        if sub:
            out[name] = {"a5": mean([r[1] for r in sub]), "b5": mean([r[2] for r in sub]),
                         "a8": mean([r[3] for r in sub]), "b8": mean([r[4] for r in sub])}
    return out


def run():
    svc = QueryService()
    all_rows, per_pack, totals = [], {}, {"q": 0, "multi": 0}
    for pack in PACKS:
        qs = generate(svc, pack)
        rows = []
        for item in qs:
            g = item["gold"]
            rows.append((item["type"],
                         recall(arm_a(svc, pack, item["question"], 5), g),
                         recall(arm_b(svc, pack, item["question"], 5), g),
                         recall(arm_a(svc, pack, item["question"], 8), g),
                         recall(arm_b(svc, pack, item["question"], 8), g)))
        per_pack[pack] = rows
        all_rows += rows
        totals["q"] += len(rows)
        totals["multi"] += sum(1 for r in rows if r[0] == "multi")
        print(f"{pack}: {len(rows)} questions ({sum(1 for r in rows if r[0]=='multi')} multi)")

    bench = {f"Pack: {p}": agg(per_pack[p]) for p in PACKS}
    bench["All packs"] = agg(all_rows)
    BENCH_JSON.write_text(json.dumps(bench, indent=2))

    out = ["# Benchmark: graph expansion vs keyword-only (generated from packs)", "",
           "Reproduce: `python bench/run.py` (no API key; reads packs/*.rl).", "",
           f"{totals['q']} questions generated from real sections across {len(PACKS)} packs "
           f"({totals['multi']} multi-hop, {totals['q']-totals['multi']} single). "
           "Recall of gold sections, Arm A = keyword `find`, Arm B = `find` + one graph hop.", ""]
    for key, a in bench.items():
        out.append(f"## {key}")
        out += ["| subset | A@5 | B@5 | A@8 | B@8 |", "|---|---|---|---|---|"]
        for k in ("all", "single", "multi"):
            if k in a:
                out.append(f"| {k} | {a[k]['a5']:.2f} | {a[k]['b5']:.2f} | {a[k]['a8']:.2f} | {a[k]['b8']:.2f} |")
        out.append("")
    RESULTS.write_text("\n".join(out))
    print("\n".join(out))
    print(f"\nwrote {RESULTS}\nwrote {BENCH_JSON}")


if __name__ == "__main__":
    run()
