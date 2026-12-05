/**
 * Self-host PGlite (PostgreSQL compiled to WebAssembly) for the playground.
 * Copies the ESM build and its wasm/data files to public/pglite, where the
 * browser loads them at runtime. Runs before `dev` and `build`.
 */
import fs from "node:fs";
import path from "node:path";

const src = "node_modules/@electric-sql/pglite/dist";
const dest = "public/pglite";
const keep = (f) => /^(index|pglite|initdb|chunk-[\w]+)\.js$/.test(f) || /\.(wasm|data)$/.test(f);

fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(path.join(dest, "fs"), { recursive: true });
for (const f of fs.readdirSync(src)) {
  if (keep(f)) fs.copyFileSync(path.join(src, f), path.join(dest, f));
}
// Optional filesystem backends are imported lazily by name; ship them too.
for (const f of fs.readdirSync(path.join(src, "fs"))) {
  if (f.endsWith(".js")) fs.copyFileSync(path.join(src, "fs", f), path.join(dest, "fs", f));
}
const version = JSON.parse(fs.readFileSync("node_modules/@electric-sql/pglite/package.json", "utf8")).version;
fs.writeFileSync(path.join(dest, "VERSION"), version);
console.log(`pglite ${version} copied to ${dest}`);
