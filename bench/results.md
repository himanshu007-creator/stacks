# Benchmark: graph expansion vs keyword-only (generated from packs)

Reproduce: `python bench/run.py` (no API key; reads packs/*.rl).

152 questions generated from real sections across 4 packs (96 multi-hop, 56 single). Recall of gold sections, Arm A = keyword `find`, Arm B = `find` + one graph hop.

## Pack: aisdk
| subset | A@5 | B@5 | A@8 | B@8 |
|---|---|---|---|---|
| all | 0.78 | 0.78 | 0.83 | 0.89 |
| single | 0.93 | 0.93 | 0.93 | 0.93 |
| multi | 0.69 | 0.69 | 0.77 | 0.88 |

## Pack: drizzle
| subset | A@5 | B@5 | A@8 | B@8 |
|---|---|---|---|---|
| all | 0.66 | 0.66 | 0.67 | 0.84 |
| single | 0.79 | 0.79 | 0.79 | 0.79 |
| multi | 0.58 | 0.58 | 0.60 | 0.88 |

## Pack: fastmcp
| subset | A@5 | B@5 | A@8 | B@8 |
|---|---|---|---|---|
| all | 0.67 | 0.71 | 0.70 | 0.92 |
| single | 0.93 | 0.93 | 0.93 | 0.93 |
| multi | 0.52 | 0.58 | 0.56 | 0.92 |

## Pack: typer
| subset | A@5 | B@5 | A@8 | B@8 |
|---|---|---|---|---|
| all | 0.76 | 0.76 | 0.84 | 0.83 |
| single | 1.00 | 1.00 | 1.00 | 1.00 |
| multi | 0.62 | 0.62 | 0.75 | 0.73 |

## All packs
| subset | A@5 | B@5 | A@8 | B@8 |
|---|---|---|---|---|
| all | 0.72 | 0.73 | 0.76 | 0.87 |
| single | 0.91 | 0.91 | 0.91 | 0.91 |
| multi | 0.60 | 0.62 | 0.67 | 0.85 |
