"use client";

import { SidebarSimpleIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/expressive/utils";
import type { Category } from "@/lib/playground/examples";
import type { PanelState } from "@/lib/playground/workbench";
import type { Locale } from "@/lib/site";
import type { ExampleView } from "./playground";

const LIST_ID = "pg-examples-list";

/**
 * Desktop examples panel. Its width comes from the workbench grid (open or a thin rail, set by CSS before
 * first paint); a container query hides the list when it is a rail.
 */
export function ExampleList({
  locale,
  examples,
  categories,
  current,
  onChoose,
  state,
  onToggle,
  dict,
}: {
  locale: Locale;
  examples: ExampleView[];
  categories: { id: Category; title: Record<Locale, string> }[];
  current: string;
  onChoose: (id: string) => void;
  /** Effective state after hydration; undefined until then. */
  state: PanelState | undefined;
  onToggle: () => void;
  dict: Dict;
}) {
  const d = dict.pg;
  return (
    <nav aria-label={d.examples} className="@container hidden min-h-0 flex-col border-e border-outline-variant/60 lg:flex">
      <div className="flex items-center justify-between gap-2 ps-6 pe-2 pt-2 @max-[6rem]:justify-center @max-[6rem]:px-0">
        <p className="truncate text-title-small text-on-surface @max-[6rem]:hidden">{d.examples}</p>
        <IconButton
          size="xs"
          onClick={onToggle}
          aria-expanded={state === undefined ? undefined : state === "open"}
          aria-controls={LIST_ID}
          aria-label={state === "closed" ? d.expandExamples : d.collapseExamples}
          title={state === "closed" ? d.expandExamples : d.collapseExamples}
        >
          <SidebarSimpleIcon className="rtl:-scale-x-100" />
        </IconButton>
      </div>
      <div id={LIST_ID} className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pt-2 pb-6 @max-[6rem]:hidden">
        {categories.map((c) => (
          <div key={c.id} className="flex flex-col gap-1">
            <h2 className="px-3 pb-1 text-label-medium font-semibold text-on-surface-variant">{c.title[locale]}</h2>
            <ul className="flex flex-col gap-0.5">
              {examples
                .filter((e) => e.category === c.id)
                .map((e) => {
                  const active = e.id === current;
                  return (
                    <li key={e.id}>
                      <button
                        type="button"
                        onClick={() => onChoose(e.id)}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "state-layer focus-ring w-full rounded-pill px-3 py-1.5 text-start text-body-medium [--ex-control-height:2.25rem]",
                          active ? "bg-secondary-container font-medium text-on-secondary-container" : "text-on-surface-variant hover:text-on-surface",
                        )}
                      >
                        {e.title[locale]}
                      </button>
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
