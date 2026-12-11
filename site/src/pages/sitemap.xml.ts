import type { APIRoute } from "astro";
import packs from "../data/packs.json";

export const GET: APIRoute = ({ site }) => {
  const base = (site?.toString() || "http://localhost:4321").replace(/\/$/, "");
  const now = new Date().toISOString().slice(0, 10);
  const routes = ["/", "/packs", "/benchmark", "/docs", "/app", "/judges"];
  for (const p of packs as { name: string }[]) routes.push(`/packs/${p.name}`);
  const urls = routes.map((r) => {
    const loc = base + (r === "/" ? "/" : r + "/");
    return `  <url><loc>${loc}</loc><lastmod>${now}</lastmod></url>`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
  return new Response(xml, { headers: { "Content-Type": "application/xml" } });
};
