"use client";

import * as React from "react";
import { CaretDownIcon, CheckIcon, SidebarSimpleIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/expressive/utils";
import type { Category } from "@/lib/playground/examples";
import type { PanelState } from "@/lib/playground/workbench";
import type { Locale } from "@/lib/site";
import type { ExampleView } from "./playground";

const LIST_ID = "pg-examples-list";

/**
 * Desktop examples panel listing `ExampleGroups`. Its width comes from the workbench grid (open or a thin rail,
 * set by CSS before first paint); a container query hides the list when it is a rail.
 */
export function ExampleList({
  locale,
  examples,
  categories,
  current,
  visited,
  onChoose,
  state,
  onToggle,
  dict,
}: {
  locale: Locale;
  examples: ExampleView[];
  categories: { id: Category; title: Record<Locale, string> }[];
  current: string;
  /** Empty until hydrated. */
  visited: ReadonlySet<string>;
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
      <div id={LIST_ID} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-2 pb-6 @max-[6rem]:hidden">
        <ExampleGroups idPrefix="pg-examples" visitedLabel={d.visited} locale={locale} examples={examples} categories={categories} current={current} visited={visited} onChoose={onChoose} />
      </div>
    </nav>
  );
}

/**
 * The examples by category: groups fold (the one holding the current example stays open) and visited
 * examples carry a check mark. Shared by the desktop panel and the small-screen sheet; `idPrefix` keeps
 * their group ids apart.
 */
export function ExampleGroups({
  idPrefix,
  visitedLabel,
  locale,
  examples,
  categories,
  current,
  visited,
  onChoose,
}: {
  idPrefix: string;
  visitedLabel: string;
  locale: Locale;
  examples: ExampleView[];
  categories: { id: Category; title: Record<Locale, string> }[];
  current: string;
  visited: ReadonlySet<string>;
  onChoose: (id: string) => void;
}) {
  const [folded, setFolded] = React.useState<ReadonlySet<Category>>(new Set());
  const toggleGroup = (id: Category) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <div className="flex flex-col gap-5">
      {categories.map((c) => {
        const items = examples.filter((e) => e.category === c.id);
        const open = !folded.has(c.id) || items.some((e) => e.id === current);
        const groupId = `${idPrefix}-${c.id}`;
        return (
          <div key={c.id} className="flex flex-col gap-1">
            <h2>
              <button
                type="button"
                // The group holding the current example always stays open, so folding it would only hide state.
                onClick={() => !items.some((e) => e.id === current) && toggleGroup(c.id)}
                aria-expanded={open}
                aria-controls={groupId}
                className="state-layer focus-ring flex w-full items-center gap-2 rounded-pill px-3 py-1 text-start text-label-medium font-semibold text-on-surface-variant [--ex-control-height:2rem]"
              >
                <span className="min-w-0 flex-1 truncate">{c.title[locale]}</span>
                <CaretDownIcon aria-hidden="true" className={cn("size-4 shrink-0 transition-transform motion-reduce:transition-none", !open && "-rotate-90 rtl:rotate-90")} />
              </button>
            </h2>
            <ul id={groupId} hidden={!open} className="flex flex-col gap-0.5">
              {items.map((e) => {
                const active = e.id === current;
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => onChoose(e.id)}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "state-layer focus-ring flex w-full items-center gap-2 rounded-pill ps-2 pe-3 py-1.5 text-start text-body-medium [--ex-control-height:2.25rem]",
                        active ? "bg-secondary-container font-medium text-on-secondary-container" : "text-on-surface-variant hover:text-on-surface",
                      )}
                    >
                      {/* Fixed-width slot, so the mark appearing after hydration shifts nothing. */}
                      <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">
                        {visited.has(e.id) && <CheckIcon weight="bold" className="size-3.5 text-primary" />}
                      </span>
                      <span className="min-w-0 flex-1">{e.title[locale]}</span>
                      {visited.has(e.id) && <span className="sr-only">{visitedLabel}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
