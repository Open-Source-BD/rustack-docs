/* --------------------------------------------------------------- database */

export interface PgResult {
  rows: unknown[][];
  fields: { name: string; dataTypeID: number }[];
  command?: string;
  affectedRows?: number;
}

export interface PgDb {
  exec(sql: string, options?: { rowMode?: "array" | "object" }): Promise<PgResult[]>;
  close(): Promise<void>;
}

export type DbStage = "engine" | "seed";

export type DbState = { status: "loading"; stage: DbStage } | { status: "ready"; db: PgDb } | { status: "failed"; message: string };

/** `token` identifies the run that produced a result; only the latest run's result is shown. */
export type RunState =
  | { kind: "idle" }
  | { kind: "ok"; token: number; results: PgResult[]; ms: number; /** The SQL that ran. */ sql: string }
  | { kind: "error"; token: number; message: string; detail?: string; hint?: string; position?: string; location?: { line: number; column: number }; ms: number };

/**
 * PGlite is self-hosted from /pglite (see scripts/copy-pglite.mjs) and loaded
 * on demand, so documentation pages never download the 3 MB (gzipped) engine.
 * `onStage` reports progress: "engine" while PGlite downloads and starts, "seed" while the sample tables are created.
 */
export async function createDatabase(seed: string, onStage?: (stage: DbStage) => void): Promise<PgDb> {
  onStage?.("engine");
  const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "/pglite/index.js" as string)) as {
    PGlite: { create(): Promise<PgDb> };
  };
  const db = await mod.PGlite.create();
  if (seed) {
    onStage?.("seed");
    await db.exec(seed);
  }
  return db;
}

export const SCHEMA_SQL = `SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position`;

export async function readSchema(db: PgDb): Promise<Record<string, { name: string; type: string }[]>> {
  const [res] = await db.exec(SCHEMA_SQL, { rowMode: "array" });
  const tables: Record<string, { name: string; type: string }[]> = {};
  // Parents before children, then anything the user created.
  for (const name of ["users", "posts", "tags", "post_tags"]) tables[name] = [];
  for (const [table, column, type] of (res?.rows ?? []) as string[][]) {
    (tables[table!] ??= []).push({ name: column!, type: type! });
  }
  for (const name of Object.keys(tables)) if (!tables[name]!.length) delete tables[name];
  return tables;
}
