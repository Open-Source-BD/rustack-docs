"use client";

import * as React from "react";
import { CursorClickIcon, PlusIcon, TrashIcon, WarningIcon, XCircleIcon } from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import type { Dict } from "@/lib/i18n";
import type { Issue } from "@/lib/schema-designer/generate";
import { type Column, FK_ACTIONS, type FkAction, type Relation, type Schema, type Table, columnById, newColumn, tableById, uid } from "@/lib/schema-designer/model";
import type { Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";
import { ColumnRow, FIELD, LABEL } from "./column-editor";
import { inspectorScroller, scrollWithin } from "./scroll";
import { formatCount } from "./tables-rail";

export type Selection = { kind: "table"; id: string } | { kind: "relation"; id: string } | null;

interface Props {
  schema: Schema;
  selection: Selection;
  issues: Issue[];
  locale: Locale;
  dict: Dict;
  /** `key` lets rapid edits to one field coalesce into a single undo step. */
  update: (fn: (s: Schema) => Schema, key?: string) => void;
  select: (sel: Selection) => void;
  /** Selects a table and brings it into view (as a Tables row does); used by the issue chips. */
  focusTable: (id: string) => void;
}

export function Inspector({ schema, selection, issues, locale, dict, update, select, focusTable }: Props) {
  let content: React.ReactNode = null;
  if (selection?.kind === "table") {
    const table = tableById(schema, selection.id);
    if (table)
      content = (
        <TableEditor
          table={table}
          schema={schema}
          issues={issues.filter((i) => i.tableId === table.id)}
          locale={locale}
          dict={dict}
          update={update}
          select={select}
        />
      );
  } else if (selection?.kind === "relation") {
    const rel = schema.relations.find((r) => r.id === selection.id);
    if (rel) content = <RelationEditor rel={rel} schema={schema} dict={dict} update={update} select={select} />;
  }
  // Keyed by what is shown: a new selection remounts (collapsing any open column) and cross-fades in (150ms).
  // `nokey`: React Flow ignores key presses from inside, so Backspace / Delete here (in a field, or on a row or a
  // checkbox) never delete the selected table.
  const key = content && selection ? `${selection.kind}:${selection.id}` : "empty";
  return (
    <div key={key} data-sd-inspector-content={key} className="nokey motion-safe:animate-[sd-fade-in_150ms_ease-out]">
      {content ?? <EmptyInspector schema={schema} issues={issues} locale={locale} dict={dict} focusTable={focusTable} />}
    </div>
  );
}

/** Nothing selected: how to select, how to connect tables, and the schema's checks. */
function EmptyInspector({
  schema,
  issues,
  locale,
  dict,
  focusTable,
}: {
  schema: Schema;
  issues: Issue[];
  locale: Locale;
  dict: Dict;
  focusTable: Props["focusTable"];
}) {
  const d = dict.sd;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2 rounded-shape-large bg-surface-container-low p-4">
        <span aria-hidden="true" className="grid size-10 place-items-center rounded-pill bg-secondary-container text-on-secondary-container">
          <CursorClickIcon className="size-5" />
        </span>
        <p className="text-title-small text-on-surface">{d.nothingSelected}</p>
        <p className="text-body-medium text-on-surface-variant">{d.selectTable}</p>
      </div>
      <p className="px-1 text-body-small text-on-surface-variant">{d.hint}</p>
      <IssueList issues={issues} locale={locale} dict={dict} schema={schema} focusTable={focusTable} />
    </div>
  );
}

const chip = (level: Issue["level"]) =>
  cn(
    "flex w-full items-start gap-2 rounded-shape-medium px-3 py-2 text-start text-body-small",
    level === "error" ? "bg-error-container text-on-error-container" : "bg-tertiary-container text-on-tertiary-container",
  );

/** The level's icon, with the level spelled out for screen readers in the page's language. */
function IssueIcon({ level, dict }: { level: Issue["level"]; dict: Dict }) {
  return (
    <>
      {level === "error" ? (
        <XCircleIcon aria-hidden="true" weight="fill" className="mt-px size-4 shrink-0" />
      ) : (
        <WarningIcon aria-hidden="true" weight="fill" className="mt-px size-4 shrink-0" />
      )}
      <span className="sr-only">{`${level === "error" ? dict.sd.error : dict.sd.warning}: `}</span>
    </>
  );
}

/** The schema's checks as tonal chips (error / warning); a chip selects its table and brings it into view. */
export function IssueList({
  issues,
  locale,
  dict,
  schema,
  focusTable,
}: {
  issues: Issue[];
  locale: Locale;
  dict: Dict;
  schema: Schema;
  focusTable: Props["focusTable"];
}) {
  return (
    <section aria-labelledby="sd-issues" className="flex flex-col gap-2">
      <h3 id="sd-issues" className="text-title-small text-on-surface">
        {dict.sd.issues}
        {issues.length > 0 && <span className="ms-2 text-label-medium text-on-surface-variant tabular-nums">{formatCount(issues.length, locale)}</span>}
      </h3>
      {issues.length === 0 ? (
        <p className="text-body-small text-on-surface-variant">{dict.sd.noIssues}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {issues.map((issue, i) => {
            const target = issue.tableId && tableById(schema, issue.tableId) ? issue.tableId : undefined;
            return (
              <li key={i}>
                {target ? (
                  <button
                    type="button"
                    data-sd-issue
                    onClick={() => focusTable(target)}
                    className={cn("state-layer focus-ring", chip(issue.level))}
                  >
                    <IssueIcon level={issue.level} dict={dict} />
                    <span>{issue.message[locale]}</span>
                  </button>
                ) : (
                  <p className={chip(issue.level)}>
                    <IssueIcon level={issue.level} dict={dict} />
                    <span>{issue.message[locale]}</span>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------- table */

function TableEditor({
  table,
  schema,
  issues,
  locale,
  dict,
  update,
  select,
}: {
  table: Table;
  schema: Schema;
  issues: Issue[];
  locale: Locale;
  dict: Dict;
  update: Props["update"];
  select: Props["select"];
}) {
  const d = dict.sd;
  // One column open at a time; none when a table is first selected (the editor remounts per table).
  const [expanded, setExpanded] = React.useState<string | null>(null);
  // A column just added: open it and focus its name once it is in the DOM.
  const focusName = React.useRef<string | null>(null);
  React.useEffect(() => {
    const id = focusName.current;
    if (!id) return;
    const input = document.getElementById(`sd-col-name-${id}`);
    if (!input) return;
    focusName.current = null;
    // preventScroll: the editor's box is still opening; scroll only the Inspector's scroller to the row (never the
    // window or the workbench).
    input.focus({ preventScroll: true });
    (input as HTMLInputElement).select();
    const row = input.closest("li");
    if (row) scrollWithin(row, inspectorScroller(row));
  });

  const setTable = (fn: (t: Table) => Table, key?: string) =>
    update((s) => ({ ...s, tables: s.tables.map((t) => (t.id === table.id ? fn(t) : t)) }), key);
  const setColumn = (colId: string, patch: Partial<Column>, key?: string) =>
    setTable((t) => ({ ...t, columns: t.columns.map((c) => (c.id === colId ? { ...c, ...patch } : c)) }), key);
  const move = (index: number, delta: number) =>
    setTable((t) => {
      const cols = [...t.columns];
      const [c] = cols.splice(index, 1);
      cols.splice(index + delta, 0, c!);
      return { ...t, columns: cols };
    });
  const addColumn = () => {
    const col = newColumn({ name: `column_${table.columns.length + 1}` });
    setTable((t) => ({ ...t, columns: [...t.columns, col] }));
    setExpanded(col.id);
    focusName.current = col.id;
  };

  // Columns other tables can reference: single primary keys and unique columns.
  const targets = schema.tables.flatMap((t) =>
    t.columns
      .filter((c) => (c.pk && t.columns.filter((x) => x.pk).length === 1) || c.unique)
      .map((c) => ({ value: `${t.id}|${c.id}`, label: `${t.name}.${c.name}` })),
  );

  const setReference = (col: Column, value: string) =>
    update((s) => {
      const others = s.relations.filter((r) => !(r.from.table === table.id && r.from.column === col.id));
      if (!value) return { ...s, relations: others };
      const [toTable, toColumn] = value.split("|") as [string, string];
      const existing = s.relations.find((r) => r.from.table === table.id && r.from.column === col.id);
      const rel: Relation = {
        id: existing?.id ?? uid("r"),
        from: { table: table.id, column: col.id },
        to: { table: toTable, column: toColumn },
        onDelete: existing?.onDelete ?? (col.nullable ? "SET NULL" : "CASCADE"),
      };
      // Match the referenced column's type, which is what you almost always want.
      const target = columnById(tableById(s, toTable), toColumn);
      const tables = target
        ? s.tables.map((t) =>
            t.id === table.id ? { ...t, columns: t.columns.map((c) => (c.id === col.id ? { ...c, type: target.type } : c)) } : t,
          )
        : s.tables;
      return { ...s, tables, relations: [...others, rel] };
    });
  const setOnDelete = (relId: string, action: FkAction) =>
    update((s) => ({ ...s, relations: s.relations.map((r) => (r.id === relId ? { ...r, onDelete: action } : r)) }));

  const singlePk = table.columns.filter((x) => x.pk).length === 1;

  return (
    <div className="flex flex-col gap-5">
      <label className="flex flex-col gap-1">
        <span className={LABEL}>{d.tableName}</span>
        <input
          className={cn(FIELD, "font-mono")}
          value={table.name}
          spellCheck={false}
          onChange={(e) => setTable((t) => ({ ...t, name: e.target.value }), `name:${table.id}`)}
        />
      </label>

      {issues.length > 0 && (
        <ul aria-label={d.issues} className="flex flex-col gap-1.5">
          {issues.map((issue, i) => (
            <li key={i} className={chip(issue.level)}>
              <IssueIcon level={issue.level} dict={dict} />
              <span>{issue.message[locale]}</span>
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="sd-columns" className="flex flex-col gap-2">
        <h3 id="sd-columns" className="flex items-baseline gap-2 text-title-small text-on-surface">
          {d.columns}
          <span className="text-label-medium text-on-surface-variant tabular-nums">{formatCount(table.columns.length, locale)}</span>
        </h3>
        <ol className="-mx-1 flex flex-col gap-0.5">
          {table.columns.map((c, i) => (
            <ColumnRow
              key={c.id}
              column={c}
              index={i}
              count={table.columns.length}
              tableId={table.id}
              rel={schema.relations.find((r) => r.from.table === table.id && r.from.column === c.id)}
              singlePk={singlePk}
              targets={targets}
              expanded={expanded === c.id}
              onToggle={() => setExpanded((cur) => (cur === c.id ? null : c.id))}
              dict={dict}
              setColumn={(patch, key) => setColumn(c.id, patch, key)}
              setReference={(value) => setReference(c, value)}
              setOnDelete={(action) => {
                const rel = schema.relations.find((r) => r.from.table === table.id && r.from.column === c.id);
                if (rel) setOnDelete(rel.id, action);
              }}
              move={(delta) => move(i, delta)}
              remove={() => setTable((t) => ({ ...t, columns: t.columns.filter((x) => x.id !== c.id) }))}
            />
          ))}
        </ol>
        <Button variant="tonal" icon={<PlusIcon />} onClick={addColumn} className="self-start">
          {d.addColumn}
        </Button>
      </section>

      <Button
        variant="text"
        icon={<TrashIcon />}
        className="self-start text-error"
        onClick={() => {
          update((s) => ({ ...s, tables: s.tables.filter((t) => t.id !== table.id) }));
          select(null);
        }}
      >
        {d.deleteTable}
      </Button>
    </div>
  );
}

/* -------------------------------------------------------------- relation */

function RelationEditor({
  rel,
  schema,
  dict,
  update,
  select,
}: {
  rel: Relation;
  schema: Schema;
  dict: Dict;
  update: Props["update"];
  select: Props["select"];
}) {
  const d = dict.sd;
  const from = tableById(schema, rel.from.table);
  const to = tableById(schema, rel.to.table);
  const fc = columnById(from, rel.from.column);
  const tc = columnById(to, rel.to.column);
  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-title-small text-on-surface">{d.relation}</h3>
      <p className="rounded-shape-medium bg-surface-container-low p-3 font-mono text-body-medium text-on-surface">
        {from?.name}.{fc?.name} → {to?.name}.{tc?.name}
      </p>
      <label className="flex flex-col gap-1">
        <span className={LABEL}>{d.onDelete}</span>
        <select
          className={cn(FIELD, "px-2")}
          value={rel.onDelete}
          onChange={(e) =>
            update((s) => ({ ...s, relations: s.relations.map((r) => (r.id === rel.id ? { ...r, onDelete: e.target.value as FkAction } : r)) }))
          }
        >
          {FK_ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </label>
      <Button
        variant="text"
        icon={<TrashIcon />}
        className="self-start text-error"
        onClick={() => {
          update((s) => ({ ...s, relations: s.relations.filter((r) => r.id !== rel.id) }));
          select(null);
        }}
      >
        {d.deleteRelation}
      </Button>
    </div>
  );
}
