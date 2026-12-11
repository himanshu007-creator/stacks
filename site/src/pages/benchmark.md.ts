import type { APIRoute } from "astro";
import { benchmarkMarkdown } from "../data/markdown";
import bench from "../data/benchmark.json";
export const GET: APIRoute = ({ site }) => new Response(
  benchmarkMarkdown((site?.toString() || "http://localhost:4321").replace(/\/$/, ""), bench as any),
  { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
