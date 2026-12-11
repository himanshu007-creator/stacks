"""Phase 3: drive the stdio MCP server through a real MCP client."""
import asyncio
import json
import os
import sys

import pytest

mcp_client = pytest.importorskip("mcp.client.stdio")
from mcp import ClientSession, StdioServerParameters  # noqa: E402
from mcp.client.stdio import stdio_client  # noqa: E402


def _content_json(result):
    """Pull the tool payload out of a CallToolResult."""
    if getattr(result, "structuredContent", None):
        sc = result.structuredContent
        return sc.get("result", sc)
    for item in result.content:
        if getattr(item, "text", None):
            return json.loads(item.text)
    return None


async def _drive(packs_dir):
    env = dict(os.environ, STACKS_PACKS_DIR=str(packs_dir))
    params = StdioServerParameters(
        command=sys.executable,
        args=["-m", "stacks.cli", "mcp", "--packs-dir", str(packs_dir)],
        env=env,
    )
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            tools = {t.name for t in (await session.list_tools()).tools}
            assert {"find", "read", "expand", "symbol"} <= tools, tools

            found = _content_json(await session.call_tool("find", {"pack": "demo", "query": "open a store", "k": 5}))
            assert found, "find returned nothing"
            sid = found[0]["id"]

            sec = _content_json(await session.call_tool("read", {"pack": "demo", "section_id": sid}))
            assert sec and sec.get("heading")

            exp = _content_json(await session.call_tool("expand", {"pack": "demo", "section_id": sid}))
            assert exp is not None

            sym = _content_json(await session.call_tool("symbol", {"pack": "demo", "name": "db.connect"}))
            assert sym and sym.get("name")
            return True


def test_mcp_tools_over_stdio(pack):
    assert asyncio.run(_drive(pack.parent)) is True
