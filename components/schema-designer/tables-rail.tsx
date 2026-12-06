"use client";

import { PlusIcon, SidebarSimpleIcon, SquaresFourIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import { cn } from "@/lib/expressive/utils";
import type { Dict } from "@/lib/i18n";
import type { Schema } from "@/lib/schema-designer/model";
import { templates } from "@/lib/schema-designer/templates";
import type { SdPanelState } from "@/lib/schema-designer/workbench";
import type { Locale } from "@/lib/site";

const LIST_ID = "sd-tables-list";

/** Table count of each template, for its one-line description. */
export const templateTableCounts: Record<string, number> = Object.fromEntries(templates.map((t) => [t.id, t.schema().tables.length]));

/** A number in the page's numerals (Bangla digits on bn pages, as the docs' reading time). */
export const formatCount = (n: number, locale: Locale) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en").format(n);

export function countLabel(n: number, one: string, many: string, locale: Locale) {
  return n === 1 ? one : many.replace("{n}", formatCount(n, locale));
}

const ROW = "state-layer focus-ring flex w-full items-center gap-3 rounded-shape-medium px-3 text-start [--ex-control-height:2.5rem]";

/**
 * The tables and templates: rows that select (and centre) a table, add one, or load a template. Shared by the
 * desktop rail and the small-screen Tables tab.
 */
export function TablesList({
  schema,
  selectedTable,
  onSelectTable,
  onAddTable,
  onLoadTemplate,
  locale,
  dict,
}: {
  schema: Schema;
  selectedTable: string | undefined;
  onSelectTable: (id: string) => void;
  onAddTable: () => void;
  onLoadTemplate: (id: string) => void;
  locale: Locale;
  dict: Dict;
}) {
  const d = dict.sd;
  return (
    <div className="flex flex-col gap-4">
      <ul aria-labelledby="sd-tables-title" className="flex flex-col gap-0.5">
        {schema.tables.map((t) => {
          const current = t.id === selectedTable;
          return (
            <li key={t.id}>
              <button
                type="button"
                aria-current={current ? "true" : undefined}
                onClick={() => onSelectTable(t.id)}
                className={cn(ROW, "h-10 justify-between", current ? "bg-secondary-container text-on-secondary-container" : "text-on-surface")}
              >
                <span className="min-w-0 truncate font-mono text-[13px] leading-5 font-medium">{t.name}</span>
                <span aria-hidden="true" className={cn("shrink-0 text-label-medium tabular-nums", current ? "text-on-secondary-container" : "text-on-surface-variant")}>
                  {formatCount(t.columns.length, locale)}
                </span>
                <span className="sr-only">{`, ${countLabel(t.columns.length, d.columnCountOne, d.columnCount, locale)}`}</span>
              </button>
            </li>
          );
        })}
        <li>
          <button type="button" onClick={onAddTable} className={cn(ROW, "h-10 text-label-large text-primary")}>
            <PlusIcon aria-hidden="true" className="size-4.5 shrink-0" />
            {d.addTable}
          </button>
        </li>
      </ul>

      <section aria-labelledby="sd-templates-title" className="flex flex-col gap-1 border-t border-outline-variant/60 pt-3">
        <h3 id="sd-templates-title" className="px-3 text-title-small text-on-surface">
          {d.templates}
        </h3>
        <ul className="flex flex-col gap-0.5">
          {templates.map((tpl) => (
            <li key={tpl.id}>
              <button type="button" onClick={() => onLoadTemplate(tpl.id)} className={cn(ROW, "min-h-12 py-1.5 text-on-surface")}>
                <SquaresFourIcon aria-hidden="true" className="size-4.5 shrink-0 text-on-surface-variant" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-label-large">{tpl.title[locale]}</span>
                  <span className="truncate text-body-small text-on-surface-variant">
                    {countLabel(templateTableCounts[tpl.id] ?? 0, d.tableCountOne, d.tableCount, locale)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * Desktop left rail. Its width comes from the workbench grid (264px open, a 56px rail closed, set by CSS before
 * first paint); the list keeps its open width and fades, and is out of the focus order while closed.
 */
export function TablesRail({ state, onToggle, dict, children }: { state: SdPanelState; onToggle: () => void; dict: Dict; children: React.ReactNode }) {
  const d = dict.sd;
  const closed = state === "closed";
  return (
    <nav aria-labelledby="sd-tables-title" className="nokey flex min-h-0 flex-col overflow-clip border-e border-outline-variant/60 bg-surface">
      {/* Closed (56px rail), the toggle sits centred: 10px end padding + 36px button. `justify-end` lets the title
          overflow at the start instead of pushing the button out of the rail. */}
      <div className="flex h-14 shrink-0 items-center justify-end gap-2 ps-5 pe-2.5">
        <h2
          id="sd-tables-title"
          className="min-w-0 flex-1 truncate text-title-small text-on-surface motion-safe:transition-opacity motion-safe:duration-180 [[data-sd-tables=closed]_&]:opacity-0"
        >
          {d.tables}
        </h2>
        <IconButton
          size="xs"
          onClick={onToggle}
          aria-expanded={!closed}
          aria-controls={LIST_ID}
          aria-label={closed ? d.expandTables : d.collapseTables}
          title={closed ? d.expandTables : d.collapseTables}
          className="w-9 [--ex-control-height:2.25rem]"
        >
          <SidebarSimpleIcon className="rtl:-scale-x-100" />
        </IconButton>
      </div>
      <div
        id={LIST_ID}
        inert={closed}
        className={cn(
          // `relative`: sr-only text is contained here, not by <body> (see the Inspector rail).
          "relative min-h-0 min-w-[calc(16.5rem-1px)] flex-1 overflow-y-auto px-2.5 pt-1 pb-4",
          // Fades out, then (visibility) leaves the focus order.
          "motion-safe:[transition:opacity_180ms,visibility_180ms] [[data-sd-tables=closed]_&]:invisible [[data-sd-tables=closed]_&]:opacity-0",
        )}
      >
        {children}
      </div>
    </nav>
  );
}
