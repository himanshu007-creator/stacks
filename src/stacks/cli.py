"""Typer CLI: build, query, show, cypher, stats, mcp (plan 5.8)."""
from __future__ import annotations
import json
from datetime import date
from pathlib import Path

import typer

from . import __version__
from .config import PACKS_DIR

app = typer.Typer(add_completion=False, help="Stacks — docs sites as Relate graph packs.")


@app.command()
def build(
    domain: str,
    name: str = typer.Option(..., "--name", help="pack name"),
    url_regex: str = typer.Option(None, "--url-regex"),
    max_pages: int = typer.Option(1500, "--max-pages"),
    licence: str = typer.Option("UNKNOWN", "--licence"),
    cli_name: str = typer.Option("", "--cli-name", help="library CLI prefix, e.g. 'relate'"),
    yes: bool = typer.Option(False, "--yes"),
):
    """Fetch, parse, extract and write packs/<name>.rl."""
    from .fetch import fetch_all, map_site, estimate_credits
    from .parse import parse_page
    from .extract import extract
    from .load import write_pack
    from .models import PackMeta

    urls = map_site(domain, url_regex, name)[:max_pages]
    est = estimate_credits(len(urls))
    typer.echo(f"map: {len(urls)} URLs; estimated ~{est} credits (cache reused where present)")
    if len(urls) > 500 and not yes:
        raise typer.Exit("over 500 pages; re-run with --yes to confirm the credit spend")

    pages_raw = fetch_all(domain, url_regex, name, max_pages=max_pages)
    pages = [parse_page(r) for r in pages_raw]
    meta = PackMeta(name=name, source_url=domain if domain.startswith("http") else f"https://{domain}",
                    licence=licence, built_at=date.today().isoformat(),
                    stacks_version=__version__, cli_name=cli_name)
    graph = extract(pages, meta)
    out = PACKS_DIR / f"{name}.rl"
    counts = write_pack(graph, out, pack_cli=cli_name)
    typer.echo(f"wrote {out}")
    for k, v in counts.items():
        typer.echo(f"  {k}: {v}")


@app.command()
def stats(pack: str):
    """Counts by label and relationship type."""
    from .service import QueryService
    s = QueryService().stats(pack)
    typer.echo("nodes:")
    for k, v in s["nodes"].items():
        typer.echo(f"  {k:12} {v}")
    typer.echo("rels:")
    for k, v in s["rels"].items():
        typer.echo(f"  {k:14} {v}")


@app.command()
def query(pack: str, text: str, k: int = typer.Option(8, "-k")):
    """Ranked keyword search (find)."""
    from .service import QueryService
    for r in QueryService().find(pack, text, k):
        typer.echo(f"[{r['matched']}/{r['score']}] {r['heading']}  —  {r['page']}")
        typer.echo(f"    {r['id']}  {r['url']}")


@app.command()
def show(pack: str, section_id: str):
    """Full section (read)."""
    from .service import QueryService
    r = QueryService().read(pack, section_id)
    if not r:
        raise typer.Exit("no such section")
    typer.echo(f"# {r['heading']}\n{r['url']}\n\n{r['text']}")
    for c in r["code"]:
        if c.get("code"):
            typer.echo(f"\n```{c.get('lang','')}\n{c['code']}\n```")
    for k in r["caveats"]:
        if k.get("text"):
            typer.echo(f"\n[{k['kind']}] {k['text']}")


@app.command()
def cypher(pack: str, query: str):
    """Read-only Cypher escape hatch."""
    from .service import QueryService
    try:
        rows = QueryService().cypher(pack, query)
    except ValueError as e:
        typer.secho(f"rejected: {e}", fg=typer.colors.RED, err=True)
        raise typer.Exit(code=1)
    for row in rows:
        typer.echo(json.dumps(row, default=str))


@app.command("export-web")
def export_web_cmd(pack: str, out: str = typer.Option("site/public/packs", "--out")):
    """Write a pack as chunked JSON for the in-browser engine."""
    from .export_site import export_web
    m = export_web(pack, PACKS_DIR, Path(out))
    typer.echo(f"wrote {out}/{pack} ({m['bytes']} bytes)")


@app.command("export-site")
def export_site_cmd(site: str = typer.Option("site", "--site")):
    """Export all real data the website consumes (graph, demo, packs, benchmark, /app)."""
    from .export_site import export_all
    root = Path(__file__).resolve().parents[2]
    r = export_all(PACKS_DIR, Path(site), root)
    typer.echo(json.dumps(r, indent=2))


@app.command("record-ai")
def record_ai_cmd(pack: str = typer.Option(..., "--pack"), model: str = typer.Option("openai/gpt-oss-120b", "--model"),
                  site: str = typer.Option("site", "--site"), packs: str = typer.Option(str(PACKS_DIR), "--packs-dir")):
    """Record real AI-only vs AI+Relate answers for the preset questions. Needs GROQ_API_KEY (env only)."""
    from .record_ai import record
    typer.echo(json.dumps(record(pack, model, Path(site), Path(packs)), indent=2))


@app.command()
def mcp(packs_dir: str = typer.Option(str(PACKS_DIR), "--packs-dir")):
    """Start the MCP server on stdio."""
    from .mcp_server import run
    run(packs_dir)


if __name__ == "__main__":
    app()
