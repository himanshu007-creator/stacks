"""Context.dev map + per-URL scrape, with disk cache (plan 5.3)."""
from __future__ import annotations
import asyncio
import hashlib
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx

from .config import API_BASE, CACHE_DIR, EXCLUDE_URL, normalise_url, require_api_key
from .models import RawPage

_EXCLUDE = re.compile(EXCLUDE_URL, re.I)


def _headers() -> dict:
    return {"Authorization": f"Bearer {require_api_key()}"}


def _cache_dir(pack: str) -> Path:
    d = CACHE_DIR / pack
    d.mkdir(parents=True, exist_ok=True)
    return d


def map_site(domain: str, url_regex: str | None, pack: str, max_links: int = 2000) -> list[str]:
    params = {"domain": domain, "maxLinks": max_links}
    if url_regex:
        params["urlRegex"] = url_regex
    r = httpx.get(f"{API_BASE}/web/urls", params=params, headers=_headers(), timeout=60)
    r.raise_for_status()
    data = r.json()
    (_cache_dir(pack) / "_map.json").write_text(json.dumps(data, indent=0))
    raw = data.get("urls", data) if isinstance(data, dict) else data
    urls = [u["url"] if isinstance(u, dict) else u for u in raw]
    # normalise, de-dup, drop non-doc
    seen, out = set(), []
    for u in urls:
        nu = normalise_url(u)
        if nu in seen or _EXCLUDE.search(nu):
            continue
        seen.add(nu)
        out.append(nu)
    return out


def estimate_credits(n_urls: int) -> int:
    return n_urls + 1  # 1 per scrape + 1 map


async def _scrape_one(client: httpx.AsyncClient, url: str, cdir: Path, sem: asyncio.Semaphore) -> RawPage | None:
    cache = cdir / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    if cache.exists():
        d = json.loads(cache.read_text())
        return RawPage(**d) if d else None
    body = {"url": url, "formats": {"markdown": True}, "sharedParams": {"mainContentOnly": True}}
    async with sem:
        for attempt in range(3):
            try:
                r = await client.post(f"{API_BASE}/web/scrape", json=body, headers=_headers(), timeout=90)
                if r.status_code in (429, 500, 502, 503, 504):
                    await asyncio.sleep(2 ** attempt)
                    continue
                r.raise_for_status()
                data = r.json()
                md = (data.get("markdown") or {}).get("data", "") if isinstance(data.get("markdown"), dict) else ""
                title = (data.get("metadata") or {}).get("title") or _title_from_md(md) or url
                if not md.strip():
                    cache.write_text("null")
                    return None
                page = RawPage(url=url, title=title, markdown=md,
                               fetched_at=datetime.now(timezone.utc).isoformat())
                cache.write_text(json.dumps(page.__dict__))
                return page
            except (httpx.HTTPError,) as e:
                if attempt == 2:
                    print(f"  scrape failed {url}: {e}")
                    return None
                await asyncio.sleep(2 ** attempt)
    return None


def _title_from_md(md: str) -> str:
    for line in md.splitlines():
        if line.startswith("# "):
            return line[2:].strip()
    return ""


async def _fetch_all_async(urls: list[str], cdir: Path, concurrency: int) -> list[RawPage]:
    sem = asyncio.Semaphore(concurrency)
    async with httpx.AsyncClient() as client:
        tasks = [_scrape_one(client, u, cdir, sem) for u in urls]
        done = 0
        pages = []
        for coro in asyncio.as_completed(tasks):
            p = await coro
            done += 1
            if done % 10 == 0 or done == len(tasks):
                print(f"  scraped {done}/{len(tasks)}")
            if p:
                pages.append(p)
        return pages


def fetch_all(domain: str, url_regex: str | None, pack: str,
              max_pages: int = 1500, concurrency: int = 8) -> list[RawPage]:
    urls = map_site(domain, url_regex, pack)[:max_pages]
    cdir = _cache_dir(pack)
    cached = sum(1 for u in urls if (cdir / (hashlib.sha1(u.encode()).hexdigest() + ".json")).exists())
    print(f"  {len(urls)} URLs ({cached} cached); est ~{estimate_credits(len(urls) - cached)} credits")
    t0 = time.time()
    pages = asyncio.run(_fetch_all_async(urls, cdir, concurrency))
    print(f"  fetched {len(pages)} non-empty pages in {time.time()-t0:.1f}s")
    return pages
