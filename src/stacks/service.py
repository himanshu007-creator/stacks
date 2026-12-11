"""QueryService: read-only connections per pack, named recipes (plan 5.7)."""
from __future__ import annotations
import threading
from pathlib import Path

import relate

from . import queries as Q
from .config import PACKS_DIR


class QueryService:
    def __init__(self, packs_dir: Path | None = None):
        self.packs_dir = Path(packs_dir or PACKS_DIR)
        self._conns: dict[str, relate.Connection] = {}
        self._lock = threading.Lock()

    def _pack_path(self, pack: str) -> Path:
        p = self.packs_dir / f"{pack}.rl"
        if not p.exists():
            raise FileNotFoundError(f"no pack {pack!r} at {p}")
        return p

    def _conn(self, pack: str) -> relate.Connection:
        # relate connections are thread-bound; open per calling thread.
        key = f"{pack}:{threading.get_ident()}"
        with self._lock:
            c = self._conns.get(key)
            if c is None:
                c = relate.connect(str(self._pack_path(pack)))
                self._conns[key] = c
            return c

    def _rows(self, pack: str, cypher: str, params: dict) -> list[dict]:
        return self._conn(pack).execute(cypher, params).fetchall()

    def rows(self, pack: str, cypher: str, params: dict | None = None) -> list[dict]:
        """Internal read helper (no LIMIT guard). Shares the one cached connection."""
        return self._rows(pack, cypher, params or {})

    def list_packs(self) -> list[dict]:
        out = []
        for p in sorted(self.packs_dir.glob("*.rl")):
            try:
                out.extend(relate.connect(str(p)).execute(Q.LIST_PACKS).fetchall())
            except Exception as e:  # noqa: BLE001
                print(f"skip {p}: {e}")
        return out

    def find(self, pack: str, query: str, k: int = 8) -> list[dict]:
        return self._rows(pack, Q.FIND, {"terms": Q.query_terms(query), "k": k})

    def read(self, pack: str, section_id: str) -> dict | None:
        r = self._rows(pack, Q.READ, {"id": section_id})
        return r[0] if r else None

    def symbol(self, pack: str, name: str) -> dict | None:
        r = self._rows(pack, Q.SYMBOL, {"norm": name.strip().lower()})
        return r[0] if r and r[0].get("name") else None

    def expand(self, pack: str, section_id: str) -> dict | None:
        r = self._rows(pack, Q.EXPAND, {"id": section_id})
        return r[0] if r else None

    def prereqs(self, pack: str, page_id: str) -> list[dict]:
        return self._rows(pack, Q.PREREQS, {"id": page_id})

    def path(self, pack: str, from_id: str, to_id: str) -> list[dict]:
        return self._rows(pack, Q.PATH, {"from": from_id, "to": to_id})

    def deprecated(self, pack: str) -> list[dict]:
        return self._rows(pack, Q.DEPRECATED, {})

    def neighbours(self, pack: str, section_id: str, limit: int = 5) -> list[str]:
        """Section ids one graph-hop away (links, next/sub, prereq pages, shared caveats)."""
        rows = self._rows(pack, Q.NEIGHBOURS, {"id": section_id})
        return (rows[0]["ids"] if rows else [])[:limit]

    def cypher(self, pack: str, query: str) -> list[dict]:
        Q.guard_read_only(query)
        return self._rows(pack, query, {})

    def stats(self, pack: str) -> dict:
        from .load import REL_ENDPOINTS
        from .config import NODE_LABELS
        c = self._conn(pack)
        out = {"nodes": {}, "rels": {}}
        for lbl in sorted(NODE_LABELS):
            out["nodes"][lbl] = c.execute(f"MATCH (n:{lbl}) RETURN count(n) AS c").single()["c"]
        for rtype in sorted(list(REL_ENDPOINTS) + ["LINKS_TO"]):
            out["rels"][rtype] = c.execute(f"MATCH ()-[r:{rtype}]->() RETURN count(r) AS c").single()["c"]
        return out
