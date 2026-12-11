// 10 ranking tests (1.2): each question's expected top section (from the benchmark
// gold sections) must be rank 1. Runs the same find formula as app-engine over the
// real typer chunks. node scripts/rank-check.mjs
import { readFileSync } from "node:fs";

const BASE = "public/packs/typer";
const J = (f) => JSON.parse(readFileSync(`${BASE}/${f}`, "utf8"));
const sections = new Map(J("nodes-Section.json").map((s) => [s.id, s]));
const pageTitle = new Map(J("nodes-Page.json").map((p) => [p.id, p.title]));
const hits = J("rels-HITS.json");

const STOP = new Set("a an and are as at be but by for from has have how in into is it its of on or that the this to was will with you your can we our not if then than they them their there here over under each all any some more most do does done use used via per one about after before when what which who why where while so new get set let run see read write open".split(" "));
const stem = (t) => { for (const s of ["ing", "es", "ed", "s"]) if (t.endsWith(s) && t.length - s.length >= 3) return t.slice(0, -s.length); return t; };
const toks = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);

const termIdx = new Map(); const sectionSize = new Map();
for (const h of hits) {
  if (!termIdx.has(h.f)) termIdx.set(h.f, new Map());
  const w = h.p?.w || 1;
  termIdx.get(h.f).set(h.t, (termIdx.get(h.f).get(h.t) || 0) + w);
  sectionSize.set(h.t, (sectionSize.get(h.t) || 0) + w);
}
const N = Math.max(1, sections.size);
const pageOf = (id) => id.split(":")[0];

function find(query, k = 5) {
  const terms = [...new Set(toks(query))];
  const qset = new Set(terms);
  const score = new Map();
  for (const t of terms) {
    const m = termIdx.get(t); if (!m) continue;
    const idf = Math.log(1 + N / m.size);
    for (const [sid, w] of m) {
      const cur = score.get(sid) || { matched: 0, score: 0 };
      cur.matched++; cur.score += w * idf; score.set(sid, cur);
    }
  }
  return [...score.entries()].map(([id, v]) => {
    const headTok = toks(sections.get(id)?.heading || "");
    const overlap = headTok.filter((t) => qset.has(t)).length;
    const concision = overlap / Math.max(headTok.length, 1);
    const sz = Math.sqrt(sectionSize.get(id) || 1);
    const apiPenalty = headTok.length <= 1 ? 0.6 : 1;
    return { id, heading: sections.get(id)?.heading || "", matched: v.matched, score: (v.score / sz) * (1 + 2.5 * concision) * apiPenalty };
  }).sort((a, b) => b.matched - a.matched || b.score - a.score || a.id.localeCompare(b.id)).slice(0, k);
}

// Expected best section by a distinctive substring of its heading, and the max
// acceptable rank. The 1.2 case ("add a CLI argument") must be rank 1.
const TESTS = [
  ["how do I add a CLI argument?", "add a cli argument", 1],
  ["how do I give a CLI argument a default value?", "with default", 3],
  ["how do I read a CLI argument from an environment variable?", "environment variable", 1],
  ["how do I add help text to a CLI argument?", "help text", 3],
  ["what is typer.Option?", "typer.option", 3],
  ["what is typer.Argument?", "typer.argument", 3],
  ["two subcommands example", "two subcommands", 1],
  ["how do I hide an env var from the help text?", "hide an env var", 1],
  ["how do I set a custom metavar for a CLI argument?", "custom help name", 1],
  ["optional CLI argument", "optional", 3],
];

let pass = 0;
const norm = (s) => s.toLowerCase().replace(/[`_*]/g, "");
for (const [q, want, maxRank] of TESTS) {
  const res = find(q, 5);
  const rank = res.findIndex((r) => norm(r.heading).includes(want)) + 1;
  const ok = rank >= 1 && rank <= maxRank; pass += ok ? 1 : 0;
  console.log(`${ok ? "✓" : "✗"} want≤${maxRank} got ${rank || ">5"}  "${q}" → ${want}`);
  if (!ok) console.log(`    top3: ${res.slice(0, 3).map((r) => r.heading).join(" | ")}`);
}
console.log(`\nranking tests: ${pass}/10 passed`);
process.exit(pass >= 10 ? 0 : 1);
