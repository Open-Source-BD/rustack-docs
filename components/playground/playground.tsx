"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import type { SQLNamespace } from "@codemirror/lang-sql";
import { InfoIcon, ListIcon } from "@phosphor-icons/react";

import { lazyLoader, useLazyDialog } from "@/components/docs/use-lazy-dialog";
import { IconButton } from "@/components/expressive/icon-button";
import { Tab, Tabs, TabsList, TabsPanel } from "@/components/expressive/tabs";
import { cn } from "@/lib/expressive/utils";
import type { Dict } from "@/lib/i18n";
import type { Category, Example } from "@/lib/playground/examples";
import { outcomes, pillCount, splitStatements, toCsv } from "@/lib/playground/output";
import { errorLocation, neighbors, shouldAutoRun, sqlMutates, type PanelState } from "@/lib/playground/workbench";
import type { Locale } from "@/lib/site";
import { CodeCard, CopyButton } from "./code-card";
import { createDatabase, readSchema, type DbState, type PgDb, type RunState } from "./db";
import { ExampleList } from "./example-list";
import { LessonBar } from "./lesson-bar";
import { Messages, ResultView, Results, rowCount, StatusPill } from "./results";
import { SchemaPanel } from "./schema-panel";
import { SqlEditor, type SqlEditorHandle } from "./sql-editor";
import { Toolbar } from "./toolbar";
import { useNarrowScreen, usePanels, useWideScreen } from "./use-panels";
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

// The small-screen example sheet (Base UI Dialog) is fetched on first hover/focus of its ☰ button, or on open.
const loadSheet = lazyLoader(() => import("./example-sheet").then((m) => m.ExampleSheet));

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
  /** "results" (nothing to show yet), "r1", "r2", … (one per result set), or "messages". */
  const [outputTab, setOutputTab] = React.useState("results");
  // Below `lg` one panel shows at a time.
  const outputRef = React.useRef<HTMLElement>(null);
  const [mobileTab, setMobileTab] = React.useState<"code" | "results" | "schema">("code");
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
      result = { kind: "ok", token, results, ms: performance.now() - started, sql: text };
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

  /** Run pressed (button or shortcut): below `lg` show where the result lands. */
  const runNow = () => {
    // Switching tabs hides the focused editor; hand focus to the output so it does not fall to <body>.
    flushSync(() => setMobileTab("results"));
    const active = document.activeElement;
    if (!active || active === document.body || !active.checkVisibility()) outputRef.current?.focus({ preventScroll: true });
    void execute();
  };

  // The pending auto-run fires once the database is ready and nothing else is running.
  const runPending = React.useEffectEvent(() => {
    setPendingRun(false);
    void execute();
  });
  React.useEffect(() => {
    if (pendingRun && db.status === "ready" && db.db === dbRef.current && !running) runPending();
  }, [pendingRun, db, running]);

  // The run's results: one tab per result set; the query line only when statements and results line up.
  const runOutcomes = run.kind === "ok" ? outcomes(run.results) : [];
  const shown = runOutcomes.filter((o) => o.kind !== "none");
  const statements = run.kind === "ok" ? splitStatements(run.sql) : [];
  const queryOf = (index: number) => (statements.length === runOutcomes.length ? `${statements[index - 1]};` : undefined);
  // The selected tab, if it still exists (Reset database or a new #sql link clears the run but not the choice);
  // otherwise the first one, so a panel always shows.
  const tabValues = [...(shown.length ? shown.map((_, i) => `r${i + 1}`) : ["results"]), "messages"];
  const activeTab = tabValues.includes(outputTab) ? outputTab : tabValues[0]!;
  const selected = /^r\d+$/.test(activeTab) ? shown[Number(activeTab.slice(1)) - 1] : undefined;

  // Each new result picks its tab: Messages for an error (its role="alert" announces it once) or a run with no
  // result sets, else the first result.
  const [seenRun, setSeenRun] = React.useState(0);
  if (run.kind !== "idle" && run.token !== seenRun) {
    setSeenRun(run.token);
    setOutputTab(run.kind === "ok" && shown.length ? "r1" : "messages");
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
    editor.current?.markError(null);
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

  const sheetButton = React.useRef<HTMLButtonElement>(null);
  const sheet = useLazyDialog(loadSheet, sheetButton);
  const chooseFromSheet = (id: string) => {
    choose(id);
    setMobileTab("code");
    sheet.setOpen(false);
  };

  /** A schema name goes into the SQL editor: show it first (it may be behind the SeaORM or a mobile tab), so it can take focus. */
  const insertFromSchema = (text: string) => {
    flushSync(() => {
      setCodeTab("sql");
      setMobileTab("code");
    });
    editor.current?.insert(text);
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
  const narrow = useNarrowScreen();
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

  // Status pill (and the small-screen Results tab): database stage, then the run's results or rows, and time.
  let runStatus: { kind: "ok" | "error"; text: string } | undefined;
  let runCount: ReturnType<typeof pillCount> | undefined;
  if (run.kind === "error") runStatus = { kind: "error", text: d.failed };
  else if (run.kind === "ok") {
    const count = (runCount = pillCount(runOutcomes));
    const ms = run.ms.toFixed(1);
    runStatus = {
      kind: "ok",
      text:
        count.kind === "results"
          ? d.resultsTime.replace("{n}", String(count.n)).replace("{ms}", ms)
          : (count.n === 1 ? d.rowsTimeOne : d.rowsTime).replace("{rows}", String(count.n)).replace("{ms}", ms),
    };
  }
  const status = (
    <>
      <StatusPill state={db} run={runStatus} compact={dbChanged} dict={dict} />
      {dbChanged && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-secondary-container py-0.5 ps-2.5 pe-1 text-label-medium text-on-secondary-container">
          {d.dbChanged}
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={reset}
            disabled={!canReset}
            aria-label={d.reset}
            title={d.reset}
            className="state-layer focus-ring rounded-pill px-1.5 py-0.5 text-label-medium underline underline-offset-4 disabled:opacity-60 [--ex-control-height:1.5rem]"
          >
            {d.resetShort}
          </button>
        </span>
      )}
      {notice && (
        <span className="truncate" title={notice}>
          {notice}
        </span>
      )}
    </>
  );

  // Below lg it is the Schema tab's panel, inside <main> so the sticky toolbar stays under it; the server
  // (and hydration) renders the desktop place.
  const schemaPanel = (
    <SchemaPanel
      id="pg-schema"
      schema={schema}
      onInsert={insertFromSchema}
      // Below lg it is a tab, always open (its rail state would make the list inert).
      state={narrow ? undefined : schemaState}
      onToggle={() => panels.toggle("schema")}
      dict={dict}
      className={cn(mobileTab !== "schema" && "max-lg:hidden")}
    />
  );

  return (
    <div
      className={cn(
        // Fills the viewport under the 64px header and its 1px bottom border.
        "mx-auto max-w-[110rem] lg:grid lg:h-[calc(100dvh-4rem-1px)] lg:overflow-hidden",
        "lg:grid-cols-[var(--pg-examples)_minmax(0,1fr)_var(--pg-schema)]",
        // Panel widths: CSS defaults, overridden by <html data-pg-*> (set before first paint).
        "lg:[--pg-examples:17rem] lg:[[data-pg-examples=closed]_&]:[--pg-examples:3.5rem]",
        "lg:[--pg-schema:3.5rem] lg:[[data-pg-schema=open]_&]:[--pg-schema:16.5rem] xl:[--pg-schema:16.5rem] xl:[[data-pg-schema=closed]_&]:[--pg-schema:3.5rem]",
        // The rails slide only after a toggle (<html data-pg-animate>), never on load.
        "motion-safe:lg:[[data-pg-animate]_&]:[transition:grid-template-columns_260ms_cubic-bezier(.2,0,0,1)]",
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
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-col gap-3.5 px-4 pt-4 outline-none max-lg:min-h-[calc(100dvh-4rem-1px)] sm:px-6 lg:min-h-0 lg:overflow-hidden lg:pt-4.5 lg:pb-5 [&>*]:shrink-0">
        <h1 className="sr-only">{d.title}</h1>

        <LessonBar
          index={index}
          total={examples.length}
          progress={index >= 0 ? (index + 1) / examples.length : 0}
          title={example ? example.title[locale] : d.title}
          description={example ? example.description[locale] : d.lead}
          prev={prev}
          next={nextId}
          onNavigate={choose}
          menu={
            <IconButton
              ref={sheetButton}
              size="sm"
              aria-label={d.openExamples}
              title={d.openExamples}
              aria-haspopup="dialog"
              aria-expanded={sheet.open}
              onClick={sheet.show}
              onPointerEnter={sheet.preload}
              onFocus={sheet.preload}
            >
              <ListIcon />
            </IconButton>
          }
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

        {/* Code | Results · N | Schema below lg, as a segmented control (still tabs): each panel is shown or
            hidden with CSS, so desktop keeps all of them. */}
        <Tabs value={mobileTab} onValueChange={(v) => setMobileTab(v as typeof mobileTab)} className="lg:hidden">
          <TabsList
            aria-label={d.title}
            // A pill track instead of the underline: the selected tab carries the colour, so no indicator
            // (the hidden span is the sliding indicator that TabsList in components/expressive/tabs.tsx renders).
            className="grid grid-cols-3 gap-1 rounded-pill border-0 bg-surface-container-low p-1 [&>span[aria-hidden=true]]:hidden"
          >
            <Tab value="code" aria-controls="pg-code" className={SEGMENT}>
              {d.code}
            </Tab>
            <Tab value="results" aria-controls="pg-output" className={SEGMENT}>
              {d.results}
              {runCount && (
                <>
                  <span aria-hidden="true" className="tabular-nums">{` · ${runCount.n}`}</span>
                  <span className="sr-only">
                    {` ${runCount.kind === "results" ? d.resultsCount.replace("{n}", String(runCount.n)) : rowCount(runCount.n, dict)}`}
                  </span>
                </>
              )}
            </Tab>
            <Tab value="schema" aria-controls="pg-schema" className={SEGMENT}>
              {d.schema}
            </Tab>
          </TabsList>
        </Tabs>

        {/* SQL | SeaORM: tabs below xl (a small switch below lg), side by side from xl. */}
        <Tabs
          id="pg-code"
          value={codeTab}
          onValueChange={(v) => setCodeTab(v as "sql" | "seaorm")}
          className={cn("flex flex-col max-lg:grow lg:min-h-60 lg:shrink lg:grow-2 lg:basis-0 xl:min-h-44", mobileTab !== "code" && "max-lg:hidden")}
        >
          <TabsList aria-label={d.code} variant="secondary" className="max-lg:self-start max-lg:[&>[data-slot=tab]]:h-10 xl:hidden">
            <Tab value="sql" aria-controls="pg-sql-pane">
              {d.sql}
            </Tab>
            <Tab value="seaorm" aria-controls="pg-seaorm-pane">
              {d.seaorm}
            </Tab>
          </TabsList>
          {/* One grid row, so both cards share one height; each body scrolls on its own. */}
          <div className="mt-3.5 grid min-h-0 flex-1 gap-3.5 xl:mt-0 xl:grid-cols-2">
            <CodeCard
              id="pg-sql-pane"
              aria-label={d.sql}
              title={d.sql}
              label={d.editable}
              copyText={sql}
              copyLabel={`${dict.copy} ${d.sql}`}
              copiedLabel={dict.copied}
              className={cn(codeTab !== "sql" && "max-xl:hidden")}
            >
              <div className="min-h-64 flex-1 lg:min-h-0">
                <SqlEditor
                  ref={editor}
                  value={sql}
                  onChange={(v) => setSql(v)}
                  onRun={runNow}
                  schema={completion}
                  label={d.editorLabel}
                  placeholder="SELECT * FROM posts;"
                />
              </div>
            </CodeCard>
            <CodeCard
              id="pg-seaorm-pane"
              aria-label={d.seaorm}
              title={d.seaormName}
              label={d.rustReadOnly}
              actions={
                example && (
                  <IconButton size="xs" aria-label={d.seaormInfo} aria-description={d.seaormNote} title={d.seaormNote} className="[&_svg]:size-4.5">
                    <InfoIcon />
                  </IconButton>
                )
              }
              copyText={example?.seaorm}
              copyLabel={`${dict.copy} ${d.seaormName}`}
              copiedLabel={dict.copied}
              className={cn(codeTab !== "seaorm" && "max-xl:hidden")}
            >
              {example ? (
                // Scrolls inside the card from lg; below it the card grows with the code and only scrolls sideways.
                // Focusable so it can be scrolled from the keyboard, hence the region role and name.
                <div
                  data-pg-card-body
                  tabIndex={0}
                  role="region"
                  aria-label={d.seaormName}
                  className={cn(
                    "focus-ring min-h-0 flex-1 outline-none max-lg:overflow-x-auto lg:overflow-auto",
                    "[&_pre]:m-0 [&_pre]:w-max [&_pre]:min-w-full [&_pre]:bg-transparent! [&_pre]:px-4 [&_pre]:py-3 [&_pre]:font-mono [&_pre]:text-[14px] [&_pre]:leading-[1.6]",
                  )}
                  // Trusted: Shiki's HTML for our own SeaORM samples, generated at build time.
                  dangerouslySetInnerHTML={{ __html: example.seaormHtml }}
                />
              ) : (
                <p className="p-4 text-body-medium text-on-surface-variant">{d.pickExample}</p>
              )}
            </CodeCard>
          </div>
        </Tabs>

        {narrow && schemaPanel}

        <Toolbar
          onRun={runNow}
          onReset={reset}
          onShare={share}
          running={running}
          ready={ready}
          canReset={canReset}
          status={status}
          shortcut={shortcut}
          dict={dict}
          // Below lg: last, stuck to the bottom of the screen (it keeps its own space, so it covers nothing).
          className="max-lg:sticky max-lg:bottom-0 max-lg:mt-auto max-lg:z-10 max-lg:order-last max-lg:-mx-4 max-lg:border-t max-lg:border-outline-variant/60 max-lg:bg-surface max-lg:px-4 max-lg:pt-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:max-lg:-mx-6 sm:max-lg:px-6"
        />

        {/* Results | Messages: takes the rest of the height. */}
        <section
          id="pg-output"
          aria-label={d.results}
          data-pg-output
          ref={outputRef}
          tabIndex={-1}
          className={cn(
            "focus-ring flex min-h-64 flex-col overflow-hidden rounded-shape-large border border-outline-variant/60 outline-none max-lg:grow lg:min-h-0 lg:shrink lg:grow-3 lg:basis-0",
            mobileTab !== "results" && "max-lg:hidden",
          )}
        >
          <Tabs value={activeTab} onValueChange={(v) => setOutputTab(String(v))} className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center border-b border-outline-variant/60 pe-1.5">
              <TabsList aria-label={d.output} variant="secondary" scrollable className="min-w-0 flex-1 border-b-0 px-2.5 [&>[data-slot=tab]]:h-11">
                {shown.length ? (
                  shown.map((o, i) => (
                    <Tab key={o.index} value={`r${i + 1}`}>
                      {shown.length > 1 ? d.resultN.replace("{n}", String(i + 1)) : d.result}
                      {o.kind !== "plan" && (
                        <span className="ms-2 rounded-pill bg-surface-container-high px-2.5 py-0.5 text-label-small text-on-surface-variant tabular-nums">
                          {rowCount(o.rows, dict)}
                        </span>
                      )}
                    </Tab>
                  ))
                ) : (
                  <Tab value="results">{d.results}</Tab>
                )}
                <Tab value="messages">{d.messages}</Tab>
              </TabsList>
              {selected && selected.kind !== "plan" && (
                <CopyButton text={toCsv(selected.result.fields, selected.result.rows)} label={d.copyCsv} copiedLabel={dict.copied} />
              )}
            </div>
            {shown.length ? (
              shown.map((o, i) => (
                <TabsPanel key={o.index} value={`r${i + 1}`} className="min-h-0 flex-1 overflow-y-auto">
                  <ResultView outcome={o} query={queryOf(o.index)} dict={dict} />
                </TabsPanel>
              ))
            ) : (
              <TabsPanel value="results" className="min-h-0 flex-1 overflow-y-auto p-3">
                <Results
                  run={run}
                  dict={dict}
                  db={db}
                  idleHint={example?.mutates && !edited ? d.mutatesNote : runHint}
                  onShowMessages={() => setOutputTab("messages")}
                />
              </TabsPanel>
            )}
            <TabsPanel keepMounted value="messages" className="min-h-0 flex-1 overflow-y-auto p-3">
              <Messages run={run} dict={dict} runHint={runHint} note={emptyDb ? d.localNoteEmpty : d.localNote} />
            </TabsPanel>
          </Tabs>
        </section>
      </main>

      {!narrow && schemaPanel}

      {sheet.Dialog && (
        <sheet.Dialog
          open={sheet.open}
          onOpenChange={sheet.setOpen}
          finalFocus={sheetButton}
          locale={locale}
          examples={examples}
          categories={categories}
          current={exampleId}
          visited={visited}
          onChoose={chooseFromSheet}
          dict={dict}
        />
      )}
    </div>
  );
}

/** One segment of the small-screen Code | Results | Schema control: 36px, the selected one tonal. */
const SEGMENT = "h-9 rounded-pill px-2 data-active:bg-secondary-container data-active:text-on-secondary-container";

function noop() {
  return () => {};
}
