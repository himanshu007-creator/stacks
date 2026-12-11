"""FastMCP server exposing QueryService as tools (plan 5.7)."""
from __future__ import annotations
from pathlib import Path

from mcp.server.fastmcp import FastMCP

from .service import QueryService

mcp = FastMCP("stacks")
_service = QueryService()


@mcp.tool()
def list_packs() -> list[dict]:
    """List installed docs packs with source and licence."""
    return _service.list_packs()


@mcp.tool()
def find(pack: str, query: str, k: int = 8) -> list[dict]:
    """Search a docs pack by keywords. Returns ranked sections with ids."""
    return _service.find(pack, query, k)


@mcp.tool()
def read(pack: str, section_id: str) -> dict | None:
    """Read one section: heading, text, code, caveats, neighbour ids."""
    return _service.read(pack, section_id)


@mcp.tool()
def symbol(pack: str, name: str) -> dict | None:
    """Everything known about a symbol: where defined, caveats, deprecations, examples."""
    return _service.symbol(pack, name)


@mcp.tool()
def expand(pack: str, section_id: str) -> dict | None:
    """One hop out from a section: linked pages, related caveats, prerequisites."""
    return _service.expand(pack, section_id)


@mcp.tool()
def prereqs(pack: str, page_id: str) -> list[dict]:
    """Transitive prerequisites of a page."""
    return _service.prereqs(pack, page_id)


@mcp.tool()
def path(pack: str, from_id: str, to_id: str) -> list[dict]:
    """Shortest reading path between two pages."""
    return _service.path(pack, from_id, to_id)


@mcp.tool()
def deprecated(pack: str) -> list[dict]:
    """Code examples still using deprecated symbols."""
    return _service.deprecated(pack)


@mcp.tool()
def cypher(pack: str, query: str) -> list[dict]:
    """Read-only Cypher escape hatch (must include LIMIT; writes rejected)."""
    return _service.cypher(pack, query)


def run(packs_dir: str | None = None) -> None:
    global _service
    if packs_dir:
        _service = QueryService(Path(packs_dir))
    mcp.run()  # stdio


if __name__ == "__main__":
    run()
