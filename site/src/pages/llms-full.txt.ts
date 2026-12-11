import type { APIRoute } from "astro";
import { homeMarkdown, docsMarkdown, benchmarkMarkdown } from "../data/markdown";
import bench from "../data/benchmark.json";
export const GET: APIRoute = ({ site }) => {
  const base = (site?.toString() || "http://localhost:4321").replace(/\/$/, "");
  const body = [homeMarkdown(base), docsMarkdown(base), benchmarkMarkdown(base, bench as any)].join("\n\n---\n\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
