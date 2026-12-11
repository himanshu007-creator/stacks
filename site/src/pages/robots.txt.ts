import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const base = (site?.toString() || "http://localhost:4321").replace(/\/$/, "");
  const body = `# Stacks — search and AI crawlers welcome by default
User-agent: *
Allow: /
Disallow: /styleguide

Sitemap: ${base}/sitemap.xml
`;
  return new Response(body, { headers: { "Content-Type": "text/plain" } });
};
