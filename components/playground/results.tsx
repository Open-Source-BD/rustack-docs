"use client";

import { WarningCircleIcon } from "@phosphor-icons/react";

import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/expressive/utils";
import type { DbState, PgResult, RunState } from "./db";

const MAX_ROWS = 500;
/** int2, int4, int8, float4, float8, numeric: right-aligned like psql. */
const NUMERIC_TYPES = new Set([20, 21, 23, 700, 701, 1700]);

function formatCell(value: unknown): { text: string; muted?: boolean } {
  if (value === null || value === undefined) return { text: "NULL", muted: true };
  if (value instanceof Date) return { text: value.toISOString().replace("T", " ").replace(".000Z", "Z") };
  if (typeof value === "bigint") return { text: value.toString() };
  if (typeof value === "object") return { text: JSON.stringify(value) };
  return { text: String(value) };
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
  if (run.kind === "error") {
    // The error itself is shown in Messages; point there.
    return (
      <p className="flex items-center gap-2 p-2 text-body-medium text-on-surface">
        <WarningCircleIcon aria-hidden="true" className="size-5 shrink-0 text-error" />
        {d.error}
        <span aria-hidden="true">·</span>
        <button type="button" onClick={onShowMessages} className="focus-ring rounded-shape-extra-small text-label-large text-primary underline underline-offset-4">
          {d.messages}
        </button>
      </p>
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

/** Per statement: its command and rows affected; on failure, the error with detail and hint. */
export function Messages({ run, dict, note, runHint }: { run: RunState; dict: Dict; note: string; runHint: string }) {
  const d = dict.pg;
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
        <ol className="flex flex-col gap-1 font-mono text-body-small text-on-surface-variant">
          {run.results.map((res, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span className="text-label-medium tabular-nums">
                {d.statement} {i + 1}
              </span>
              <span className="rounded-shape-extra-small bg-surface-container-high px-1.5 py-0.5 text-on-surface">{res.command ?? "OK"}</span>
              {typeof res.affectedRows === "number" && (
                <span>
                  {res.affectedRows} {d.affected}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {run.kind === "idle" && <p className="text-body-medium text-on-surface-variant">{runHint}</p>}
      <p className="text-body-small text-on-surface-variant">{note}</p>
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
        <pre className="overflow-x-auto rounded-shape-medium bg-surface-container-low p-3 font-mono text-body-small text-on-surface">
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
        <div role="region" aria-label={caption} tabIndex={0} className="focus-ring max-h-[60vh] overflow-auto rounded-shape-medium border border-outline-variant/60">
          <table className="w-full border-separate border-spacing-0 text-start text-body-small">
            <caption className="caption-top px-3 py-2 text-start text-label-medium text-on-surface-variant">{caption}</caption>
            <thead className="sticky top-0 z-1 bg-surface-container">
              <tr>
                {res.fields.map((f, i) => (
                  <th
                    key={i}
                    scope="col"
                    className={cn(
                      "border-b border-outline-variant/60 px-3 py-2 font-mono text-label-medium whitespace-nowrap text-on-surface-variant",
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
                <tr key={r} className="even:bg-surface-container-low">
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
