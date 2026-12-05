"use client";

import * as React from "react";
import type { SQLNamespace } from "@codemirror/lang-sql";
import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  DatabaseIcon,
  LinkSimpleIcon,
  PlayIcon,
  TableIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import { CodeBlock } from "@/components/expressive/code-block";
import { Tab, Tabs, TabsList, TabsPanel } from "@/components/expressive/tabs";
import type { Dict } from "@/lib/i18n";
import type { Category, Example } from "@/lib/playground/examples";
import type { Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";
import { SqlEditor, type SqlEditorHandle } from "./sql-editor";

/* ------------------------------------------------------------------ types */

export type ExampleView = Example & { seaormHtml: string };

interface PgResult {
  rows: unknown[][];
  fields: { name: string; dataTypeID: number }[];
  command?: string;
  affectedRows?: number;
}

interface PgDb {
  exec(sql: string, options?: { rowMode?: "array" | "object" }): Promise<PgResult[]>;
  close(): Promise<void>;
}

type DbState = { status: "loading" } | { status: "ready"; db: PgDb } | { status: "failed"; message: string };

type RunState =
  | { kind: "idle" }
  | { kind: "ok"; results: PgResult[]; ms: number }
  | { kind: "error"; message: string; detail?: string; hint?: string; ms: number };

/* --------------------------------------------------------------- database */

/**
 * PGlite is self-hosted from /pglite (see scripts/copy-pglite.mjs) and loaded
 * on demand, so documentation pages never download the 3 MB (gzipped) engine.
 */
async function createDatabase(seed: string): Promise<PgDb> {
  const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "/pglite/index.js" as string)) as {
    PGlite: { create(): Promise<PgDb> };
  };
  const db = await mod.PGlite.create();
  await db.exec(seed);
  return db;
}

const SCHEMA_SQL = `SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position`;

async function readSchema(db: PgDb): Promise<Record<string, { name: string; type: string }[]>> {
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

/* ---------------------------------------------------------------- helpers */

function formatCell(value: unknown): { text: string; muted?: boolean } {
  if (value === null || value === undefined) return { text: "NULL", muted: true };
  if (value instanceof Date) return { text: value.toISOString().replace("T", " ").replace(".000Z", "Z") };
  if (typeof value === "bigint") return { text: value.toString() };
  if (typeof value === "object") return { text: JSON.stringify(value) };
  return { text: String(value) };
}

/** Share links carry the SQL in the hash, so nothing is sent to a server. */
function encodeSql(sql: string) {
  const bytes = new TextEncoder().encode(sql);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeSql(value: string) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function parseHash(hash: string): { exampleId?: string; sql?: string; empty: boolean } {
  const params = new URLSearchParams(hash.slice(1));
  const sql = params.get("sql");
  // #empty=1 (from the schema designer): start without the sample tables.
  const empty = params.get("empty") === "1";
  try {
    return { exampleId: params.get("example") ?? undefined, sql: sql ? decodeSql(sql) : undefined, empty };
  } catch {
    return { empty };
  }
}

const MAX_ROWS = 500;
/** int2, int4, int8, float4, float8, numeric: right-aligned like psql. */
const NUMERIC_TYPES = new Set([20, 21, 23, 700, 701, 1700]);

/* -------------------------------------------------------------- component */

export function Playground({
  locale,
  dict,
  examples,
  categories,
  seed,
}: {
  locale: Locale;
  dict: Dict;
  examples: ExampleView[];
  categories: { id: Category; title: Record<Locale, string> }[];
  seed: string;
}) {
  const d = dict.pg;
  const [db, setDb] = React.useState<DbState>({ status: "loading" });
  const [schema, setSchema] = React.useState<Record<string, { name: string; type: string }[]>>({});
  const [exampleId, setExampleId] = React.useState(examples[0]!.id);
  const [sql, setSql] = React.useState(examples[0]!.sql);
  const [run, setRun] = React.useState<RunState>({ kind: "idle" });
  const [running, setRunning] = React.useState(false);
  const [tab, setTab] = React.useState<"sql" | "seaorm">("sql");
  const [notice, setNotice] = React.useState("");
  const editor = React.useRef<SqlEditorHandle>(null);
  const dbRef = React.useRef<PgDb | null>(null);

  const example = examples.find((e) => e.id === exampleId);
  const edited = !example || example.sql !== sql;

  // Shared links: #example=<id> or #sql=<base64url>. Applied while rendering
  // ("adjusting state when an input changes"), so there's no effect-driven re-render.
  const hash = React.useSyncExternalStore(subscribeHash, () => location.hash, () => "");
  const [appliedHash, setAppliedHash] = React.useState("");
  const [emptyDb, setEmptyDb] = React.useState(false);
  if (hash !== appliedHash) {
    setAppliedHash(hash);
    const fromHash = parseHash(hash);
    if (fromHash.empty !== emptyDb) setEmptyDb(fromHash.empty);
    if (fromHash.sql !== undefined && fromHash.sql !== sql) {
      setExampleId("");
      setSql(fromHash.sql);
    } else if (fromHash.exampleId && fromHash.exampleId !== exampleId && examples.some((e) => e.id === fromHash.exampleId)) {
      setExampleId(fromHash.exampleId);
      setSql(examples.find((e) => e.id === fromHash.exampleId)!.sql);
    }
  }

  // Boot the database once.
  React.useEffect(() => {
    let cancelled = false;
    createDatabase(emptyDb ? "" : seed)
      .then(async (instance) => {
        if (cancelled) return void instance.close();
        dbRef.current = instance;
        setSchema(await readSchema(instance));
        setDb({ status: "ready", db: instance });
      })
      .catch((e: unknown) => setDb({ status: "failed", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancelled = true;
      void dbRef.current?.close();
      dbRef.current = null;
    };
  }, [seed, emptyDb]);

  const execute = React.useCallback(async () => {
    const instance = dbRef.current;
    if (!instance || running || !sql.trim()) return;
    setRunning(true);
    const started = performance.now();
    try {
      const results = await instance.exec(sql, { rowMode: "array" });
      setRun({ kind: "ok", results, ms: performance.now() - started });
    } catch (e) {
      const err = e as { message?: string; detail?: string; hint?: string };
      setRun({ kind: "error", message: err.message ?? String(e), detail: err.detail, hint: err.hint, ms: performance.now() - started });
      // A failed statement inside BEGIN leaves the session aborted; start clean next time.
      await instance.exec("ROLLBACK").catch(() => {});
    } finally {
      setSchema(await readSchema(instance).catch(() => schema));
      setRunning(false);
    }
  }, [running, sql, schema]);

  const choose = (id: string) => {
    const next = examples.find((e) => e.id === id);
    if (!next) return;
    setExampleId(id);
    setSql(next.sql);
    setRun({ kind: "idle" });
    history.replaceState(null, "", `#example=${id}`);
  };

  const reset = async () => {
    setDb({ status: "loading" });
    await dbRef.current?.close().catch(() => {});
    dbRef.current = null;
    try {
      const instance = await createDatabase(emptyDb ? "" : seed);
      dbRef.current = instance;
      setSchema(await readSchema(instance));
      setDb({ status: "ready", db: instance });
      setRun({ kind: "idle" });
      setNotice(d.resetDone);
    } catch (e) {
      setDb({ status: "failed", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const share = async () => {
    const hash = edited ? `#sql=${encodeSql(sql)}` : `#example=${exampleId}`;
    const url = `${location.origin}${location.pathname}${hash}`;
    history.replaceState(null, "", hash);
    try {
      await navigator.clipboard.writeText(url);
      setNotice(d.shared);
    } catch {
      setNotice(url);
    }
  };

  // CodeMirror's autocomplete schema: { table: [columns] }
  const completion = React.useMemo<SQLNamespace>(
    () => Object.fromEntries(Object.entries(schema).map(([table, cols]) => [table, cols.map((c) => c.name)])),
    [schema],
  );

  const ready = db.status === "ready";
  const isMacLike = React.useSyncExternalStore(
    noop,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );

  return (
    <div className="mx-auto grid max-w-[110rem] lg:h-[calc(100dvh-4rem)] lg:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)_16rem]">
      {/* ------------------------------------------------ examples (desktop) */}
      <nav aria-label={d.examples} className="hidden overflow-y-auto border-e border-outline-variant/60 px-3 py-6 lg:block">
        <ExampleList locale={locale} examples={examples} categories={categories} current={exampleId} onChoose={choose} />
      </nav>

      {/* ------------------------------------------------------------- main */}
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-col gap-4 px-4 py-6 outline-none sm:px-6 lg:overflow-y-auto [&>*]:shrink-0">
        <header className="flex flex-col gap-2">
          <h1 className="text-headline-small font-semibold text-on-surface">{d.title}</h1>
          <p className="max-w-3xl text-body-medium text-on-surface-variant">{d.lead}</p>
        </header>

        {/* Examples on small screens: a native select is the most usable picker there. */}
        <label className="flex flex-col gap-1 lg:hidden">
          <span className="text-label-large text-on-surface-variant">{d.pickExample}</span>
          <select
            value={exampleId}
            onChange={(e) => choose(e.target.value)}
            className="focus-ring h-12 rounded-shape-small border border-outline bg-surface-container-lowest px-3 text-body-large text-on-surface"
          >
            {exampleId === "" && <option value="">—</option>}
            {categories.map((c) => (
              <optgroup key={c.id} label={c.title[locale]}>
                {examples
                  .filter((e) => e.category === c.id)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title[locale]}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>

        {emptyDb && (
          <div className="flex flex-wrap items-center gap-3 rounded-shape-large bg-tertiary-container px-4 py-3 text-on-tertiary-container">
            <p className="text-body-medium">{d.emptyDb}</p>
            <a href="#example=all-users" className="focus-ring rounded-shape-extra-small text-label-large underline underline-offset-4">
              {d.loadSample}
            </a>
          </div>
        )}

        {example && (
          <div className="rounded-shape-large bg-surface-container-low px-4 py-3">
            <p className="text-title-small text-on-surface">{example.title[locale]}</p>
            <p className="text-body-medium text-on-surface-variant">{example.description[locale]}</p>
          </div>
        )}

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={execute} disabled={!ready || running} icon={<PlayIcon weight="fill" />} aria-keyshortcuts="Control+Enter Meta+Enter">
            {running ? d.running : d.run}
          </Button>
          <Button variant="text" onClick={reset} disabled={db.status === "loading"} icon={<ArrowCounterClockwiseIcon />}>
            {d.reset}
          </Button>
          <Button variant="text" onClick={share} icon={<LinkSimpleIcon />}>
            {d.share}
          </Button>
          <span className="ms-auto hidden text-label-medium text-on-surface-variant sm:inline">
            {isMacLike ? d.runHint.replace("Ctrl", "⌘") : d.runHint}
          </span>
        </div>

        <p role="status" aria-live="polite" className="sr-only">
          {notice}
        </p>
        {notice && <p className="break-all text-body-small text-on-surface-variant">{notice}</p>}

        {/* Editor / SeaORM */}
        <Tabs value={tab} onValueChange={(v) => setTab(v as "sql" | "seaorm")} className="flex flex-col">
          <TabsList aria-label={d.title} variant="secondary">
            <Tab value="sql">{d.sql}</Tab>
            <Tab value="seaorm">{d.seaorm}</Tab>
          </TabsList>
          <TabsPanel value="sql" keepMounted className="mt-3 h-64 overflow-hidden rounded-shape-large ring-1 ring-outline-variant lg:h-[30vh] lg:min-h-56">
            <SqlEditor
              ref={editor}
              value={sql}
              onChange={(v) => setSql(v)}
              onRun={execute}
              schema={completion}
              label={d.editorLabel}
              placeholder="SELECT * FROM posts;"
            />
          </TabsPanel>
          <TabsPanel value="seaorm" className="mt-3 flex flex-col gap-2 lg:h-[30vh] lg:min-h-56 lg:overflow-y-auto">
            {example ? (
              <>
                <p className="text-body-small text-on-surface-variant">{d.seaormNote}</p>
                <CodeBlock
                  className="bg-surface-container-lowest ring-1 ring-outline-variant"
                  code={example.seaorm}
                  html={example.seaormHtml}
                  language="rust"
                  labels={{ copy: dict.copy, copied: dict.copied }}
                />
              </>
            ) : (
              <p className="text-body-medium text-on-surface-variant">{d.pickExample}</p>
            )}
          </TabsPanel>
        </Tabs>

        {/* Results */}
        <section aria-labelledby="results-title" className="flex min-h-48 flex-col gap-3 lg:min-h-80 lg:flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="results-title" className="flex items-center gap-2 text-title-medium text-on-surface">
              <TableIcon aria-hidden="true" className="size-5" />
              {d.results}
            </h2>
            <DbStatus state={db} dict={dict} />
            {run.kind !== "idle" && (
              <span className="text-label-medium text-on-surface-variant tabular-nums">
                {run.ms.toFixed(1)} {d.ms}
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-shape-large bg-surface-container-low p-3" aria-live="polite">
            <Results run={run} dict={dict} db={db} />
          </div>
          <p className="text-body-small text-on-surface-variant">{emptyDb ? d.localNoteEmpty : d.localNote}</p>
        </section>
      </main>

      {/* ------------------------------------------------------------ schema */}
      <aside aria-labelledby="schema-title" className="border-t border-outline-variant/60 px-4 py-6 lg:col-span-2 xl:col-span-1 xl:overflow-y-auto xl:border-s xl:border-t-0">
        <h2 id="schema-title" className="mb-3 flex items-center gap-2 text-title-small text-on-surface">
          <DatabaseIcon aria-hidden="true" className="size-5" />
          {d.schema}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
          {Object.entries(schema).map(([table, cols]) => (
            <div key={table} className="rounded-shape-medium border border-outline-variant">
              <button
                type="button"
                onClick={() => editor.current?.insert(table)}
                title={d.insert}
                className="state-layer focus-ring w-full rounded-t-shape-medium border-b border-outline-variant px-3 py-2 text-start font-mono text-label-large text-on-surface"
              >
                {table}
              </button>
              <ul className="py-1">
                {cols.map((c) => (
                  <li key={c.name}>
                    <button
                      type="button"
                      onClick={() => editor.current?.insert(c.name)}
                      title={d.insert}
                      className="state-layer focus-ring flex w-full items-baseline justify-between gap-2 px-3 py-1 text-start"
                    >
                      <span className="font-mono text-body-small text-on-surface">{c.name}</span>
                      <span className="truncate text-label-small text-on-surface-variant">{c.type}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}

function noop() {
  return () => {};
}

/* ----------------------------------------------------------- sub-parts */

function ExampleList({
  locale,
  examples,
  categories,
  current,
  onChoose,
}: {
  locale: Locale;
  examples: ExampleView[];
  categories: { id: Category; title: Record<Locale, string> }[];
  current: string;
  onChoose: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      {categories.map((c) => (
        <div key={c.id} className="flex flex-col gap-1">
          <h2 className="px-3 pb-1 text-label-medium font-semibold text-on-surface-variant">{c.title[locale]}</h2>
          <ul className="flex flex-col gap-0.5">
            {examples
              .filter((e) => e.category === c.id)
              .map((e) => {
                const active = e.id === current;
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => onChoose(e.id)}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "state-layer focus-ring w-full rounded-pill px-3 py-1.5 text-start text-body-medium [--ex-control-height:2.25rem]",
                        active ? "bg-secondary-container font-medium text-on-secondary-container" : "text-on-surface-variant hover:text-on-surface",
                      )}
                    >
                      {e.title[locale]}
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function DbStatus({ state, dict }: { state: DbState; dict: Dict }) {
  const d = dict.pg;
  const base = "inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-label-medium [--ex-control-height:1.75rem]";
  if (state.status === "loading")
    return (
      <span className={cn(base, "bg-surface-container-high text-on-surface-variant")}>
        <span aria-hidden="true" className="size-2 animate-pulse rounded-shape-full bg-current" />
        {d.loading}
      </span>
    );
  if (state.status === "failed")
    return (
      <span className={cn(base, "bg-error-container text-on-error-container")}>
        <WarningCircleIcon aria-hidden="true" className="size-4" />
        {d.loadFailed}
      </span>
    );
  return (
    <span className={cn(base, "bg-tertiary-container text-on-tertiary-container")} title={d.engine}>
      <CheckIcon aria-hidden="true" className="size-4" />
      {d.ready} · PostgreSQL 19
    </span>
  );
}

function Results({ run, dict, db }: { run: RunState; dict: Dict; db: DbState }) {
  const d = dict.pg;
  if (db.status === "failed") {
    return <p className="p-2 text-body-medium text-on-error-container">{db.message}</p>;
  }
  if (run.kind === "idle") {
    return <p className="p-2 text-body-medium text-on-surface-variant">{d.runHint}</p>;
  }
  if (run.kind === "error") {
    return (
      <div role="alert" className="flex gap-3 rounded-shape-medium bg-error-container p-4 text-on-error-container">
        <WarningCircleIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-title-small">{d.error}</p>
          <p className="font-mono text-body-medium break-words">{run.message}</p>
          {run.detail && <p className="font-mono text-body-small break-words">{run.detail}</p>}
          {run.hint && <p className="text-body-small">{run.hint}</p>}
        </div>
      </div>
    );
  }

  const results = run.results;
  return (
    <div className="flex flex-col gap-4">
      {results.map((res, i) => (
        <ResultBlock key={i} index={i + 1} total={results.length} res={res} dict={dict} />
      ))}
    </div>
  );
}

function ResultBlock({ index, total, res, dict }: { index: number; total: number; res: PgResult; dict: Dict }) {
  const d = dict.pg;
  const label = total > 1 ? `${d.statement} ${index}` : (res.command ?? "");
  const count = res.rows.length;

  // Statements without a result set (CREATE, BEGIN, INSERT without RETURNING…)
  if (!res.fields.length) {
    return (
      <p className="flex flex-wrap items-center gap-2 font-mono text-body-small text-on-surface-variant">
        <span className="rounded-shape-extra-small bg-surface-container-high px-1.5 py-0.5 text-on-surface">{res.command ?? "OK"}</span>
        {total > 1 && <span>{label}</span>}
        {typeof res.affectedRows === "number" && res.affectedRows > 0 && (
          <span>
            · {res.affectedRows} {d.affected}
          </span>
        )}
      </p>
    );
  }

  // EXPLAIN output reads best as preformatted text.
  if (res.fields.length === 1 && res.fields[0]!.name === "QUERY PLAN") {
    return (
      <figure className="flex flex-col gap-1">
        <figcaption className="text-label-medium text-on-surface-variant">{total > 1 ? `${label} · EXPLAIN` : "EXPLAIN"}</figcaption>
        <pre className="overflow-x-auto rounded-shape-medium bg-surface-container-lowest p-3 font-mono text-body-small text-on-surface">
          {res.rows.map((r) => String(r[0])).join("\n")}
        </pre>
      </figure>
    );
  }

  const caption = `${label}${label ? " · " : ""}${count} ${count === 1 ? d.row : d.rows}`;
  return (
    <div className="flex flex-col gap-1">
      {count === 0 ? (
        <p className="text-body-medium text-on-surface-variant">
          {label && <span className="me-2 text-label-medium">{label}</span>}
          {d.noRows}
        </p>
      ) : (
        <div role="region" aria-label={caption} tabIndex={0} className="focus-ring max-h-[60vh] overflow-auto rounded-shape-medium border border-outline-variant bg-surface-container-lowest">
          <table className="w-full border-separate border-spacing-0 text-start text-body-small">
            <caption className="caption-top px-3 py-2 text-start text-label-medium text-on-surface-variant">{caption}</caption>
            <thead className="sticky top-0 z-1 bg-surface-container">
              <tr>
                {res.fields.map((f, i) => (
                  <th
                    key={i}
                    scope="col"
                    className={cn(
                      "border-b border-outline-variant px-3 py-2 font-mono text-label-medium whitespace-nowrap text-on-surface",
                      NUMERIC_TYPES.has(f.dataTypeID) ? "text-end" : "text-start",
                    )}
                  >
                    {f.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {res.rows.slice(0, MAX_ROWS).map((row, r) => (
                <tr key={r} className="odd:bg-surface-container-lowest even:bg-surface-container-low">
                  {row.map((cell, c) => {
                    const { text, muted } = formatCell(cell);
                    const numeric = typeof cell === "number" || typeof cell === "bigint";
                    return (
                      <td
                        key={c}
                        className={cn(
                          "max-w-[28rem] truncate px-3 py-1.5 font-mono whitespace-nowrap",
                          numeric && "text-end tabular-nums",
                          muted ? "text-on-surface-variant italic" : "text-on-surface",
                        )}
                        title={text.length > 40 ? text : undefined}
                      >
                        {text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {count > MAX_ROWS && (
            <p className="px-3 py-2 text-body-small text-on-surface-variant">
              {MAX_ROWS} / {count} {d.rows}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
