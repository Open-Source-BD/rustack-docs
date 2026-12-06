"use client";

import type * as React from "react";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import { IconButton } from "@/components/expressive/icon-button";
import type { Dict } from "@/lib/i18n";

/**
 * A "3/25" badge and the title, what the example teaches, Prev/Next through all examples in order, and a
 * progress bar. Desktop: title and description, outlined Previous and tonal Next on the right. Below `lg`:
 * ◀ title ▶ and `menu` (the ☰ that opens the example sheet) in one row, the description under it.
 */
export function LessonBar({
  index,
  total,
  progress,
  title,
  description,
  prev,
  next,
  onNavigate,
  menu,
  dict,
}: {
  /** 0-based position, or -1 for SQL that isn't one of the examples. */
  index: number;
  total: number;
  /** 0–1: how far through the examples this one is (drawn as the bar under the lesson). */
  progress: number;
  title: string;
  description: string;
  prev?: string;
  next?: string;
  onNavigate: (id: string) => void;
  /** Shown below `lg` only, at the end of the title row. */
  menu?: React.ReactNode;
  dict: Dict;
}) {
  const d = dict.pg;
  const goPrev = () => prev && onNavigate(prev);
  const goNext = () => next && onNavigate(next);
  return (
    <div className="flex flex-col gap-2.5">
      {/* One grid for both layouts: hidden items take no cell, the rest are placed explicitly from `lg`. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-1 gap-y-1 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-4 lg:gap-y-1.5">
        <IconButton size="sm" disabled={!prev} aria-keyshortcuts="[" aria-label={d.prev} title={`${d.prev} ([)`} onClick={goPrev} className="lg:hidden">
          <CaretLeftIcon className="rtl:rotate-180" />
        </IconButton>
        <p className="flex min-w-0 items-center gap-2.5 text-title-medium text-on-surface lg:col-start-1 lg:row-start-1 lg:text-title-large">
          {index >= 0 && (
            <span className="shrink-0 rounded-shape-small bg-secondary-container px-2 py-0.5 text-label-medium font-semibold text-on-secondary-container tabular-nums">
              {d.progress.replace("{n}", String(index + 1)).replace("{total}", String(total))}
            </span>
          )}
          <span className="truncate font-semibold">{title}</span>
        </p>
        <IconButton size="sm" disabled={!next} aria-keyshortcuts="]" aria-label={d.next} title={`${d.next} (])`} onClick={goNext} className="lg:hidden">
          <CaretRightIcon className="rtl:rotate-180" />
        </IconButton>
        {menu && <div className="flex lg:hidden">{menu}</div>}
        <p className="col-span-full text-body-medium text-on-surface-variant lg:col-span-1 lg:col-start-1 lg:row-start-2 lg:line-clamp-2">{description}</p>
        <div className="hidden shrink-0 items-center gap-1.5 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:self-start">
          <Button
            variant="outlined"
            size="sm"
            disabled={!prev}
            aria-keyshortcuts="["
            title={`${d.prev} ([)`}
            onClick={goPrev}
            icon={<CaretLeftIcon aria-hidden="true" className="rtl:rotate-180" />}
            className="ps-3 text-on-surface"
          >
            {d.prev}
          </Button>
          <Button variant="tonal" size="sm" disabled={!next} aria-keyshortcuts="]" title={`${d.next} (])`} onClick={goNext} className="pe-3">
            {d.next}
            <CaretRightIcon aria-hidden="true" className="rtl:rotate-180" />
          </Button>
        </div>
      </div>
      <div aria-hidden="true" className="h-0.75 overflow-hidden rounded-shape-full bg-surface-container-highest">
        <div
          className="h-full rounded-shape-full bg-primary motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(.2,0,0,1)]"
          style={{ width: `${Math.min(1, Math.max(0, progress)) * 100}%` }}
        />
      </div>
    </div>
  );
}
