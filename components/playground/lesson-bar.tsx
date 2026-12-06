"use client";

import type * as React from "react";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import { IconButton } from "@/components/expressive/icon-button";
import type { Dict } from "@/lib/i18n";

/**
 * "3/25 · title", what the example teaches, and Prev/Next through all examples in order.
 * Desktop: title and description, labelled Prev/Next on the right. Below `lg`: ◀ title ▶ and `menu`
 * (the ☰ that opens the example sheet) in one row, the description under it.
 */
export function LessonBar({
  index,
  total,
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
    // One grid for both layouts: hidden items take no cell, the rest are placed explicitly from `lg`.
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-1 gap-y-1 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start lg:gap-x-3 lg:gap-y-0.5">
      <IconButton size="sm" disabled={!prev} aria-keyshortcuts="[" aria-label={d.prev} title={`${d.prev} ([)`} onClick={goPrev} className="lg:hidden">
        <CaretLeftIcon className="rtl:rotate-180" />
      </IconButton>
      <p className="flex min-w-0 items-baseline gap-2 text-title-medium text-on-surface lg:col-start-1 lg:row-start-1">
        {index >= 0 && (
          <span className="shrink-0 text-label-large text-on-surface-variant tabular-nums">
            {d.progress.replace("{n}", String(index + 1)).replace("{total}", String(total))}
            <span aria-hidden="true"> ·</span>
          </span>
        )}
        <span className="truncate">{title}</span>
      </p>
      <IconButton size="sm" disabled={!next} aria-keyshortcuts="]" aria-label={d.next} title={`${d.next} (])`} onClick={goNext} className="lg:hidden">
        <CaretRightIcon className="rtl:rotate-180" />
      </IconButton>
      {menu && <div className="flex lg:hidden">{menu}</div>}
      <p className="col-span-full text-body-medium text-on-surface-variant lg:col-span-1 lg:col-start-1 lg:row-start-2 lg:line-clamp-2">{description}</p>
      <div className="hidden shrink-0 items-center gap-1 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex">
        <Button variant="text" size="sm" disabled={!prev} aria-keyshortcuts="[" title={`${d.prev} ([)`} onClick={goPrev} icon={<CaretLeftIcon aria-hidden="true" className="rtl:rotate-180" />}>
          {d.prev}
        </Button>
        <Button variant="text" size="sm" disabled={!next} aria-keyshortcuts="]" title={`${d.next} (])`} onClick={goNext}>
          {d.next}
          <CaretRightIcon aria-hidden="true" className="rtl:rotate-180" />
        </Button>
      </div>
    </div>
  );
}
