"use client";

import * as React from "react";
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
  type FitViewOptions,
  type NodeChangeset,
  useConnection,
  useNodesInitialized,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { Tab, Tabs, TabsList } from "@/components/expressive/tabs";
import { TooltipProvider } from "@/components/expressive/tooltip";
import { useNarrowScreen } from "@/components/playground/use-panels";
import type { Dict } from "@/lib/i18n";
import { toEntities, toMigration, toSql, validate } from "@/lib/schema-designer/generate";
import { type Schema, columnById, isSchema, newTable, normalize, tableById, uid } from "@/lib/schema-designer/model";
import { templates } from "@/lib/schema-designer/templates";
import { alignOverflowingFit } from "@/lib/schema-designer/workbench";
import type { Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";
import { CodeDrawer, downloadFile } from "./code-drawer";
import { Inspector, type Selection } from "./inspector";
import { InspectorRail } from "./inspector-rail";
import { TableNode, type TableNodeType } from "./table-node";
import { TablesList, TablesRail } from "./tables-rail";
import { scrollWithin } from "./scroll";
import { HeaderBar } from "./toolbar";
import { useSdPanels } from "./use-sd-panels";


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
      height: 42 + t.columns.length * 32,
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

/**
 * Room around the diagram when it is fitted: the spec's "0.2" in React Flow 11/12 terms (the diagram took 1/1.2 of
 * the canvas, ~8% a side). React Flow 13 reads a bare number as pixels, so it is given as a share of each side.
 */
const FIT_PADDING = "8%";
/** FIT_PADDING as a share of each side (for aligning a clamped phone fit). */
const FIT_PADDING_SHARE = 0.08;
/** The smallest zoom a phone fit may use: below it the tables are unreadable, so the diagram pans instead. */
const PHONE_MIN_ZOOM = 0.5;

/** An animation length, or 0 under prefers-reduced-motion. */
const motionMs = (ms: number) => (matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms);

/**
 * Runs `done` once `el`'s `property` transition has ended (a rail sliding, the drawer folding). Under reduced motion
 * the size is final at once, but React Flow learns the new canvas size from a ResizeObserver, so it waits a frame
 * (fitAll waits one more).
 */
function afterTransition(el: HTMLElement | null, property: string, done: () => void) {
  if (!el || motionMs(1) === 0) return void requestAnimationFrame(done);
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    el.removeEventListener("transitionend", onEnd);
    done();
  };
  const onEnd = (e: TransitionEvent) => {
    if (e.target === el && e.propertyName === property) finish();
  };
  el.addEventListener("transitionend", onEnd);
  setTimeout(finish, 400); // in case the transition never runs (or never ends)
}

type MobileTab = "diagram" | "tables" | "code";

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
  // The import error, shown until the schema next changes or for 6s (it is tied to the schema it was raised on).
  const [importError, setImportError] = React.useState<{ text: string; schema: Schema } | null>(null);
  // Measured node sizes (React Flow reports them as "dimensions" changes); used for rendering and auto layout.
  const [sizes, setSizes] = React.useState<Record<string, { width: number; height: number }>>({});
  const dragStart = React.useRef<Schema | null>(null);
  const flow = useReactFlow();
  const panels = useSdPanels();
  // Below lg: one panel at a time (Diagram | Tables | Code); the rails and the drawer exist only from lg.
  const narrow = useNarrowScreen();
  const [mobileTab, setMobileTab] = React.useState<MobileTab>("diagram");
  // On a phone, fit no smaller than 50% (the diagram then pans sideways) so the tables stay readable.
  const fitOptions: FitViewOptions = narrow ? { padding: FIT_PADDING, minZoom: PHONE_MIN_ZOOM } : { padding: FIT_PADDING };
  // While a connection is drawn every column handle shows (.sd-connecting), not just the hovered card's.
  const connecting = useConnection((c) => c.inProgress);
  const workbenchGrid = React.useRef<HTMLDivElement>(null);
  const message = importError && importError.schema === schema ? importError.text : "";

  React.useEffect(() => {
    if (!importError) return;
    const timer = setTimeout(() => setImportError(null), 6000);
    return () => clearTimeout(timer);
  }, [importError]);

  // Autosave (an effect that only writes to an external system).
  React.useEffect(() => save(schema), [schema]);

  const issues = React.useMemo(() => validate(schema), [schema]);
  const errorTables = React.useMemo(() => new Set(issues.filter((i) => i.level === "error").map((i) => i.tableId)), [issues]);

  /* ------------------------------------------------- nodes and edges */

  const nodes = React.useMemo<TableNodeType[]>(() => {
    const fk = new Set(schema.relations.map((r) => r.from.column));
    return schema.tables.map((t) => ({
      id: t.id,
      type: "table",
      position: { x: t.x, y: t.y },
      data: { table: t, fkColumns: fk, hasError: errorTables.has(t.id), labels: { pk: d.pk, fk: d.fk } },
      selected: selection?.kind === "table" && selection.id === t.id,
      ariaLabel: `${t.name} (${t.columns.length})`,
      ...(sizes[t.id] ? { measured: sizes[t.id] } : {}),
    }));
  }, [schema, selection, errorTables, sizes, d.pk, d.fk]);

  const edges = React.useMemo<Edge[]>(
    () =>
      schema.relations.map((r) => {
        const selected = selection?.kind === "relation" && selection.id === r.id;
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
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 10,
          style: { strokeWidth: selected ? 2.5 : 1.5 },
          ariaLabel: `${fc?.name ?? ""} references ${tableById(schema, r.to.table)?.name ?? ""}`,
        };
      }),
    [schema, selection],
  );

  // Plain functions (not memoised): selecting reveals the Inspector, which reads the current layout state.
  const onNodesChange = (changes: NodeChangeset<TableNodeType>) => {
    for (const ch of changes) {
      if (ch.type === "dimensions" && ch.dimensions) {
        const dim = ch.dimensions;
        setSizes((cur) => (cur[ch.id]?.width === dim.width && cur[ch.id]?.height === dim.height ? cur : { ...cur, [ch.id]: dim }));
      } else if (ch.type === "position" && ch.position) {
        const { x, y } = ch.position;
        if (ch.dragging && !dragStart.current) dragStart.current = schema;
        replace((s) => ({ ...s, tables: s.tables.map((t) => (t.id === ch.id ? { ...t, x, y } : t)) }));
        if (ch.dragging === false && dragStart.current) {
          checkpoint(dragStart.current);
          dragStart.current = null;
        }
      } else if (ch.type === "position" && ch.dragging === false && dragStart.current) {
        checkpoint(dragStart.current);
        dragStart.current = null;
      } else if (ch.type === "select") {
        if (ch.selected) {
          setSelection({ kind: "table", id: ch.id });
          revealInspector(() => keepInView(ch.id));
        } else setSelection((cur) => (cur?.kind === "table" && cur.id === ch.id ? null : cur));
      } else if (ch.type === "remove") {
        update((s) => ({ ...s, tables: s.tables.filter((t) => t.id !== ch.id) }));
        setSelection(null);
      }
    }
  };

  const onEdgesChange = (changes: EdgeChangeset<Edge>) => {
    for (const ch of changes) {
      if (ch.type === "select") {
        if (ch.selected) {
          setSelection({ kind: "relation", id: ch.id });
          revealInspector();
        } else setSelection((cur) => (cur?.kind === "relation" && cur.id === ch.id ? null : cur));
      } else if (ch.type === "remove") {
        update((s) => ({ ...s, relations: s.relations.filter((r) => r.id !== ch.id) }));
        setSelection(null);
      }
    }
  };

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
          t.id === c.source ? { ...t, columns: t.columns.map((col) => (col.id === fromCol ? { ...col, type: tc.type } : col)) } : t,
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

  /* ---------------------------------------------------------- actions */

  /**
   * Fits the diagram to the canvas. On a phone the fit is instant and, when clamped at the minimum zoom (the diagram
   * is wider or taller than the canvas), starts at the diagram's left/top edge instead of its middle, so the first
   * table is on screen.
   */
  const fitAll = (animated = true) =>
    requestAnimationFrame(() => {
      if (!narrow) return void flow.fitView({ ...fitOptions, duration: animated ? motionMs(300) : 0 });
      void flow.fitView({ ...fitOptions, duration: 0 }).then(() => {
        const canvas = document.getElementById("sd-canvas")?.getBoundingClientRect();
        const shown = flow.getNodes();
        if (!canvas?.width || !shown.length) return;
        const vp = flow.getViewport();
        const next = alignOverflowingFit(vp, flow.getNodesBounds(shown), canvas, FIT_PADDING_SHARE);
        if (next.x !== vp.x || next.y !== vp.y) void flow.setViewport(next);
      });
    });

  // On a phone, the first fit (React Flow's `fitView` prop, which centres) is redone once the cards are measured.
  const nodesReady = useNodesInitialized();
  const phoneFitted = React.useRef(false);
  React.useEffect(() => {
    if (!narrow || !nodesReady || phoneFitted.current) return;
    phoneFitted.current = true;
    requestAnimationFrame(() => fitAll(false));
  });

  const addTable = () => {
    const rect = document.getElementById("sd-canvas")?.getBoundingClientRect();
    const center =
      rect && rect.width > 0 ? flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }) : { x: 0, y: 0 };
    const names = new Set(schema.tables.map((t) => t.name));
    let n = schema.tables.length + 1;
    while (names.has(`table_${n}`)) n++;
    const t = newTable(`table_${n}`, Math.round(center.x - 130), Math.round(center.y - 60));
    update((s) => ({ ...s, tables: [...s.tables, t] }));
    setSelection({ kind: "table", id: t.id });
  };

  const loadTemplate = (id: string) => {
    const tpl = templates.find((x) => x.id === id);
    if (!tpl) return;
    if (schema.tables.length && !window.confirm(d.clearConfirm)) return;
    update(() => tpl.schema());
    setSelection(null);
    fitAll();
  };

  /**
   * Below `xl` the Inspector rail starts closed (a roomy canvas). Selecting a table or a relation opens it for this
   * visit (not stored), so the selection can be edited; a rail the user closed stays closed. `then` runs once the
   * rail has slid open, or at once when nothing changed.
   */
  const revealInspector = (then?: () => void) => {
    if (!narrow && panels.reveal("inspector")) afterTransition(workbenchGrid.current, "grid-template-columns", () => then?.());
    else then?.();
  };

  /** Pans (same zoom) so a table the narrowed canvas cut off is whole again; a table in view does not move. */
  const keepInView = (id: string) => {
    const node = flow.getInternalNode(id);
    const canvas = document.getElementById("sd-canvas")?.getBoundingClientRect();
    if (!node || !canvas?.width) return;
    const { x, y } = node.internals.positionAbsolute;
    const w = node.measured.width ?? 0;
    const h = node.measured.height ?? 0;
    const a = flow.flowToScreenPosition({ x, y });
    const b = flow.flowToScreenPosition({ x: x + w, y: y + h });
    if (a.x >= canvas.left && b.x <= canvas.right && a.y >= canvas.top && b.y <= canvas.bottom) return;
    void flow.setCenter(x + w / 2, y + h / 2, { zoom: flow.getZoom(), duration: motionMs(300) });
  };

  /**
   * Selects a table and brings it into view: on the desktop canvas it is centred (animated, after the Inspector has
   * opened); on a small screen the Tables panel scrolls to the Inspector below the list.
   */
  const focusTable = (id: string) => {
    setSelection({ kind: "table", id });
    if (narrow) {
      requestAnimationFrame(() => {
        const heading = document.getElementById("sd-inspector");
        if (heading) scrollWithin(heading, document.getElementById("sd-tables-panel"), "start");
      });
      return;
    }
    revealInspector(() => void flow.fitView({ nodes: [{ id }], duration: motionMs(300), maxZoom: 1 }));
  };

  const layout = () => {
    update((s) => autoLayout(s, sizes));
    fitAll();
  };

  const importJson = async (file: File) => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isSchema(parsed)) throw new Error("invalid");
      update(() => parsed);
      setSelection(null);
      setImportError(null);
      fitAll(false);
    } catch {
      setImportError({ text: d.importFailed, schema });
    }
  };

  /** Toggles a rail, then re-fits the diagram to the new canvas width once the rail has finished sliding. */
  const toggleRail = (rail: "tables" | "inspector") => {
    panels.toggle(rail);
    afterTransition(workbenchGrid.current, "grid-template-columns", () => fitAll());
  };

  /** Folds or unfolds the code drawer, then re-fits the diagram to the new canvas height once the drawer has moved. */
  const setDrawerCollapsed = (collapsed: boolean) => {
    if (narrow || (document.documentElement.dataset.sdDrawer === "collapsed") === collapsed) return;
    panels.setDrawerCollapsed(collapsed);
    afterTransition(document.getElementById("sd-code"), "height", () => fitAll());
  };

  const chooseMobileTab = (tab: MobileTab) => {
    setMobileTab(tab);
    // The canvas was display:none; fit it again once it has a size.
    if (tab === "diagram") fitAll(false);
  };

  // Undo / redo shortcuts (ignored while typing in a field).
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;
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
  const exported = React.useMemo(() => JSON.stringify(schema, null, 2), [schema]);
  const hasErrors = issues.some((i) => i.level === "error");

  /* ----------------------------------------------------------- layout */

  const tablesList = (
    <TablesList
      schema={schema}
      selectedTable={selection?.kind === "table" ? selection.id : undefined}
      onSelectTable={focusTable}
      onAddTable={addTable}
      onLoadTemplate={loadTemplate}
      locale={locale}
      dict={dict}
    />
  );
  const inspector = (
    <Inspector
      schema={schema}
      selection={selection}
      issues={issues}
      locale={locale}
      dict={dict}
      update={update}
      select={setSelection}
      focusTable={focusTable}
    />
  );

  return (
    <div
      ref={workbenchGrid}
      className={cn(
        // Fills the viewport under the 64px header and its 1px bottom border; nothing scrolls the page.
        // `relative overflow-clip`: absolutely positioned descendants (sr-only text) are contained and clipped here, so
        // they never make the document scrollable, and focus() / scrolling can never scroll the workbench itself.
        "relative mx-auto flex h-[calc(100dvh-4rem-1px)] max-w-[120rem] flex-col overflow-clip",
        "lg:grid lg:grid-cols-[var(--sd-tables)_minmax(0,1fr)_var(--sd-inspector)] lg:grid-rows-1",
        // Rail widths: CSS defaults (open), overridden by <html data-sd-*> (set before first paint).
        "lg:[--sd-tables:16.5rem] lg:[[data-sd-tables=closed]_&]:[--sd-tables:3.5rem]",
        // The Inspector is open by default only from xl (as the playground's schema rail); a stored (or revealed)
        // choice wins at any width (the attribute selectors outrank the plain ones).
        "lg:[--sd-inspector:3.5rem] xl:[--sd-inspector:20rem]",
        "lg:[[data-sd-inspector=open]_&]:[--sd-inspector:20rem] lg:[[data-sd-inspector=closed]_&]:[--sd-inspector:3.5rem]",
        // The rails slide only after a toggle (<html data-sd-animate>), never on load.
        "motion-safe:lg:[[data-sd-animate]_&]:[transition:grid-template-columns_260ms_cubic-bezier(.2,0,0,1)]",
      )}
    >
      {!narrow && (
        <TablesRail state={panels.tables} onToggle={() => toggleRail("tables")} dict={dict}>
          {tablesList}
        </TablesRail>
      )}

      {/* Canvas column: a container, so the header bar's labels follow its width, not the window's. */}
      <div className="@container relative flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
        <HeaderBar
          locale={locale}
          dict={dict}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onUndo={history.undo}
          onRedo={history.redo}
          onAddTable={addTable}
          onLoadTemplate={loadTemplate}
          onAutoLayout={layout}
          onImport={(f) => void importJson(f)}
          onExport={() => downloadFile("schema.json", exported, "application/json")}
        />

        {narrow && (
          <Tabs value={mobileTab} onValueChange={(v) => chooseMobileTab(v as MobileTab)} className="nokey shrink-0 px-4 py-2">
            <TabsList
              aria-label={d.title}
              // A pill track instead of the underline (as in the playground): the selected tab carries the colour.
              className="grid grid-cols-3 gap-1 rounded-pill border-0 bg-surface-container-low p-1 [&>span[aria-hidden=true]]:hidden"
            >
              <Tab value="diagram" id="sd-tab-diagram" aria-controls="sd-canvas" className={SEGMENT}>
                {d.diagram}
              </Tab>
              <Tab value="tables" id="sd-tab-tables" aria-controls="sd-tables-panel" className={SEGMENT}>
                {d.tables}
              </Tab>
              <Tab value="code" id="sd-tab-code" aria-controls="sd-code" className={SEGMENT}>
                {d.code}
              </Tab>
            </TabsList>
          </Tabs>
        )}

        {/* The workbench: canvas over the code drawer (the drawer's height is a share of this box). */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-clip">
          <p
            role="status"
            aria-live="polite"
            className={cn(
              "absolute start-1/2 top-3 z-20 max-w-[90%] -translate-x-1/2 rounded-pill bg-error-container px-4 py-1.5 text-body-small text-on-error-container shadow-elevation-1 rtl:translate-x-1/2",
              !message && "sr-only",
            )}
          >
            {message}
          </p>

          <div
            id="sd-canvas"
            // A container: the minimap hides on a narrow canvas.
            className={cn("@container relative min-h-0 flex-1", narrow && mobileTab !== "diagram" && "hidden")}
            // Below lg it is the Diagram tab's panel (the three panels stay mounted; the others are hidden).
            {...(narrow ? { role: "tabpanel", "aria-labelledby": "sd-tab-diagram" } : { role: "region", "aria-label": d.canvas })}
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
              fitViewOptions={fitOptions}
              minZoom={0.2}
              proOptions={{ hideAttribution: false }}
              className={cn("sd-flow", connecting && "sd-connecting")}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
              <Controls showInteractive={false} />
              <MiniMap pannable zoomable style={{ width: 160, height: 100 }} className="@max-2xl:hidden!" />
              {schema.tables.length === 0 && (
                // The empty canvas carries the page's lead (the header bar only has room for an ⓘ).
                <Panel position="top-center" className="max-w-md rounded-shape-large bg-surface-container p-4 text-center text-on-surface-variant">
                  <p className="text-body-large text-on-surface">{d.noTables}</p>
                  <p className="mt-2 text-body-medium">{d.lead}</p>
                </Panel>
              )}
            </ReactFlow>
          </div>

          {narrow && (
            <div
              id="sd-tables-panel"
              role="tabpanel"
              aria-labelledby="sd-tab-tables"
              // `nokey`: Backspace / Delete on a focused row here never deletes the selected table.
              className={cn("nokey relative min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-8", mobileTab !== "tables" && "hidden")}
            >
              <h2 id="sd-tables-title" className="mb-1 px-3 text-title-small text-on-surface">
                {d.tables}
              </h2>
              {tablesList}
              <section aria-labelledby="sd-inspector" className="mt-5 border-t border-outline-variant/60 pt-4">
                <h2 id="sd-inspector" className="mb-4 text-title-medium text-on-surface">
                  {d.inspector}
                </h2>
                {inspector}
              </section>
            </div>
          )}

          <CodeDrawer
            id="sd-code"
            locale={locale}
            dict={dict}
            sql={sql}
            migration={migration}
            entities={entities}
            json={exported}
            hasErrors={hasErrors}
            collapsed={panels.drawerCollapsed}
            onCollapsedChange={setDrawerCollapsed}
            mobile={narrow}
            tabPanelOf={narrow ? "sd-tab-code" : undefined}
            className={cn(narrow && mobileTab !== "code" && "hidden", narrow && "px-4 pb-4")}
          />
        </div>
      </div>

      {!narrow && (
        <InspectorRail state={panels.inspector} onToggle={() => toggleRail("inspector")} dict={dict}>
          {inspector}
        </InspectorRail>
      )}
    </div>
  );
}

/** One segment of the small-screen Diagram | Tables | Code control: 36px, the selected one tonal. */
const SEGMENT = "h-9 rounded-pill px-2 data-active:bg-secondary-container data-active:text-on-secondary-container";
