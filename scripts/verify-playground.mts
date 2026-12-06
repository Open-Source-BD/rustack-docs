// Runs every playground example against a fresh PGlite (PostgreSQL 19) database.
// Usage: node scripts/verify-playground.mts
import { PGlite } from "@electric-sql/pglite";
import { examples } from "../lib/playground/examples.ts";
import { sqlMutates } from "../lib/playground/workbench.ts";
import { SEED_SQL } from "../lib/playground/seed.ts";
import { writeFileSync } from "node:fs";
let fails = 0;
for (const ex of examples) {
  if (sqlMutates(ex.sql) !== !!ex.mutates) {
    fails++;
    console.log(`FLAG ${ex.id.padEnd(24)} mutates flag does not match SQL`);
  }
  const db = await PGlite.create();
  await db.exec(SEED_SQL);
  try {
    const res = await db.exec(ex.sql, { rowMode: "array" });
    const last = res.filter(r => r.fields.length).at(-1);
    console.log(`OK   ${ex.id.padEnd(24)} results=${res.length} lastRows=${last?.rows.length ?? 0} ${last ? JSON.stringify(last.rows[0]).slice(0,80) : ""}`);
  } catch (e) {
    const expected = ex.id === "unique-violation";
    if (!expected) fails++;
    console.log(`${expected ? "OK!" : "FAIL"} ${ex.id.padEnd(24)} ${e.message}`);
  }
  await db.close();
}
writeFileSync("examples-playground.json", JSON.stringify(examples, null, 2)); // input for gen-playground-check.py
console.log("fails:", fails);
