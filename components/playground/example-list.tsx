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

/** Rail contents while the examples rail is closed (set before first paint by <html data-pg-examples>). */
const CLOSED = "[[data-pg-examples=closed]_&]:opacity-0";

/**
 * Desktop examples panel listing `ExampleGroups`. Its width comes from the workbench grid (open or a thin rail,
 * set by CSS before first paint). The list keeps its open width and fades, so it never reflows while the rail
 * slides; closed, it is hidden from focus and the accessibility tree.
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
    <nav aria-label={d.examples} className="hidden min-h-0 flex-col overflow-hidden border-e border-outline-variant/60 lg:flex">
      {/* Closed (56px rail), the toggle sits centred: 10px end padding + 36px button. `justify-end` lets the
          (empty) title overflow at the start instead of pushing the button out of the rail. */}
      <div className="flex h-13 shrink-0 items-center justify-end gap-2 ps-5 pe-2.5">
        <p className={cn("min-w-0 flex-1 truncate text-title-small text-on-surface motion-safe:transition-opacity motion-safe:duration-180", CLOSED)}>{d.examples}</p>
        <IconButton
          size="xs"
          onClick={onToggle}
          aria-expanded={state === undefined ? undefined : state === "open"}
          aria-controls={LIST_ID}
          aria-label={state === "closed" ? d.expandExamples : d.collapseExamples}
          title={state === "closed" ? d.expandExamples : d.collapseExamples}
          className="[--ex-control-height:2.25rem] w-9"
        >
          <SidebarSimpleIcon className="rtl:-scale-x-100" />
        </IconButton>
      </div>
      <div
        id={LIST_ID}
        inert={state === "closed"}
        className={cn(
          "flex min-h-0 min-w-[calc(17rem-1px)] flex-1 flex-col overflow-y-auto px-2.5 pt-1 pb-4",
          // Fades out, then (visibility) leaves the focus order; pre-hydration too, where `inert` is not set yet.
          "motion-safe:[transition:opacity_180ms,visibility_180ms] [[data-pg-examples=closed]_&]:invisible",
          CLOSED,
        )}
      >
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
    <div className="flex flex-col gap-2">
      {categories.map((c) => {
        const items = examples.filter((e) => e.category === c.id);
        const open = !folded.has(c.id) || items.some((e) => e.id === current);
        const groupId = `${idPrefix}-${c.id}`;
        return (
          <div key={c.id} className="flex flex-col">
            <h2>
              <button
                type="button"
                // The group holding the current example always stays open, so folding it would only hide state.
                onClick={() => !items.some((e) => e.id === current) && toggleGroup(c.id)}
                aria-expanded={open}
                aria-controls={groupId}
                className="state-layer focus-ring flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-start text-[12.5px] leading-4 font-semibold text-on-surface-variant [--ex-control-height:2rem]"
              >
                <span className="min-w-0 flex-1 truncate">{c.title[locale]}</span>
                <CaretDownIcon
                  aria-hidden="true"
                  className={cn("size-4 shrink-0 motion-safe:transition-transform motion-safe:duration-200", !open && "-rotate-90 rtl:rotate-90")}
                />
              </button>
            </h2>
            {/* Folds by animating the row track 1fr <-> 0fr; folded, its rows are inert (out of focus and the a11y tree). */}
            <div
              id={groupId}
              inert={!open}
              className={cn(
                "grid motion-safe:[transition:grid-template-rows_200ms_cubic-bezier(.2,0,0,1)]",
                open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
            >
              {/* The 6px padding (cancelled by the margin) keeps focus rings inside the clip. Folded, the padding box
                  would still show 12px of rows: it turns invisible once the fold has finished. */}
              <ul
                className={cn(
                  "-m-1.5 flex min-h-0 flex-col gap-0.5 overflow-hidden p-1.5 motion-safe:[transition:visibility_200ms]",
                  !open && "invisible",
                )}
              >
                {items.map((e) => {
                  const active = e.id === current;
                  return (
                    <li key={e.id}>
                      <button
                        type="button"
                        onClick={() => onChoose(e.id)}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "state-layer focus-ring flex w-full items-start gap-2 rounded-[10px] px-2.5 py-[7px] text-start text-body-medium [--ex-control-height:2.125rem]",
                          active ? "bg-secondary-container font-medium text-on-secondary-container" : "text-on-surface-variant hover:text-on-surface",
                        )}
                      >
                        {/* Fixed 14px slot on the first text line, so the mark appearing after hydration shifts nothing. */}
                        <span aria-hidden="true" className="flex h-5 w-3.5 shrink-0 items-center justify-center">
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
          </div>
        );
      })}
    </div>
  );
}
