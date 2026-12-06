"use client";

import { DatabaseIcon } from "@phosphor-icons/react";

import type { Dict } from "@/lib/i18n";

export function SchemaPanel({
  schema,
  onInsert,
  dict,
}: {
  schema: Record<string, { name: string; type: string }[]>;
  onInsert: (text: string) => void;
  dict: Dict;
}) {
  const d = dict.pg;
  return (
    <aside aria-labelledby="schema-title" className="border-t border-outline-variant/60 px-4 py-6 lg:col-span-2 xl:col-span-1 xl:overflow-y-auto xl:border-s xl:border-t-0">
      <h2 id="schema-title" className="mb-3 flex items-center gap-2 text-title-small text-on-surface">
        <DatabaseIcon aria-hidden="true" className="size-5" />
        {d.schema}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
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
