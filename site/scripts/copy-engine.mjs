// Copy the Relate WASM engine from node_modules into public/relate (gitignored,
// regenerated on build). Files must stay unbundled (the glue fetches siblings).
import { cpSync, mkdirSync, existsSync } from "node:fs";
const SRC = "node_modules/@relate/relate-wasm";
const DST = "public/relate";
const files = ["relate.js", "relate_bg.wasm", "trap.js", "snippets", "envelope.js", "opfs.js"];
if (!existsSync(SRC)) { console.error("relate-wasm not installed; run npm install"); process.exit(1); }
mkdirSync(DST, { recursive: true });
for (const f of files) cpSync(`${SRC}/${f}`, `${DST}/${f}`, { recursive: true });
console.log("copied Relate WASM engine to public/relate");
