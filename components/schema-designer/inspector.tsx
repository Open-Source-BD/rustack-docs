"use client";

import * as React from "react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon, WarningIcon, XCircleIcon } from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import { IconButton } from "@/components/expressive/icon-button";
import type { Dict } from "@/lib/i18n";
import type { Issue } from "@/lib/schema-designer/generate";
import {
  type Column,
  FK_ACTIONS,
  type FkAction,
  PG_TYPES,
  type PgType,
  type Relation,
  type Schema,
  type Table,
  columnById,
  isIntegerType,
  newColumn,
  tableById,
  uid,
} from "@/lib/schema-designer/model";
import type { Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";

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
}

const field =
  "focus-ring h-9 w-full rounded-shape-small border border-outline-variant bg-surface-container-lowest px-2 text-body-medium text-on-surface";
const label = "text-label-medium text-on-surface-variant";

export function Inspector({ schema, selection, issues, locale, dict, update, select }: Props) {
  const d = dict.sd;
  if (selection?.kind === "table") {
    const table = tableById(schema, selection.id);
    if (table) return <TableEditor table={table} schema={schema} dict={dict} update={update} select={select} />;
  }
  if (selection?.kind === "relation") {
    const rel = schema.relations.find((r) => r.id === selection.id);
    if (rel) return <RelationEditor rel={rel} schema={schema} dict={dict} update={update} select={select} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-body-medium text-on-surface-variant">{d.selectTable}</p>
      <section aria-labelledby="sd-tables" className="flex flex-col gap-2">
        <h3 id="sd-tables" className="text-title-small text-on-surface">
          {d.tables}
        </h3>
        {schema.tables.length === 0 ? (
          <p className="text-body-small text-on-surface-variant">{d.noTables}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {schema.tables.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => select({ kind: "table", id: t.id })}
                  className="state-layer focus-ring flex w-full items-center justify-between rounded-shape-small px-3 py-2 text-start"
                >
                  <span className="font-mono text-body-medium text-on-surface">{t.name}</span>
                  <span className="text-label-small text-on-surface-variant">{t.columns.length}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <IssueList issues={issues} locale={locale} dict={dict} schema={schema} select={select} />
      <p className="text-body-small text-on-surface-variant">{d.hint}</p>
    </div>
  );
}

export function IssueList({
  issues,
  locale,
  dict,
  schema,
  select,
}: {
  issues: Issue[];
  locale: Locale;
  dict: Dict;
  schema: Schema;
  select: (sel: Selection) => void;
}) {
  return (
    <section aria-labelledby="sd-issues" className="flex flex-col gap-2">
      <h3 id="sd-issues" className="text-title-small text-on-surface">
        {dict.sd.issues}
      </h3>
      {issues.length === 0 ? (
        <p className="text-body-small text-on-surface-variant">{dict.sd.noIssues}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {issues.map((issue, i) => (
            <li key={i}>
              <button
                type="button"
                disabled={!issue.tableId || !tableById(schema, issue.tableId)}
                onClick={() => issue.tableId && select({ kind: "table", id: issue.tableId })}
                className={cn(
                  "state-layer focus-ring flex w-full gap-2 rounded-shape-small px-3 py-2 text-start text-body-small",
                  issue.level === "error" ? "bg-error-container text-on-error-container" : "bg-tertiary-container text-on-tertiary-container",
                )}
              >
                {issue.level === "error" ? (
                  <XCircleIcon aria-label="error" className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <WarningIcon aria-label="warning" className="mt-0.5 size-4 shrink-0" />
                )}
                <span>{issue.message[locale]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------- table */

function TableEditor({
  table,
  schema,
  dict,
  update,
  select,
}: {
  table: Table;
  schema: Schema;
  dict: Dict;
  update: Props["update"];
  select: Props["select"];
}) {
  const d = dict.sd;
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

  return (
    <div className="flex flex-col gap-5">
      <label className="flex flex-col gap-1">
        <span className={label}>{d.tableName}</span>
        <input
          className={cn(field, "font-mono")}
          value={table.name}
          spellCheck={false}
          onChange={(e) => setTable((t) => ({ ...t, name: e.target.value }), `name:${table.id}`)}
        />
      </label>

      <section aria-labelledby="sd-columns" className="flex flex-col gap-3">
        <h3 id="sd-columns" className="text-title-small text-on-surface">
          {d.columns}
        </h3>
        <ol className="flex flex-col gap-3">
          {table.columns.map((c, i) => {
            const rel = schema.relations.find((r) => r.from.table === table.id && r.from.column === c.id);
            const singlePk = table.columns.filter((x) => x.pk).length === 1;
            return (
              <li key={c.id}>
                <fieldset className="flex flex-col gap-2 rounded-shape-medium border border-outline-variant p-3">
                  <legend className="sr-only">{c.name}</legend>
                  <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-2">
                    <label className="flex flex-col gap-1">
                      <span className={label}>{d.columnName}</span>
                      <input
                        className={cn(field, "font-mono")}
                        value={c.name}
                        spellCheck={false}
                        onChange={(e) => setColumn(c.id, { name: e.target.value }, `col:${c.id}:name`)}
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className={label}>{d.type}</span>
                      <select className={field} value={c.type} onChange={(e) => setColumn(c.id, { type: e.target.value as PgType })}>
                        {PG_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    <Check checked={c.pk} label={d.pk} onChange={(v) => setColumn(c.id, { pk: v, nullable: v ? false : c.nullable })} />
                    {c.pk && singlePk && isIntegerType(c.type) && (
                      <Check checked={c.identity} label={d.identity} onChange={(v) => setColumn(c.id, { identity: v })} />
                    )}
                    {!c.pk && <Check checked={c.nullable} label={d.nullable} onChange={(v) => setColumn(c.id, { nullable: v })} />}
                    {!c.pk && <Check checked={c.unique} label={d.unique} onChange={(v) => setColumn(c.id, { unique: v })} />}
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className={label}>{d.default}</span>
                    <input
                      className={cn(field, "font-mono")}
                      value={c.default}
                      placeholder="now(), false, 0, gen_random_uuid()"
                      spellCheck={false}
                      onChange={(e) => setColumn(c.id, { default: e.target.value }, `col:${c.id}:default`)}
                    />
                  </label>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                    <label className="flex flex-col gap-1">
                      <span className={label}>{d.references}</span>
                      <select
                        className={cn(field, "font-mono")}
                        value={rel ? `${rel.to.table}|${rel.to.column}` : ""}
                        onChange={(e) => setReference(c, e.target.value)}
                      >
                        <option value="">{d.none}</option>
                        {targets
                          .filter((t) => t.value !== `${table.id}|${c.id}`)
                          .map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                      </select>
                    </label>
                    {rel && (
                      <label className="flex flex-col gap-1">
                        <span className={label}>{d.onDelete}</span>
                        <select
                          className={field}
                          value={rel.onDelete}
                          onChange={(e) =>
                            update((s) => ({
                              ...s,
                              relations: s.relations.map((r) => (r.id === rel.id ? { ...r, onDelete: e.target.value as FkAction } : r)),
                            }))
                          }
                        >
                          {FK_ACTIONS.map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  <div className="flex justify-end gap-1">
                    <IconButton aria-label={`${d.moveUp}: ${c.name}`} size="xs" disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUpIcon />
                    </IconButton>
                    <IconButton aria-label={`${d.moveDown}: ${c.name}`} size="xs" disabled={i === table.columns.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDownIcon />
                    </IconButton>
                    <IconButton
                      aria-label={`${d.deleteColumn}: ${c.name}`}
                      size="xs"
                      onClick={() => setTable((t) => ({ ...t, columns: t.columns.filter((x) => x.id !== c.id) }))}
                    >
                      <TrashIcon />
                    </IconButton>
                  </div>
                </fieldset>
              </li>
            );
          })}
        </ol>
        <Button
          variant="tonal"
          icon={<PlusIcon />}
          onClick={() => setTable((t) => ({ ...t, columns: [...t.columns, newColumn({ name: `column_${t.columns.length + 1}` })] }))}
        >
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

function Check({ checked, label: text, onChange }: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-9 items-center gap-2 text-body-small text-on-surface">
      <input type="checkbox" className="size-4 accent-[var(--ex-color-primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {text}
    </label>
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
        <span className={label}>{d.onDelete}</span>
        <select
          className={field}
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
