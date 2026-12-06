"use client";

import * as React from "react";
import { ArrowDownIcon, ArrowUpIcon, CaretRightIcon, TrashIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import { cn } from "@/lib/expressive/utils";
import type { Dict } from "@/lib/i18n";
import { type Column, FK_ACTIONS, type FkAction, PG_TYPES, type PgType, type Relation, isIntegerType } from "@/lib/schema-designer/model";

/** An Inspector field: 40px, 8px radius, on `surface-container-low` (not the black `lowest` of dark mode). */
export const FIELD =
  "focus-ring h-10 w-full min-w-0 rounded-shape-small border border-outline-variant bg-surface-container-low px-3 text-body-medium text-on-surface";
export const LABEL = "text-label-medium text-on-surface-variant";

export function Check({ checked, label, onChange }: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-10 items-center gap-2 text-body-small text-on-surface">
      <input type="checkbox" className="size-4 accent-[var(--ex-color-primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** A small badge on a column row (PK / FK / NULL). The full word is for screen readers. */
function Badge({ short, full, className }: { short: string; full: string; className: string }) {
  return (
    <span title={full} className={cn("inline-flex h-5 shrink-0 items-center rounded-shape-extra-small px-1.5 font-mono text-[11px] leading-none font-medium", className)}>
      <span aria-hidden="true">{short}</span>
      <span className="sr-only">{full}</span>
    </span>
  );
}

export interface ColumnRowProps {
  column: Column;
  index: number;
  count: number;
  tableId: string;
  /** The column's foreign key, if it has one. */
  rel: Relation | undefined;
  singlePk: boolean;
  /** Columns this one may reference: `tableId|columnId` → `table.column`. */
  targets: { value: string; label: string }[];
  expanded: boolean;
  onToggle: () => void;
  dict: Dict;
  setColumn: (patch: Partial<Column>, key?: string) => void;
  setReference: (value: string) => void;
  setOnDelete: (action: FkAction) => void;
  move: (delta: number) => void;
  remove: () => void;
}

/**
 * One column in the Inspector: a 40px row (name, type chip, PK/FK/NULL badges, caret) that expands, one at a time,
 * into its editor. The editor's height animates with `grid-template-rows` 0fr → 1fr; collapsed it is `inert`.
 */
export function ColumnRow({
  column: c,
  index,
  count,
  tableId,
  rel,
  singlePk,
  targets,
  expanded,
  onToggle,
  dict,
  setColumn,
  setReference,
  setOnDelete,
  move,
  remove,
}: ColumnRowProps) {
  const d = dict.sd;
  const editorId = `sd-col-${c.id}`;
  return (
    <li
      data-sd-column={c.id}
      data-expanded={expanded ? "" : undefined}
      className={cn(
        "rounded-shape-medium border motion-safe:transition-colors motion-safe:duration-200",
        expanded ? "border-outline-variant bg-surface-container" : "border-transparent",
      )}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={editorId}
        onClick={onToggle}
        className="state-layer focus-ring flex h-10 w-full items-center gap-2 rounded-shape-medium ps-3 pe-2 text-start"
      >
        <span className="min-w-0 flex-1 truncate font-mono text-[13px] leading-5 font-medium text-on-surface">{c.name || "—"}</span>
        <span className="shrink-0 rounded-shape-extra-small bg-surface-container-high px-1.5 py-0.5 font-mono text-[11px] leading-4 text-on-surface-variant">
          {c.type}
        </span>
        {c.pk && <Badge short="PK" full={d.pk} className="bg-primary-container text-on-primary-container" />}
        {rel && <Badge short="FK" full={d.fk} className="bg-tertiary-container text-on-tertiary-container" />}
        {c.nullable && <Badge short="NULL" full={d.nullable} className="border border-outline-variant text-on-surface-variant" />}
        <CaretRightIcon
          aria-hidden="true"
          className={cn("size-4 shrink-0 text-on-surface-variant motion-safe:transition-transform motion-safe:duration-200 rtl:-scale-x-100", expanded && "rotate-90 rtl:scale-x-100")}
        />
      </button>

      <div
        id={editorId}
        inert={!expanded}
        className={cn(
          "grid motion-safe:transition-[grid-template-rows] motion-safe:duration-200 motion-safe:ease-[cubic-bezier(.2,0,0,1)]",
          expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        {/* clip, not hidden: focus() during the 0fr→1fr animation cannot scroll it; relative contains the sr-only legend. */}
        <div className="relative min-h-0 overflow-clip">
          <fieldset className="flex flex-col gap-3 px-3 pt-1 pb-3">
            <legend className="sr-only">{c.name}</legend>
            <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{d.columnName}</span>
                <input
                  id={`sd-col-name-${c.id}`}
                  className={cn(FIELD, "font-mono")}
                  value={c.name}
                  spellCheck={false}
                  onChange={(e) => setColumn({ name: e.target.value }, `col:${c.id}:name`)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{d.type}</span>
                <select className={cn(FIELD, "px-2")} value={c.type} onChange={(e) => setColumn({ type: e.target.value as PgType })}>
                  {PG_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-x-4">
              <Check checked={c.pk} label={d.pk} onChange={(v) => setColumn({ pk: v, nullable: v ? false : c.nullable })} />
              {c.pk && singlePk && isIntegerType(c.type) && <Check checked={c.identity} label={d.identity} onChange={(v) => setColumn({ identity: v })} />}
              {!c.pk && <Check checked={c.nullable} label={d.nullable} onChange={(v) => setColumn({ nullable: v })} />}
              {!c.pk && <Check checked={c.unique} label={d.unique} onChange={(v) => setColumn({ unique: v })} />}
            </div>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>{d.default}</span>
              <input
                className={cn(FIELD, "font-mono")}
                value={c.default}
                placeholder="now(), false, 0, gen_random_uuid()"
                spellCheck={false}
                onChange={(e) => setColumn({ default: e.target.value }, `col:${c.id}:default`)}
              />
            </label>
            <div className={cn("grid gap-2", rel && "grid-cols-[minmax(0,1fr)_8rem]")}>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{d.references}</span>
                <select className={cn(FIELD, "px-2 font-mono")} value={rel ? `${rel.to.table}|${rel.to.column}` : ""} onChange={(e) => setReference(e.target.value)}>
                  <option value="">{d.none}</option>
                  {targets
                    .filter((t) => t.value !== `${tableId}|${c.id}`)
                    .map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                </select>
              </label>
              {rel && (
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>{d.onDelete}</span>
                  <select className={cn(FIELD, "px-2")} value={rel.onDelete} onChange={(e) => setOnDelete(e.target.value as FkAction)}>
                    {FK_ACTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="flex items-center justify-end gap-1">
              <IconButton aria-label={`${d.moveUp}: ${c.name}`} title={d.moveUp} size="sm" disabled={index === 0} onClick={() => move(-1)} className="[&_svg]:size-5">
                <ArrowUpIcon />
              </IconButton>
              <IconButton
                aria-label={`${d.moveDown}: ${c.name}`}
                title={d.moveDown}
                size="sm"
                disabled={index === count - 1}
                onClick={() => move(1)}
                className="[&_svg]:size-5"
              >
                <ArrowDownIcon />
              </IconButton>
              <IconButton aria-label={`${d.deleteColumn}: ${c.name}`} title={d.deleteColumn} size="sm" onClick={remove} className="text-error [&_svg]:size-5">
                <TrashIcon />
              </IconButton>
            </div>
          </fieldset>
        </div>
      </div>
    </li>
  );
}
