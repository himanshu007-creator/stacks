import type { APIRoute } from "astro";
import { homeMarkdown } from "../data/markdown";
export const GET: APIRoute = ({ site }) => new Response(
  homeMarkdown((site?.toString() || "http://localhost:4321").replace(/\/$/, "")),
  { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
