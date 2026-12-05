"use client";

import * as React from "react";
import Link from "next/link";
import dagre from "@dagrejs/dagre";
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type NodeChangeset,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  CheckIcon,
  CopyIcon,
  DownloadSimpleIcon,
  GraphIcon,
  PlayIcon,
  PlusIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import { IconButton } from "@/components/expressive/icon-button";
import { Tab, Tabs, TabsList } from "@/components/expressive/tabs";
import { Tooltip, TooltipProvider } from "@/components/expressive/tooltip";
import type { Dict } from "@/lib/i18n";
import {
  toEntities,
  toMigration,
  toSql,
  validate,
} from "@/lib/schema-designer/generate";
import {
  type Schema,
  columnById,
  isSchema,
  newTable,
  normalize,
  tableById,
  uid,
} from "@/lib/schema-designer/model";
import { templates } from "@/lib/schema-designer/templates";
import type { Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";
import { CodeView, type CodeLanguage } from "./code-view";
import { Inspector, type Selection } from "./inspector";
import { TableNode, type TableNodeType } from "./table-node";

const STORAGE_KEY = "rustack-schema-designer:v1";
const nodeTypes = { table: TableNode };

/* ------------------------------------------------------------ persistence */

function loadSaved(): Schema | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isSchema(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function save(schema: Schema) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(schema));
  } catch {
    /* storage full or blocked: the session still works */
  }
}

function downloadFile(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: name,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function base64url(text: string) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/* ---------------------------------------------------------------- history */

interface History {
  past: Schema[];
  present: Schema;
  future: Schema[];
}

function useSchemaHistory(initial: () => Schema) {
  const [state, setState] = React.useState<History>(() => ({
    past: [],
    present: initial(),
    future: [],
  }));
  const last = React.useRef<{ key?: string; at: number }>({ at: 0 });

  /** Apply an edit. Edits with the same key within a second merge into one undo step (typing). */
  const update = React.useCallback(
    (fn: (s: Schema) => Schema, key?: string) => {
      const now = Date.now();
      const merge =
        key !== undefined &&
        last.current.key === key &&
        now - last.current.at < 1000;
      last.current = { key, at: now };
      setState((h) => {
        const next = normalize(fn(h.present));
        if (next === h.present) return h;
        return {
          past: merge ? h.past : [...h.past.slice(-99), h.present],
          present: next,
          future: [],
        };
      });
    },
    [],
  );

  /** Change without an undo step (node dragging in progress). */
  const replace = React.useCallback(
    (fn: (s: Schema) => Schema) =>
      setState((h) => ({ ...h, present: fn(h.present) })),
    [],
  );
  const checkpoint = React.useCallback(
    (before: Schema) =>
      setState((h) => ({
        past: [...h.past.slice(-99), before],
        present: h.present,
        future: [],
      })),
    [],
  );
  const undo = React.useCallback(
    () =>
      setState((h) =>
        h.past.length
          ? {
              past: h.past.slice(0, -1),
              present: h.past.at(-1)!,
              future: [h.present, ...h.future],
            }
          : h,
      ),
    [],
  );
  const redo = React.useCallback(
    () =>
      setState((h) =>
        h.future.length
          ? {
              past: [...h.past, h.present],
              present: h.future[0]!,
              future: h.future.slice(1),
            }
          : h,
      ),
    [],
  );
  return {
    schema: state.present,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    update,
    replace,
    checkpoint,
    undo,
    redo,
  };
}

/* ----------------------------------------------------------------- layout */

function autoLayout(
  schema: Schema,
  sizes: Record<string, { width: number; height: number }>,
): Schema {
  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: "LR",
    nodesep: 50,
    ranksep: 110,
    marginx: 20,
    marginy: 20,
  });
  g.setDefaultEdgeLabel(() => ({}));
  for (const t of schema.tables) {
    const size = sizes[t.id] ?? {
      width: 260,
      height: 44 + t.columns.length * 33,
    };
    g.setNode(t.id, size);
  }
  // Parents to the left of the tables that reference them.
  for (const r of schema.relations)
    if (r.from.table !== r.to.table) g.setEdge(r.to.table, r.from.table);
  dagre.layout(g);
  return {
    ...schema,
    tables: schema.tables.map((t) => {
      const n = g.node(t.id);
      return n
        ? {
            ...t,
            x: Math.round(n.x - n.width / 2),
            y: Math.round(n.y - n.height / 2),
          }
        : t;
    }),
  };
}

/* -------------------------------------------------------------- component */

type OutputTab = "sql" | "migration" | "entities" | "json";

export function SchemaDesigner(props: { locale: Locale; dict: Dict }) {
  return (
    <ReactFlowProvider>
      <TooltipProvider>
        <Designer {...props} />
      </TooltipProvider>
    </ReactFlowProvider>
  );
}

function Designer({ locale, dict }: { locale: Locale; dict: Dict }) {
  const d = dict.sd;
  const history = useSchemaHistory(() => loadSaved() ?? templates[0]!.schema());
  const { schema, update, replace, checkpoint } = history;
  const [selection, setSelection] = React.useState<Selection>(null);
  const [tab, setTab] = React.useState<OutputTab>("sql");
  const [entityFile, setEntityFile] = React.useState(0);
  const [copied, setCopied] = React.useState(false);
  const [message, setMessage] = React.useState("");
  // Measured node sizes (React Flow reports them as "dimensions" changes); used for rendering and auto layout.
  const [sizes, setSizes] = React.useState<
    Record<string, { width: number; height: number }>
  >({});
  const dragStart = React.useRef<Schema | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const flow = useReactFlow();

  // Autosave (an effect that only writes to an external system).
  React.useEffect(() => save(schema), [schema]);

  const issues = React.useMemo(() => validate(schema), [schema]);
  const errorTables = React.useMemo(
    () =>
      new Set(issues.filter((i) => i.level === "error").map((i) => i.tableId)),
    [issues],
  );

  /* ------------------------------------------------- nodes and edges */

  const nodes = React.useMemo<TableNodeType[]>(() => {
    const fk = new Set(schema.relations.map((r) => r.from.column));
    return schema.tables.map((t) => ({
      id: t.id,
      type: "table",
      position: { x: t.x, y: t.y },
      data: { table: t, fkColumns: fk, hasError: errorTables.has(t.id) },
      selected: selection?.kind === "table" && selection.id === t.id,
      ariaLabel: `${t.name} (${t.columns.length})`,
      ...(sizes[t.id] ? { measured: sizes[t.id] } : {}),
    }));
  }, [schema, selection, errorTables, sizes]);

  const edges = React.useMemo<Edge[]>(
    () =>
      schema.relations.map((r) => {
        const selected =
          selection?.kind === "relation" && selection.id === r.id;
        const fc = columnById(tableById(schema, r.from.table), r.from.column);
        return {
          id: r.id,
          source: r.from.table,
          sourceHandle: `${r.from.column}:s`,
          target: r.to.table,
          targetHandle: `${r.to.column}:t`,
          type: "smoothstep",
          selected,
          label: fc?.unique ? "1 : 1" : "N : 1",
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
          style: { strokeWidth: selected ? 2.5 : 1.5 },
          ariaLabel: `${fc?.name ?? ""} references ${tableById(schema, r.to.table)?.name ?? ""}`,
        };
      }),
    [schema, selection],
  );

  const onNodesChange = React.useCallback(
    (changes: NodeChangeset<TableNodeType>) => {
      for (const ch of changes) {
        if (ch.type === "dimensions" && ch.dimensions) {
          const dim = ch.dimensions;
          setSizes((cur) =>
            cur[ch.id]?.width === dim.width && cur[ch.id]?.height === dim.height
              ? cur
              : { ...cur, [ch.id]: dim },
          );
        } else if (ch.type === "position" && ch.position) {
          const { x, y } = ch.position;
          if (ch.dragging && !dragStart.current) dragStart.current = schema;
          replace((s) => ({
            ...s,
            tables: s.tables.map((t) => (t.id === ch.id ? { ...t, x, y } : t)),
          }));
          if (ch.dragging === false && dragStart.current) {
            checkpoint(dragStart.current);
            dragStart.current = null;
          }
        } else if (
          ch.type === "position" &&
          ch.dragging === false &&
          dragStart.current
        ) {
          checkpoint(dragStart.current);
          dragStart.current = null;
        } else if (ch.type === "select") {
          if (ch.selected) setSelection({ kind: "table", id: ch.id });
          else
            setSelection((cur) =>
              cur?.kind === "table" && cur.id === ch.id ? null : cur,
            );
        } else if (ch.type === "remove") {
          update((s) => ({
            ...s,
            tables: s.tables.filter((t) => t.id !== ch.id),
          }));
          setSelection(null);
        }
      }
    },
    [schema, replace, checkpoint, update],
  );

  const onEdgesChange = React.useCallback(
    (changes: EdgeChangeset<Edge>) => {
      for (const ch of changes) {
        if (ch.type === "select") {
          if (ch.selected) setSelection({ kind: "relation", id: ch.id });
          else
            setSelection((cur) =>
              cur?.kind === "relation" && cur.id === ch.id ? null : cur,
            );
        } else if (ch.type === "remove") {
          update((s) => ({
            ...s,
            relations: s.relations.filter((r) => r.id !== ch.id),
          }));
          setSelection(null);
        }
      }
    },
    [update],
  );

  /** source handle = the foreign-key column, target handle = the referenced column. */
  const onConnect = React.useCallback(
    (c: Connection) => {
      const fromCol = c.sourceHandle?.replace(/:s$/, "");
      const toCol = c.targetHandle?.replace(/:t$/, "");
      if (!fromCol || !toCol || fromCol === toCol) return;
      update((s) => {
        const fc = columnById(tableById(s, c.source), fromCol);
        const tc = columnById(tableById(s, c.target), toCol);
        if (!fc || !tc) return s;
        const relations = s.relations.filter((r) => r.from.column !== fromCol); // one FK per column
        const tables = s.tables.map((t) =>
          t.id === c.source
            ? {
                ...t,
                columns: t.columns.map((col) =>
                  col.id === fromCol ? { ...col, type: tc.type } : col,
                ),
              }
            : t,
        );
        return {
          ...s,
          tables,
          relations: [
            ...relations,
            {
              id: uid("r"),
              from: { table: c.source, column: fromCol },
              to: { table: c.target, column: toCol },
              onDelete: fc.nullable ? "SET NULL" : "CASCADE",
            },
          ],
        };
      });
    },
    [update],
  );

  /* ---------------------------------------------------------- toolbar */

  const addTable = () => {
    const rect = document.getElementById("sd-canvas")?.getBoundingClientRect();
    const center = rect
      ? flow.screenToFlowPosition({
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        })
      : { x: 0, y: 0 };
    const names = new Set(schema.tables.map((t) => t.name));
    let n = schema.tables.length + 1;
    while (names.has(`table_${n}`)) n++;
    const t = newTable(
      `table_${n}`,
      Math.round(center.x - 130),
      Math.round(center.y - 60),
    );
    update((s) => ({ ...s, tables: [...s.tables, t] }));
    setSelection({ kind: "table", id: t.id });
  };

  const loadTemplate = (id: string) => {
    const tpl = templates.find((x) => x.id === id);
    if (!tpl) return;
    if (schema.tables.length && !window.confirm(d.clearConfirm)) return;
    update(() => tpl.schema());
    setSelection(null);
    requestAnimationFrame(() => flow.fitView({ padding: 0.15, duration: 300 }));
  };

  const layout = () => {
    update((s) => autoLayout(s, sizes));
    requestAnimationFrame(() => flow.fitView({ padding: 0.15, duration: 300 }));
  };

  const importJson = async (file: File) => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isSchema(parsed)) throw new Error("invalid");
      update(() => parsed);
      setSelection(null);
      requestAnimationFrame(() => flow.fitView({ padding: 0.15 }));
    } catch {
      setMessage(d.importFailed);
    }
  };

  // Undo / redo shortcuts (ignored while typing in a field).
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input, textarea, select, [contenteditable]")
      )
        return;
      e.preventDefault();
      if (e.shiftKey) history.redo();
      else history.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [history]);

  /* ----------------------------------------------------------- output */

  const sql = React.useMemo(() => toSql(schema), [schema]);
  const migration = React.useMemo(() => toMigration(schema), [schema]);
  const entities = React.useMemo(() => toEntities(schema), [schema]);
  const exported = React.useMemo(
    () => JSON.stringify(schema, null, 2),
    [schema],
  );
  const file = entities[Math.min(entityFile, entities.length - 1)];

  const output: { code: string; language: CodeLanguage; filename: string } =
    tab === "sql"
      ? { code: sql, language: "sql", filename: "schema.sql" }
      : tab === "migration"
        ? {
            code: migration,
            language: "rust",
            filename: "m20260101_000001_create_schema.rs",
          }
        : tab === "entities"
          ? {
              code: file?.content ?? "",
              language: "rust",
              filename: file?.path.split("/").pop() ?? "mod.rs",
            }
          : { code: exported, language: "json", filename: "schema.json" };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  const hasErrors = issues.some((i) => i.level === "error");
  const toolbarButton =
    "state-layer focus-ring inline-flex h-10 items-center gap-2 rounded-pill px-3 text-label-large text-on-surface [--ex-control-height:2.5rem] disabled:opacity-(--ex-disabled-content)";

  return (
    <div className="mx-auto grid max-w-[120rem] lg:h-[calc(100dvh-4rem)] lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="flex min-w-0 flex-col lg:min-h-0">
        {/* Header + toolbar */}
        <div className="flex flex-col gap-3 border-b border-outline-variant/60 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="text-headline-small font-semibold text-on-surface">
              {d.title}
            </h1>
            <p className="text-label-medium text-on-surface-variant">
              {d.saved}
            </p>
          </div>
          <p className="max-w-4xl text-body-medium text-on-surface-variant">
            {d.lead}
          </p>
          <div
            role="toolbar"
            aria-label={d.title}
            className="flex flex-wrap items-center gap-1"
          >
            <Button icon={<PlusIcon />} onClick={addTable}>
              {d.addTable}
            </Button>
            <label className="ms-2 flex items-center gap-2 text-label-large text-on-surface-variant">
              {d.template}
              <select
                className="focus-ring h-10 rounded-pill border border-outline-variant bg-surface-container-lowest px-3 text-body-medium text-on-surface"
                value=""
                onChange={(e) => loadTemplate(e.target.value)}
              >
                <option value="" disabled>
                  —
                </option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title[locale]}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={toolbarButton} onClick={layout}>
              <GraphIcon aria-hidden="true" className="size-5" />
              {d.autoLayout}
            </button>
            <Tooltip content={`${d.undo} (Ctrl+Z)`}>
              <IconButton
                aria-label={d.undo}
                disabled={!history.canUndo}
                onClick={history.undo}
              >
                <ArrowCounterClockwiseIcon />
              </IconButton>
            </Tooltip>
            <Tooltip content={`${d.redo} (Ctrl+Shift+Z)`}>
              <IconButton
                aria-label={d.redo}
                disabled={!history.canRedo}
                onClick={history.redo}
              >
                <ArrowClockwiseIcon />
              </IconButton>
            </Tooltip>
            <button
              type="button"
              className={toolbarButton}
              onClick={() => fileInput.current?.click()}
            >
              <UploadSimpleIcon aria-hidden="true" className="size-5" />
              {d.importJson}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importJson(f);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className={toolbarButton}
              onClick={() =>
                downloadFile("schema.json", exported, "application/json")
              }
            >
              <DownloadSimpleIcon aria-hidden="true" className="size-5" />
              {d.exportJson}
            </button>
          </div>
          <p
            role="status"
            aria-live="polite"
            className={cn("text-body-small text-error", !message && "sr-only")}
          >
            {message}
          </p>
        </div>

        {/* Canvas */}
        <div
          id="sd-canvas"
          className="relative h-[60vh] min-h-96 lg:h-auto lg:min-h-0 lg:flex-1"
          aria-label={d.canvas}
          role="region"
        >
          <ReactFlow<TableNodeType, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onPaneClick={() => setSelection(null)}
            connectionMode={ConnectionMode.Strict}
            connectionLineType={ConnectionLineType.SmoothStep}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView
            fitViewOptions={{ padding: 0.15 }}
            minZoom={0.2}
            proOptions={{ hideAttribution: false }}
            className="sd-flow"
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable style={{ width: 160, height: 100 }} className="!hidden sm:!block" />
            {schema.tables.length === 0 && (
              <Panel
                position="top-center"
                className="max-w-sm rounded-shape-large bg-surface-container p-4 text-center text-body-medium text-on-surface-variant"
              >
                {d.noTables}
              </Panel>
            )}
          </ReactFlow>
        </div>

        {/* Generated code */}
        <section
          aria-labelledby="sd-output"
          className="flex h-[26rem] flex-col border-t border-outline-variant/60 lg:h-[38vh]"
        >
          <div className="flex flex-wrap items-center gap-2 px-4 pt-2 sm:px-6">
            <h2 id="sd-output" className="sr-only">
              {d.output}
            </h2>
            <div className="min-w-0 max-w-full">
              <Tabs value={tab} onValueChange={(v) => setTab(v as OutputTab)}>
                <TabsList aria-label={d.output} variant="secondary" scrollable>
                  <Tab value="sql">{d.sql}</Tab>
                  <Tab value="migration">{d.migration}</Tab>
                  <Tab value="entities">{d.entities}</Tab>
                  <Tab value="json">{d.json}</Tab>
                </TabsList>
              </Tabs>
            </div>
            <div className="ms-auto flex flex-wrap items-center gap-1">
              {tab === "entities" && entities.length > 0 && (
                <label className="flex items-center gap-2 text-label-medium text-on-surface-variant">
                  {d.file}
                  <select
                    className="focus-ring h-9 rounded-shape-small border border-outline-variant bg-surface-container-lowest px-2 font-mono text-body-small text-on-surface"
                    value={Math.min(entityFile, entities.length - 1)}
                    onChange={(e) => setEntityFile(Number(e.target.value))}
                  >
                    {entities.map((f, i) => (
                      <option key={f.path} value={i}>
                        {f.path}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button type="button" className={toolbarButton} onClick={copy}>
                {copied ? (
                  <CheckIcon aria-hidden="true" className="size-5" />
                ) : (
                  <CopyIcon aria-hidden="true" className="size-5" />
                )}
                {copied ? d.copied : d.copy}
              </button>
              <button
                type="button"
                className={toolbarButton}
                onClick={() => downloadFile(output.filename, output.code)}
              >
                <DownloadSimpleIcon aria-hidden="true" className="size-5" />
                {d.download}
              </button>
              {tab === "sql" && (
                <Link
                  href={`/${locale}/playground/#empty=1&sql=${base64url(sql)}`}
                  aria-disabled={hasErrors}
                  className={cn(
                    "state-layer focus-ring inline-flex h-10 items-center gap-2 rounded-pill bg-secondary-container px-4 text-label-large text-on-secondary-container [--ex-control-height:2.5rem]",
                    hasErrors &&
                      "pointer-events-none opacity-(--ex-disabled-content)",
                  )}
                >
                  <PlayIcon
                    aria-hidden="true"
                    weight="fill"
                    className="size-4"
                  />
                  {d.openInPlayground}
                </Link>
              )}
            </div>
          </div>
          <div className="min-h-0 flex-1 p-3 sm:px-6">
            <div className="h-full overflow-hidden rounded-shape-large ring-1 ring-outline-variant">
              <CodeView
                code={output.code}
                language={output.language}
                label={`${d.output}: ${output.filename}`}
              />
            </div>
          </div>
        </section>
      </div>

      {/* Inspector */}
      <aside
        aria-labelledby="sd-inspector"
        className="border-t border-outline-variant/60 px-4 py-5 lg:overflow-y-auto lg:border-s lg:border-t-0"
      >
        <h2
          id="sd-inspector"
          className="mb-4 text-title-medium text-on-surface"
        >
          {d.inspector}
        </h2>
        <Inspector
          schema={schema}
          selection={selection}
          issues={issues}
          locale={locale}
          dict={dict}
          update={update}
          select={setSelection}
        />
      </aside>
    </div>
  );
}
