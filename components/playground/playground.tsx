"use client";

import * as React from "react";
import type { SQLNamespace } from "@codemirror/lang-sql";

import { CodeBlock } from "@/components/expressive/code-block";
import { Tab, Tabs, TabsList, TabsPanel } from "@/components/expressive/tabs";
import { cn } from "@/lib/expressive/utils";
import type { Dict } from "@/lib/i18n";
import type { Category, Example } from "@/lib/playground/examples";
import { errorLocation, neighbors, shouldAutoRun, sqlMutates, type PanelState } from "@/lib/playground/workbench";
import type { Locale } from "@/lib/site";
import { createDatabase, readSchema, type DbState, type PgDb, type RunState } from "./db";
import { ExampleList } from "./example-list";
import { LessonBar } from "./lesson-bar";
import { DbStatus, Messages, Results } from "./results";
import { SchemaPanel } from "./schema-panel";
import { SqlEditor, type SqlEditorHandle } from "./sql-editor";
import { Toolbar } from "./toolbar";
import { usePanels, useWideScreen } from "./use-panels";
import { useVisited } from "./use-visited";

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

const IDLE_OUTPUT: { wanted: number; run: RunState } = { wanted: 0, run: { kind: "idle" } };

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
  const [db, setDb] = React.useState<DbState>({ status: "loading", stage: "engine" });
  const [schema, setSchema] = React.useState<Record<string, { name: string; type: string }[]>>({});
  const [exampleId, setExampleId] = React.useState(examples[0]!.id);
  const [sql, setSql] = React.useState(examples[0]!.sql);
  // `wanted` is the token of the run whose result should be shown (0: none). Selecting another example
  // clears it, so a query still running for the previous one finishes but its result is dropped.
  const [output, setOutput] = React.useState<{ wanted: number; run: RunState }>(IDLE_OUTPUT);
  const run = output.run;
  const [running, setRunning] = React.useState(false);
  // Run the current example as soon as the database is ready (see the effect below).
  const [pendingRun, setPendingRun] = React.useState(() =>
    shouldAutoRun({ mutates: examples[0]!.mutates, fromSqlLink: false, emptyDb: false }),
  );
  const [dbChanged, setDbChanged] = React.useState(false);
  const [codeTab, setCodeTab] = React.useState<"sql" | "seaorm">("sql");
  const [outputTab, setOutputTab] = React.useState<"results" | "messages">("results");
  const [notice, setNotice] = React.useState("");
  const editor = React.useRef<SqlEditorHandle>(null);
  const dbRef = React.useRef<PgDb | null>(null);
  const runCounter = React.useRef(0);
  const latestSql = React.useRef(sql);
  React.useEffect(() => {
    latestSql.current = sql;
  });
  const { visited, markVisited } = useVisited();

  const example = examples.find((e) => e.id === exampleId);
  const edited = !example || example.sql !== sql;

  /** Loads an example's SQL; it runs once the database is ready unless it changes data (or the database is empty). */
  const select = (next: Example, empty: boolean) => {
    setExampleId(next.id);
    setSql(next.sql);
    setOutput(IDLE_OUTPUT);
    setOutputTab("results");
    setPendingRun(shouldAutoRun({ mutates: next.mutates, fromSqlLink: false, emptyDb: empty }));
  };

  // Shared links: #example=<id> or #sql=<base64url>. Applied while rendering
  // ("adjusting state when an input changes"), so there's no effect-driven re-render.
  const hash = React.useSyncExternalStore(subscribeHash, () => location.hash, () => "");
  const [appliedHash, setAppliedHash] = React.useState("");
  const [emptyDb, setEmptyDb] = React.useState(false);
  if (hash !== appliedHash) {
    setAppliedHash(hash);
    const fromHash = parseHash(hash);
    if (fromHash.empty !== emptyDb) {
      setEmptyDb(fromHash.empty);
      setDbChanged(false);
    }
    const target = examples.find((e) => e.id === fromHash.exampleId);
    if (fromHash.sql !== undefined) {
      // Code from a link is never run without the learner pressing Run.
      setPendingRun(false);
      if (fromHash.sql !== sql) {
        setExampleId("");
        setSql(fromHash.sql);
        setOutput(IDLE_OUTPUT);
      }
    } else if (target && (target.id !== exampleId || fromHash.empty !== emptyDb)) {
      // Also when only the database changes (e.g. "Use the sample data" from #empty=1): run it on the new one.
      select(target, fromHash.empty);
    } else if (fromHash.empty) {
      setPendingRun(false);
    }
  }

  // Boot the database once (again when #empty=1 is added or removed).
  React.useEffect(() => {
    let cancelled = false;
    createDatabase(emptyDb ? "" : seed, (stage) => !cancelled && setDb({ status: "loading", stage }))
      .then(async (instance) => {
        if (cancelled) return void instance.close();
        dbRef.current = instance;
        setSchema(await readSchema(instance));
        setDb({ status: "ready", db: instance });
      })
      .catch((e: unknown) => !cancelled && setDb({ status: "failed", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancelled = true;
      void dbRef.current?.close();
      dbRef.current = null;
    };
  }, [seed, emptyDb]);

  const execute = React.useCallback(async () => {
    const instance = dbRef.current;
    if (!instance || running || !sql.trim()) return;
    const token = ++runCounter.current;
    const text = sql;
    setOutput((o) => ({ ...o, wanted: token }));
    editor.current?.markError(null);
    setRunning(true);
    const started = performance.now();
    let result: RunState;
    try {
      const results = await instance.exec(text, { rowMode: "array" });
      result = { kind: "ok", token, results, ms: performance.now() - started };
      // The data may now differ from the sample, whichever example is showing.
      if (sqlMutates(text)) setDbChanged(true);
    } catch (e) {
      const err = e as { message?: string; detail?: string; hint?: string; position?: string };
      // `position` is relative to the whole submitted script. Underline it only while the editor still holds that script.
      const where = errorLocation(text, err.position);
      if (where && runCounter.current === token && latestSql.current === text) editor.current?.markError(where);
      result = {
        kind: "error",
        token,
        message: err.message ?? String(e),
        detail: err.detail,
        hint: err.hint,
        position: err.position,
        location: where ? { line: where.line, column: where.column } : undefined,
        ms: performance.now() - started,
      };
      // A failed statement inside BEGIN leaves the session aborted; start clean next time.
      await instance.exec("ROLLBACK").catch(() => {});
    }
    // Only the latest run's result is shown.
    setOutput((o) => (o.wanted === token ? { wanted: token, run: result } : o));
    setSchema(await readSchema(instance).catch(() => schema));
    setRunning(false);
  }, [running, sql, schema]);

  // The pending auto-run fires once the database is ready and nothing else is running.
  const runPending = React.useEffectEvent(() => {
    setPendingRun(false);
    void execute();
  });
  React.useEffect(() => {
    if (pendingRun && db.status === "ready" && db.db === dbRef.current && !running) runPending();
  }, [pendingRun, db, running]);

  // Each new result picks its tab: Messages for an error (its role="alert" announces it once), else Results.
  const [seenRun, setSeenRun] = React.useState(0);
  if (run.kind !== "idle" && run.token !== seenRun) {
    setSeenRun(run.token);
    setOutputTab(run.kind === "error" ? "messages" : "results");
  }

  // Visited: marked when selected, after hydration so the hash has been applied.
  const isHydrated = React.useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  React.useEffect(() => {
    if (isHydrated && examples.some((e) => e.id === exampleId)) markVisited(exampleId);
  }, [isHydrated, exampleId, examples, markVisited]);

  const choose = (id: string) => {
    const next = examples.find((e) => e.id === id);
    if (!next) return;
    editor.current?.markError(null);
    // The new hash has no empty=1, so the sample data is (re)loaded.
    select(next, false);
    history.replaceState(null, "", `#example=${id}`);
  };

  const reset = async () => {
    setOutput(IDLE_OUTPUT);
    setDbChanged(false);
    // Re-run the current example once the fresh database is ready, as when it was selected.
    setPendingRun(!!example && !edited && shouldAutoRun({ mutates: example.mutates, fromSqlLink: false, emptyDb }));
    setDb({ status: "loading", stage: "engine" });
    await dbRef.current?.close().catch(() => {});
    dbRef.current = null;
    try {
      const instance = await createDatabase(emptyDb ? "" : seed, (stage) => setDb({ status: "loading", stage }));
      dbRef.current = instance;
      setSchema(await readSchema(instance));
      setDb({ status: "ready", db: instance });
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
  const canReset = db.status !== "loading" && !running;
  const isMacLike = React.useSyncExternalStore(
    noop,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
  // One platform-correct shortcut text for the Run button and the idle hints.
  const forPlatform = (text: string) => (isMacLike ? text.replace("Ctrl", "⌘") : text);
  const shortcut = forPlatform(d.runShortcut);
  const runHint = forPlatform(d.runHint);

  const ids = React.useMemo(() => examples.map((e) => e.id), [examples]);
  const { index, prev, next } = neighbors(ids, exampleId);
  const nextId = index === -1 ? ids[0] : next;
  const panels = usePanels();
  const wide = useWideScreen();
  const examplesState: PanelState | undefined = isHydrated ? (panels.examples ?? "open") : undefined;
  const schemaState: PanelState | undefined = isHydrated ? (panels.schema ?? (wide ? "open" : "closed")) : undefined;

  // `[` / `]`: previous / next example, unless typing somewhere or Ctrl/Meta/Shift is held.
  // Alt and AltGr are allowed: some keyboard layouts need them for brackets (AltGr can report Ctrl+Alt).
  const onLessonKey = React.useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== "[" && e.key !== "]") return;
    if (((e.ctrlKey || e.metaKey) && !e.getModifierState("AltGraph")) || e.shiftKey) return;
    if (e.target instanceof Element && e.target.closest('.cm-editor, input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const target = e.key === "[" ? prev : nextId;
    if (!target) return;
    e.preventDefault();
    choose(target);
  });
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => onLessonKey(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Status: database stage, then the last run's rows and time (the last statement that returned rows, else rows affected).
  let runStatus: string | undefined;
  if (run.kind === "error") runStatus = d.failed;
  else if (run.kind === "ok") {
    const last = [...run.results].reverse();
    const rows = last.find((r) => r.fields.length)?.rows.length ?? last.find((r) => typeof r.affectedRows === "number")?.affectedRows ?? 0;
    runStatus = (rows === 1 ? d.rowsTimeOne : d.rowsTime).replace("{rows}", String(rows)).replace("{ms}", run.ms.toFixed(1));
  }
  const status = (
    <>
      <DbStatus state={db} dict={dict} />
      {dbChanged && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-secondary-container py-0.5 ps-2.5 pe-1 text-label-medium text-on-secondary-container">
          {d.dbChanged}
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={reset}
            disabled={!canReset}
            className="state-layer focus-ring rounded-pill px-1.5 py-0.5 text-label-medium underline underline-offset-4 disabled:opacity-60 [--ex-control-height:1.5rem]"
          >
            {d.reset}
          </button>
        </span>
      )}
      {runStatus && <span className="shrink-0 tabular-nums">{runStatus}</span>}
      {notice && (
        <span className="truncate" title={notice}>
          {notice}
        </span>
      )}
    </>
  );

  return (
    <div
      className={cn(
        // Fills the viewport under the 64px header and its 1px bottom border.
        "mx-auto max-w-[110rem] lg:grid lg:h-[calc(100dvh-4rem-1px)] lg:overflow-hidden",
        "lg:grid-cols-[var(--pg-examples)_minmax(0,1fr)_var(--pg-schema)]",
        // Panel widths: CSS defaults, overridden by <html data-pg-*> (set before first paint).
        "lg:[--pg-examples:16rem] lg:[[data-pg-examples=closed]_&]:[--pg-examples:3rem]",
        "lg:[--pg-schema:3rem] lg:[[data-pg-schema=open]_&]:[--pg-schema:15rem] xl:[--pg-schema:15rem] xl:[[data-pg-schema=closed]_&]:[--pg-schema:3rem]",
      )}
    >
      <ExampleList
        locale={locale}
        examples={examples}
        categories={categories}
        current={exampleId}
        visited={visited}
        onChoose={choose}
        state={examplesState}
        onToggle={() => panels.toggle("examples")}
        dict={dict}
      />

      {/* ------------------------------------------------------------- main */}
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-col gap-3 px-4 py-4 outline-none sm:px-6 lg:min-h-0 lg:overflow-hidden lg:py-3 [&>*]:shrink-0">
        <h1 className="sr-only">{d.title}</h1>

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

        <LessonBar
          index={index}
          total={examples.length}
          title={example ? example.title[locale] : d.title}
          description={example ? example.description[locale] : d.lead}
          prev={prev}
          next={nextId}
          onNavigate={choose}
          dict={dict}
        />

        {emptyDb && (
          <div className="flex flex-wrap items-center gap-3 rounded-shape-large bg-tertiary-container px-4 py-2 text-on-tertiary-container">
            <p className="text-body-medium">{d.emptyDb}</p>
            <a href="#example=all-users" className="focus-ring rounded-shape-extra-small text-label-large underline underline-offset-4">
              {d.loadSample}
            </a>
          </div>
        )}

        {/* SQL | SeaORM: tabs below xl, side by side from xl. */}
        <Tabs value={codeTab} onValueChange={(v) => setCodeTab(v as "sql" | "seaorm")} className="flex flex-col lg:min-h-0 lg:basis-[40%]">
          <TabsList aria-label={d.title} variant="secondary" className="xl:hidden">
            <Tab value="sql" aria-controls="pg-sql-pane">
              {d.sql}
            </Tab>
            <Tab value="seaorm" aria-controls="pg-seaorm-pane">
              {d.seaorm}
            </Tab>
          </TabsList>
          <div className="mt-3 grid min-h-0 flex-1 gap-3 xl:mt-0 xl:grid-cols-2">
            <section
              id="pg-sql-pane"
              aria-label={d.sql}
              className={cn("flex min-h-0 flex-col gap-1", codeTab !== "sql" && "max-xl:hidden")}
            >
              <h2 className="hidden text-label-large text-on-surface-variant xl:block">{d.sql}</h2>
              <div className="h-64 overflow-hidden rounded-shape-large ring-1 ring-outline-variant lg:h-auto lg:min-h-0 lg:flex-1">
                <SqlEditor
                  ref={editor}
                  value={sql}
                  onChange={(v) => setSql(v)}
                  onRun={execute}
                  schema={completion}
                  label={d.editorLabel}
                  placeholder="SELECT * FROM posts;"
                />
              </div>
            </section>
            <section
              id="pg-seaorm-pane"
              aria-label={d.seaorm}
              className={cn("flex min-h-0 flex-col gap-1", codeTab !== "seaorm" && "max-xl:hidden")}
            >
              <h2 className="hidden text-label-large text-on-surface-variant xl:block">{d.seaorm}</h2>
              <div className="flex min-h-0 flex-1 flex-col gap-2 lg:overflow-y-auto">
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
              </div>
            </section>
          </div>
        </Tabs>

        <Toolbar
          onRun={execute}
          onReset={reset}
          onShare={share}
          running={running}
          ready={ready}
          canReset={canReset}
          status={status}
          shortcut={shortcut}
          dict={dict}
        />

        {/* Results | Messages: takes the rest of the height. */}
        <section aria-label={d.results} data-pg-output className="flex min-h-64 flex-col lg:min-h-0 lg:flex-1">
          <Tabs value={outputTab} onValueChange={(v) => setOutputTab(v as "results" | "messages")} className="flex min-h-0 flex-1 flex-col">
            <TabsList aria-label={d.results} variant="secondary" scrollable>
              <Tab value="results">{d.results}</Tab>
              <Tab value="messages">{d.messages}</Tab>
            </TabsList>
            <TabsPanel value="results" className="mt-2 min-h-0 flex-1 overflow-y-auto rounded-shape-large bg-surface-container-low p-3">
              <Results
                run={run}
                dict={dict}
                db={db}
                idleHint={example?.mutates && !edited ? d.mutatesNote : runHint}
                onShowMessages={() => setOutputTab("messages")}
              />
            </TabsPanel>
            <TabsPanel keepMounted value="messages" className="mt-2 min-h-0 flex-1 overflow-y-auto rounded-shape-large bg-surface-container-low p-3">
              <Messages run={run} dict={dict} runHint={runHint} note={emptyDb ? d.localNoteEmpty : d.localNote} />
            </TabsPanel>
          </Tabs>
        </section>
      </main>

      <SchemaPanel schema={schema} onInsert={(text) => {
          setCodeTab("sql");
          editor.current?.insert(text);
        }} state={schemaState} onToggle={() => panels.toggle("schema")} dict={dict} />
    </div>
  );
}

function noop() {
  return () => {};
}
