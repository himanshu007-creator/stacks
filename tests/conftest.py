import pytest
from pathlib import Path

from stacks.models import RawPage, PackMeta
from stacks.parse import parse_page
from stacks.extract import extract

FIX = Path(__file__).parent / "fixtures"
BASE = "https://demo.example/docs"


def _raw(name: str) -> RawPage:
    md = (FIX / f"{name}.md").read_text()
    title = md.splitlines()[0].lstrip("# ").strip()
    return RawPage(url=f"{BASE}/{name}", title=title, markdown=md, fetched_at="2026-12-08")


@pytest.fixture
def raw_pages():
    return [_raw(n) for n in ("guide", "api", "cli")]


@pytest.fixture
def pages(raw_pages):
    return [parse_page(r) for r in raw_pages]


@pytest.fixture
def meta():
    return PackMeta(name="demo", source_url=BASE, licence="CC-BY-4.0",
                    built_at="2026-12-08", stacks_version="0.1.0", cli_name="demo")


@pytest.fixture
def graph(pages, meta):
    return extract(pages, meta)


@pytest.fixture
def pack(tmp_path, graph):
    from stacks.load import write_pack
    out = tmp_path / "demo.rl"
    write_pack(graph, out, pack_cli="demo")
    return out
