"use client";

import * as React from "react";
import type { SQLNamespace } from "@codemirror/lang-sql";
import { ArrowCounterClockwiseIcon, LinkSimpleIcon, PlayIcon, TableIcon } from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import { CodeBlock } from "@/components/expressive/code-block";
import { Tab, Tabs, TabsList, TabsPanel } from "@/components/expressive/tabs";
import type { Dict } from "@/lib/i18n";
import type { Category, Example } from "@/lib/playground/examples";
import type { Locale } from "@/lib/site";
import { createDatabase, readSchema, type DbState, type PgDb, type RunState } from "./db";
import { ExampleList } from "./example-list";
import { DbStatus, Results } from "./results";
import { SchemaPanel } from "./schema-panel";
import { SqlEditor, type SqlEditorHandle } from "./sql-editor";

/* ------------------------------------------------------------------ types */

export type ExampleView = Example & { seaormHtml: string };

/* ---------------------------------------------------------------- helpers */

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

      <SchemaPanel schema={schema} onInsert={(text) => editor.current?.insert(text)} dict={dict} />
    </div>
  );
}

function noop() {
  return () => {};
}
