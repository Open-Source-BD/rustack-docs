"use client";

import { DatabaseIcon, SidebarSimpleIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/expressive/utils";
import { shortPgType, type PanelState } from "@/lib/playground/workbench";

const LIST_ID = "pg-schema-list";

// The schema rail is closed when <html data-pg-schema=closed>, or between lg and xl unless stored open
// (the same rules as the workbench grid's --pg-schema). Below lg the panel is a tab and always open.
const CLOSED = "lg:[[data-pg-schema=closed]_&]:opacity-0 lg:max-xl:[:root:not([data-pg-schema=open])_&]:opacity-0";
const CLOSED_HIDDEN = "lg:[[data-pg-schema=closed]_&]:invisible lg:max-xl:[:root:not([data-pg-schema=open])_&]:invisible";

/**
 * Tables and columns; clicking one inserts it into the editor. On desktop its width comes from the
 * workbench grid (open or a thin rail, set by CSS before first paint); the list keeps its open width and
 * fades while the rail slides, and is out of the focus order when closed. Below `lg` it is the Schema
 * tab's panel, always open.
 */
export function SchemaPanel({
  schema,
  onInsert,
  state,
  onToggle,
  dict,
  id,
  className,
}: {
  schema: Record<string, { name: string; type: string }[]>;
  onInsert: (text: string) => void;
  /** Effective state after hydration; undefined until then. */
  state: PanelState | undefined;
  onToggle: () => void;
  dict: Dict;
  id?: string;
  className?: string;
}) {
  const d = dict.pg;
  return (
    <aside
      id={id}
      aria-labelledby="schema-title"
      className={cn("border-outline-variant/60 lg:flex lg:min-h-0 lg:flex-col lg:overflow-hidden lg:border-s", className)}
    >
      {/* Closed (56px rail), the toggle sits centred: 10px start padding + 36px button. */}
      <div className="mb-3 flex items-center gap-2 lg:mb-0 lg:h-13 lg:shrink-0 lg:ps-2.5 lg:pe-4">
        <IconButton
          size="xs"
          onClick={onToggle}
          aria-expanded={state === undefined ? undefined : state === "open"}
          aria-controls={LIST_ID}
          aria-label={state === "closed" ? d.expandSchema : d.collapseSchema}
          title={state === "closed" ? d.expandSchema : d.collapseSchema}
          className="hidden w-9 [--ex-control-height:2.25rem] lg:inline-flex"
        >
          <SidebarSimpleIcon className="-scale-x-100 rtl:scale-x-100" />
        </IconButton>
        <h2 id="schema-title" className={cn("flex min-w-0 items-center gap-2 text-title-small whitespace-nowrap text-on-surface lg:motion-safe:transition-opacity lg:motion-safe:duration-180", CLOSED)}>
          <DatabaseIcon aria-hidden="true" className="size-5 shrink-0" />
          <span className="truncate">{d.schema}</span>
        </h2>
      </div>
      <div
        id={LIST_ID}
        inert={state === "closed"}
        className={cn(
          "grid auto-rows-max gap-3 sm:grid-cols-2 lg:min-h-0 lg:min-w-[calc(16.5rem-1px)] lg:flex-1 lg:grid-cols-1 lg:content-start lg:overflow-y-auto lg:px-3.5 lg:pt-1 lg:pb-4",
          // Fades out, then (visibility) leaves the focus order; pre-hydration too, where `inert` is not set yet.
          "lg:motion-safe:[transition:opacity_180ms,visibility_180ms]",
          CLOSED,
          CLOSED_HIDDEN,
        )}
      >
        {Object.entries(schema).map(([table, cols]) => (
          <div key={table} className="overflow-hidden rounded-shape-medium border border-outline-variant/60 bg-surface-container-low">
            <button
              type="button"
              onClick={() => onInsert(table)}
              title={d.insert}
              className="state-layer focus-ring w-full truncate border-b border-outline-variant/60 px-3 py-2 text-start font-mono text-[13px] leading-5 font-medium text-on-surface [--ex-control-height:2.25rem]"
            >
              {table}
            </button>
            <ul className="py-1">
              {cols.map((c) => {
                const short = shortPgType(c.type);
                return (
                  <li key={c.name}>
                    <button
                      type="button"
                      onClick={() => onInsert(c.name)}
                      title={d.insert}
                      className="state-layer focus-ring flex w-full items-baseline justify-between gap-3 px-3 py-[5px] text-start font-mono text-[12.5px] leading-4.5 [--ex-control-height:1.75rem]"
                    >
                      <span className="min-w-0 truncate text-on-surface">{c.name}</span>
                      <span className="max-w-[55%] shrink-0 truncate text-on-surface-variant" title={short === c.type ? undefined : c.type}>
                        {short}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </aside>
  );
}
