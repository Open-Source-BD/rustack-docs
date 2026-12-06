"use client";

import { WarningCircleIcon } from "@phosphor-icons/react";

import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/expressive/utils";
import { formatValue, outcomes, pgTypeName, type Outcome } from "@/lib/playground/output";
import type { DbState, RunState } from "./db";

const MAX_ROWS = 500;
/** int2, int4, int8, float4, float8, numeric: right-aligned like psql. */
const NUMERIC_TYPES = new Set([20, 21, 23, 700, 701, 1700]);

/** "5 rows" / "1 row" for a count badge. */
export function rowCount(n: number, dict: Dict) {
  return `${n} ${n === 1 ? dict.pg.row : dict.pg.rows}`;
}

export function stageText(state: Extract<DbState, { status: "loading" }>, dict: Dict) {
  return state.stage === "engine" ? dict.pg.stageEngine : dict.pg.stageSeed;
}

/**
 * The toolbar's one status pill: a dot and the database stage, or "Ready" / the last run's rows and time /
 * "Error", then the engine. A database that failed to load turns the whole pill into an error.
 */
export function StatusPill({
  state,
  run,
  compact = false,
  dict,
}: {
  state: DbState;
  run?: { kind: "ok" | "error"; text: string };
  /** Leaves the engine to the tooltip, so the pill and a chip beside it fit one row. */
  compact?: boolean;
  dict: Dict;
}) {
  const d = dict.pg;
  const base = "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-pill px-3 text-label-medium whitespace-nowrap";
  if (state.status === "failed")
    return (
      <span data-pg-status-pill className={cn(base, "bg-error-container text-on-error-container")}>
        <WarningCircleIcon aria-hidden="true" className="size-4" />
        {d.loadFailed}
      </span>
    );
  const dot = "size-2 shrink-0 rounded-shape-full";
  if (state.status === "loading")
    return (
      <span data-pg-status-pill className={cn(base, "bg-surface-container text-on-surface-variant")}>
        <span aria-hidden="true" className={cn(dot, "bg-current motion-safe:animate-pulse")} />
        {stageText(state, dict)}
      </span>
    );
  return (
    <span data-pg-status-pill className={cn(base, "bg-surface-container text-on-surface-variant")} title={d.engine}>
      <span aria-hidden="true" className={cn(dot, run?.kind === "error" ? "bg-error" : "bg-tertiary")} />
      <span className={cn("tabular-nums", run ? "text-on-surface" : undefined)}>{run ? run.text : d.ready}</span>
      {!compact && (
        <>
          {/* Dropped (still in the tooltip) when the toolbar container is too narrow to hold it on one row. */}
          <span aria-hidden="true" className="max-sm:hidden @max-[45rem]:hidden">
            ·
          </span>
          <span className="max-sm:hidden @max-[45rem]:hidden">PostgreSQL 19</span>
        </>
      )}
    </span>
  );
}

/**
 * The Results tab when there is no result to show: the database stage, the idle hint, an error pointing to
 * Messages, or (a run of statements without result sets) a pointer to Messages.
 */
export function Results({
  run,
  dict,
  db,
  idleHint,
  onShowMessages,
}: {
  run: RunState;
  dict: Dict;
  db: DbState;
  /** Shown before anything has run: the Run shortcut, or why this example waits for Run. */
  idleHint: string;
  onShowMessages: () => void;
}) {
  const d = dict.pg;
  if (db.status === "failed") {
    return <p className="p-2 text-body-medium text-on-error-container">{db.message}</p>;
  }
  if (run.kind === "idle" && db.status === "loading") {
    return (
      <p className="flex items-center gap-2 p-2 text-body-medium text-on-surface-variant">
        <span aria-hidden="true" className="size-2 shrink-0 animate-pulse rounded-shape-full bg-current" />
        {stageText(db, dict)}
      </p>
    );
  }
  if (run.kind === "idle") {
    return <p className="p-2 text-body-medium text-on-surface-variant">{idleHint}</p>;
  }
  const toMessages = (
    <button type="button" onClick={onShowMessages} className="focus-ring rounded-shape-extra-small text-label-large text-primary underline underline-offset-4">
      {d.messages}
    </button>
  );
  if (run.kind === "error") {
    // The error itself is shown in Messages; point there.
    return (
      <p className="flex items-center gap-2 p-2 text-body-medium text-on-surface">
        <WarningCircleIcon aria-hidden="true" className="size-5 shrink-0 text-error" />
        {d.error}
        <span aria-hidden="true">·</span>
        {toMessages}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-2 p-2 text-body-medium text-on-surface-variant">
      {d.noRows}
      <span aria-hidden="true">·</span>
      {toMessages}
    </p>
  );
}

/** Per statement, in plain words: what it returned or wrote (this statement's own count); on failure, the error. */
export function Messages({ run, dict, note, runHint }: { run: RunState; dict: Dict; note: string; runHint: string }) {
  const d = dict.pg;
  const count = (o: Outcome) => {
    const n = o.kind !== "none" ? o.rows : o.affected;
    if (n === undefined) return undefined;
    const [many, one] =
      o.kind !== "none"
        ? [d.returned, d.returnedOne]
        : o.command === "INSERT"
          ? [d.inserted, d.insertedOne]
          : o.command === "DELETE"
            ? [d.deleted, d.deletedOne]
            : [d.updated, d.updatedOne];
    return n === 1 ? one : many.replace("{n}", String(n));
  };
  return (
    <div className="flex flex-col gap-3">
      {run.kind === "error" && (
        // Keyed by run, so each new error mounts (and is announced) once; the panel stays mounted between tab switches.
        <div key={run.token} role="alert" className="flex gap-3 rounded-shape-medium bg-error-container p-4 text-on-error-container">
          <WarningCircleIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-title-small">{d.error}</p>
            <p className="font-mono text-body-medium break-words">{run.message}</p>
            {run.location && (
              <p className="text-body-small">{d.atLine.replace("{line}", String(run.location.line)).replace("{column}", String(run.location.column))}</p>
            )}
            {run.detail && <p className="font-mono text-body-small break-words">{run.detail}</p>}
            {run.hint && <p className="text-body-small">{run.hint}</p>}
          </div>
        </div>
      )}
      {run.kind === "ok" && (
        <ol className="flex flex-col gap-1.5 text-body-medium text-on-surface">
          {outcomes(run.results).map((o) => {
            const text = count(o);
            return (
              <li key={o.index} data-pg-statement className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="min-w-20 font-mono text-label-medium text-on-surface-variant tabular-nums">
                  {o.index} {o.command}
                </span>
                {text && <span>{text}</span>}
              </li>
            );
          })}
        </ol>
      )}
      {run.kind === "idle" && <p className="text-body-medium text-on-surface-variant">{runHint}</p>}
      <p className="text-body-small text-on-surface-variant">{note}</p>
    </div>
  );
}

/**
 * One result, filling its tab: the statement that produced it (when known), then the rows as an edge-to-edge
 * grid with typed column headers, a single value as a stat, or an EXPLAIN plan as text.
 */
export function ResultView({ outcome, query, dict }: { outcome: Outcome; query?: string; dict: Dict }) {
  const d = dict.pg;
  const { fields, rows } = outcome.result;
  return (
    <div className="flex min-h-full flex-col">
      {query && (
        <p
          data-pg-query
          title={query}
          className="shrink-0 truncate border-b border-outline-variant/40 bg-surface-container-low px-4 py-2 font-mono text-body-small text-on-surface-variant"
        >
          {query}
        </p>
      )}
      {outcome.kind === "plan" ? (
        <pre className="m-3 overflow-x-auto rounded-shape-medium bg-surface-container-low p-3 font-mono text-body-small text-on-surface">
          {rows.map((r) => String(r[0])).join("\n")}
        </pre>
      ) : outcome.kind === "value" ? (
        <ValueStat name={fields[0]!.name} type={pgTypeName(fields[0]!.dataTypeID)} value={rows[0]![0]} />
      ) : rows.length === 0 ? (
        <p className="p-4 text-body-medium text-on-surface-variant">{d.noRows}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-start font-mono text-body-small">
            <caption className="sr-only">{rowCount(rows.length, dict)}</caption>
            <thead>
              <tr>
                {fields.map((f, i) => {
                  const type = pgTypeName(f.dataTypeID);
                  return (
                    <th
                      key={i}
                      scope="col"
                      className={cn(
                        "sticky top-0 z-1 h-10 border-b border-outline-variant/60 bg-surface-container px-4 text-label-medium font-medium whitespace-nowrap text-on-surface",
                        NUMERIC_TYPES.has(f.dataTypeID) ? "text-end" : "text-start",
                      )}
                    >
                      {f.name}
                      {type && <span className="ms-1.5 text-label-small font-normal text-on-surface-variant">{type}</span>}
                    </th>
                  );
                })}
                {/* Carries the header background to the right edge; the columns keep their natural width. */}
                <th aria-hidden="true" className="sticky top-0 z-1 w-full border-b border-outline-variant/60 bg-surface-container" />
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, MAX_ROWS).map((row, r) => (
                <tr key={r} className="motion-safe:transition-colors hover:bg-surface-container-low">
                  {row.map((cell, c) => {
                    const text = formatValue(cell);
                    const numeric = typeof cell === "number" || typeof cell === "bigint";
                    return (
                      <td
                        key={c}
                        className={cn(
                          "h-[38px] max-w-[28rem] truncate border-b border-outline-variant/40 px-4 whitespace-nowrap",
                          numeric && "text-end tabular-nums",
                          text === null ? "text-on-surface-variant italic" : "text-on-surface",
                        )}
                        title={text && text.length > 40 ? text : undefined}
                      >
                        {text ?? "NULL"}
                      </td>
                    );
                  })}
                  <td aria-hidden="true" className="border-b border-outline-variant/40" />
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > MAX_ROWS && (
            <p className="px-4 py-2 text-body-small text-on-surface-variant">
              {MAX_ROWS} / {rows.length} {d.rows}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ValueStat({ name, type, value }: { name: string; type?: string; value: unknown }) {
  const text = formatValue(value);
  return (
    <div className="flex flex-col gap-1 px-6 pt-6 pb-8">
      <span className="font-mono text-label-medium text-on-surface-variant">
        {name}
        {type && <span className="ms-1.5 text-label-small">{type}</span>}
      </span>
      <span className={cn("font-mono text-display-small break-all", text === null ? "text-on-surface-variant italic" : "text-on-surface")}>
        {text ?? "NULL"}
      </span>
    </div>
  );
}
