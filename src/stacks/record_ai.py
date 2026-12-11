"""Record real model answers for the AI-only vs AI+Relate story.

Uses Groq (OpenAI-compatible chat API). Reads the key from GROQ_API_KEY in the
environment — never from a file or argument. No key -> records nothing (the UI
then shows an honest "add your key" placeholder). Never fabricates an answer.

For each preset question it records TWO real answers:
  - ai_only:   the model from memory, no docs (what a vibe-coder gets today)
  - ai_relate: the SAME model, but grounded in the section Relate retrieved
Each carries its real latency (ms). Writes site/public/data/ai-answers.json:
  {pack: [{question, section, section_url, ai_only:{answer,ms}, ai_relate:{answer,ms}, model, date}]}
"""
from __future__ import annotations

import json
import os
import time
from datetime import date
from pathlib import Path

import httpx

from .service import QueryService

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "openai/gpt-oss-120b"

ONLY_SYS = ("You are a coding assistant answering from memory — no tools, no documentation lookup. "
            "Answer in 2-3 sentences, with a short code snippet if it helps. Do not hedge; answer as you would in an IDE.")
RELATE_SYS = ("You are a coding assistant. Answer ONLY from the documentation context provided below. "
              "Be concise: 2-3 sentences plus a short snippet. If the context names a required option, a caveat, "
              "or a current API, include it exactly. Do not add anything the context does not support.")


def _ask(key: str, model: str, system: str, user: str) -> tuple[str, int]:
    body = {"model": model, "max_tokens": 400, "temperature": 0.2,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    for attempt in range(6):  # ponytail: fixed backoff ladder; raise retries if the free tier gets stingier
        t0 = time.time()
        r = httpx.post(GROQ_URL, headers={"Authorization": f"Bearer {key}", "content-type": "application/json"},
                       json=body, timeout=60)
        if r.status_code == 429:
            wait = float(r.headers.get("retry-after", 2 ** attempt))
            time.sleep(min(wait, 30))
            continue
        r.raise_for_status()
        ms = int((time.time() - t0) * 1000)
        return r.json()["choices"][0]["message"]["content"].strip(), ms
    raise RuntimeError("Groq: rate-limited after retries")


def record(pack: str, model: str = DEFAULT_MODEL, site_dir: Path = Path("site"),
           packs_dir: Path = Path("packs")) -> dict:
    key = os.environ.get("GROQ_API_KEY")
    pub = site_dir / "public" / "data"
    presets = json.loads((pub / "presets.json").read_text()).get(pack, []) if (pub / "presets.json").exists() else []
    if not presets:
        raise SystemExit(f"no presets for {pack!r}; run `stacks export-site` first")
    if not key:
        return {"recorded": 0, "note": "GROQ_API_KEY not set — recorded nothing (UI shows 'add your key to compare')"}

    svc = QueryService(packs_dir)
    out = []
    for q in presets:
        hits = svc.find(pack, q, 1)
        sec = svc.read(pack, hits[0]["id"]) if hits else None
        ctx = (f"# {sec['heading']}\n{sec['text']}" if sec and sec.get("text") else (sec["heading"] if sec else ""))[:1600]
        only_a, only_ms = _ask(key, model, ONLY_SYS, f"In the {pack} library: {q}")
        rel_a, rel_ms = _ask(key, model, RELATE_SYS, f"Documentation context:\n{ctx}\n\nQuestion about {pack}: {q}")
        out.append({"question": q,
                    "section": sec["heading"] if sec else None,
                    "section_url": (sec.get("url") if sec else None),
                    "ai_only": {"answer": only_a, "ms": only_ms},
                    "ai_relate": {"answer": rel_a, "ms": rel_ms},
                    "model": model, "date": date.today().isoformat()})

    pub.mkdir(parents=True, exist_ok=True)
    f = pub / "ai-answers.json"
    data = json.loads(f.read_text()) if f.exists() and f.read_text().strip() else {}
    data[pack] = out
    f.write_text(json.dumps(data, indent=2))
    return {"recorded": len(out), "file": str(f), "model": model}
