import { defineConfig } from "astro/config";

const SITE_URL = process.env.SITE_URL || "http://localhost:4321";

export default defineConfig({
  site: SITE_URL,
  output: "static",
  trailingSlash: "ignore",
  build: { inlineStylesheets: "auto", format: "directory" },
  devToolbar: { enabled: false },
  compressHTML: true,
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
});
