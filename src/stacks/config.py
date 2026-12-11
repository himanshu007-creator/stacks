"""Paths, env, and the fixed label/relationship whitelists (Hard Rule 6)."""
from __future__ import annotations
import hashlib
import os
import re as _re
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

PACKS_DIR = Path(os.environ.get("STACKS_PACKS_DIR", "./packs"))
CACHE_DIR = Path(os.environ.get("STACKS_CACHE_DIR", "./.cache"))
API_BASE = "https://api.context.dev/v1"
API_KEY_ENV = "CONTEXT_DEV_API_KEY"

# Fixed whitelists. Cypher labels/types are ONLY ever drawn from these sets and
# interpolated into query text; all values flow through parameters (Rule 6).
NODE_LABELS = frozenset({
    "Pack", "Page", "Section", "CodeBlock", "Symbol", "Caveat", "Term", "Change",
})
REL_TYPES = frozenset({
    "HAS_PAGE", "CHILD_OF", "HAS_SECTION", "SUBSECTION_OF", "NEXT", "LINKS_TO",
    "PREREQ", "HAS_CODE", "DEFINES", "MENTIONS", "USES", "MEMBER_OF",
    "DEPRECATED_BY", "HAS_CAVEAT", "ABOUT", "HITS", "AFFECTS",
})
SYMBOL_KINDS = frozenset({
    "function", "method", "class", "endpoint", "cli_command", "cli_flag",
    "config_key", "keyword", "error",
})
CAVEAT_KINDS = frozenset({"warning", "note", "deprecated", "limitation"})

# Labels needing an index (plan 4.3). (label, prop)
INDEXES = [
    ("Page", "id"), ("Section", "id"), ("CodeBlock", "id"), ("Symbol", "id"),
    ("Symbol", "norm"), ("Caveat", "id"), ("Term", "text"), ("Pack", "name"),
]

# URL patterns to drop when mapping (plan 5.3 step 3).
EXCLUDE_URL = r"(/blog/|/changelog/page/|/tag/|\.(png|jpg|jpeg|gif|svg|webp|pdf|zip|tar|gz)$)"


def require_api_key() -> str:
    key = os.environ.get(API_KEY_ENV)
    if not key:
        raise SystemExit(
            f"{API_KEY_ENV} is not set. Build needs a Context.dev key "
            "(export it; it is never written to disk). Runtime commands do not."
        )
    return key


def assert_label(label: str) -> str:
    if label not in NODE_LABELS:
        raise ValueError(f"label not in whitelist: {label!r}")
    return label


def assert_rel(rtype: str) -> str:
    if rtype not in REL_TYPES:
        raise ValueError(f"rel type not in whitelist: {rtype!r}")
    return rtype


def normalise_url(url: str) -> str:
    """Lowercase host, drop fragment+query, strip trailing slash. Stable for ids."""
    s = urlsplit(url.strip())
    path = s.path.rstrip("/") or "/"
    return urlunsplit((s.scheme.lower(), s.netloc.lower(), path, "", ""))


def page_id(url: str) -> str:
    return hashlib.sha1(normalise_url(url).encode()).hexdigest()[:12]


def url_path(url: str) -> str:
    return urlsplit(normalise_url(url)).path


_SLUG = _re.compile(r"[^a-z0-9]+")


def slugify(text: str) -> str:
    return _SLUG.sub("-", text.lower()).strip("-") or "section"
