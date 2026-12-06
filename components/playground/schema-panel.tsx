"use client";

import { DatabaseIcon, SidebarSimpleIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/expressive/utils";
import type { PanelState } from "@/lib/playground/workbench";

const LIST_ID = "pg-schema-list";

/**
 * Tables and columns; clicking one inserts it into the editor. On desktop its width comes from the
 * workbench grid (open or a thin rail, set by CSS before first paint); a container query hides the
 * list when it is a rail. Below `lg` it is the Schema tab's panel, always open.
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
      className={cn("@container border-outline-variant/60 lg:flex lg:min-h-0 lg:flex-col lg:border-s", className)}
    >
      <div className="mb-3 flex items-center justify-between gap-2 lg:mb-0 lg:ps-4 lg:pe-2 lg:pt-2 lg:@max-[6rem]:justify-center lg:@max-[6rem]:px-0">
        <h2 id="schema-title" className="flex min-w-0 items-center gap-2 text-title-small text-on-surface lg:@max-[6rem]:sr-only">
          <DatabaseIcon aria-hidden="true" className="size-5 shrink-0" />
          {d.schema}
        </h2>
        <IconButton
          size="xs"
          onClick={onToggle}
          aria-expanded={state === undefined ? undefined : state === "open"}
          aria-controls={LIST_ID}
          aria-label={state === "closed" ? d.expandSchema : d.collapseSchema}
          title={state === "closed" ? d.expandSchema : d.collapseSchema}
          className="hidden lg:inline-flex"
        >
          <SidebarSimpleIcon className="-scale-x-100 rtl:scale-x-100" />
        </IconButton>
      </div>
      <div id={LIST_ID} className="grid gap-3 sm:grid-cols-2 lg:min-h-0 lg:flex-1 lg:grid-cols-1 lg:content-start lg:overflow-y-auto lg:px-4 lg:pt-2 lg:pb-6 lg:@max-[6rem]:hidden">
        {Object.entries(schema).map(([table, cols]) => (
          <div key={table} className="rounded-shape-medium border border-outline-variant">
            <button
              type="button"
              onClick={() => onInsert(table)}
              title={d.insert}
              className="state-layer focus-ring w-full rounded-t-shape-medium border-b border-outline-variant px-3 py-2 text-start font-mono text-label-large text-on-surface"
            >
              {table}
            </button>
            <ul className="py-1">
              {cols.map((c) => (
                <li key={c.name}>
                  <button
                    type="button"
                    onClick={() => onInsert(c.name)}
                    title={d.insert}
                    className="state-layer focus-ring flex w-full items-baseline justify-between gap-2 px-3 py-1 text-start"
                  >
                    <span className="font-mono text-body-small text-on-surface">{c.name}</span>
                    <span className="truncate text-label-small text-on-surface-variant">{c.type}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </aside>
  );
}
