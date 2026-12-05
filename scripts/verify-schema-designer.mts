// Generates SQL, migration and entities for every template (plus an edge-case
// schema) and writes them to a scratch Rust crate so they can be compiled and run.
// Usage: node scripts/verify-schema-designer.mts <out-dir>
import { mkdirSync, writeFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { templates } from "../lib/schema-designer/templates.ts";
import { toEntities, toMigration, toSql, validate } from "../lib/schema-designer/generate.ts";
import type { Schema } from "../lib/schema-designer/model.ts";

const c = (table: string, name: string, type: string, extra: Record<string, unknown> = {}) => ({
  id: `c_${table}_${name}`, name, type, pk: false, identity: false, nullable: false, unique: false, default: "", ...extra,
});
const edge: Schema = {
  version: 1,
  tables: [
    { id: "t_users", name: "users", x: 0, y: 0, columns: [c("users", "id", "integer", { pk: true, identity: true }), c("users", "email", "varchar", { unique: true })] },
    { id: "t_profiles", name: "profiles", x: 0, y: 0, columns: [c("profiles", "id", "integer", { pk: true, identity: true }), c("profiles", "user_id", "integer", { unique: true }), c("profiles", "bio", "text", { nullable: true })] },
    { id: "t_messages", name: "messages", x: 0, y: 0, columns: [c("messages", "id", "bigint", { pk: true, identity: true }), c("messages", "sender_id", "integer"), c("messages", "recipient_id", "integer"), c("messages", "body", "text")] },
    { id: "t_order", name: "order", x: 0, y: 0, columns: [c("order", "id", "smallint", { pk: true, identity: true }), c("order", "type", "varchar", { default: "'standard'" }), c("order", "amount", "numeric"), c("order", "rating", "real", { nullable: true }), c("order", "happened_at", "timestamp"), c("order", "payload", "bytea", { nullable: true }), c("order", "code", "uuid", { nullable: true, unique: true }), c("order", "day", "date", { nullable: true }), c("order", "at", "time", { nullable: true }), c("order", "score", "double precision", { default: "0" }), c("order", "active", "boolean", { default: "true" }), c("order", "meta", "jsonb", { default: "'{}'" })] },
  ],
  relations: [
    { id: "r1", from: { table: "t_profiles", column: "c_profiles_user_id" }, to: { table: "t_users", column: "c_users_id" }, onDelete: "CASCADE" },
    { id: "r2", from: { table: "t_messages", column: "c_messages_sender_id" }, to: { table: "t_users", column: "c_users_id" }, onDelete: "CASCADE" },
    { id: "r3", from: { table: "t_messages", column: "c_messages_recipient_id" }, to: { table: "t_users", column: "c_users_id" }, onDelete: "RESTRICT" },
  ],
} as Schema;

const out = process.argv[2] ?? "/tmp/schema-check";
const all: [string, Schema][] = [...templates.filter((t) => t.id !== "empty").map((t) => [t.id, t.schema()] as [string, Schema]), ["edge", edge]];
let failed = 0;
for (const [name, schema] of all) {
  const issues = validate(schema).filter((i) => i.level === "error");
  console.log(`${name}: ${issues.length} validation errors`, issues.map((i) => i.message.en));
  const sql = toSql(schema);
  const db = await PGlite.create();
  await db.exec("CREATE EXTENSION IF NOT EXISTS pgcrypto").catch(() => {});
  try { await db.exec(sql); console.log(`${name}: SQL OK in PGlite`); } catch (e) { failed++; console.log(`${name}: SQL FAILED`, (e as Error).message); }
  await db.close();
  const dir = `${out}/${name}`;
  mkdirSync(`${dir}/src/entities`, { recursive: true });
  writeFileSync(`${dir}/schema.sql`, sql);
  writeFileSync(`${dir}/src/migration.rs`, toMigration(schema));
  for (const f of toEntities(schema)) writeFileSync(`${dir}/${f.path}`, f.content);
}
process.exit(failed ? 1 : 0);
