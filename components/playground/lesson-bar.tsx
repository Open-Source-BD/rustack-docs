"use client";

import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import type { Dict } from "@/lib/i18n";

/** "3/31 · title", what the example teaches, and Prev/Next through all examples in order. */
export function LessonBar({
  index,
  total,
  title,
  description,
  prev,
  next,
  onNavigate,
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
  dict: Dict;
}) {
  const d = dict.pg;
  return (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="flex min-w-0 items-baseline gap-2 text-title-medium text-on-surface">
          {index >= 0 && (
            <span className="shrink-0 text-label-large text-on-surface-variant tabular-nums">
              {d.progress.replace("{n}", String(index + 1)).replace("{total}", String(total))}
              <span aria-hidden="true"> ·</span>
            </span>
          )}
          <span className="truncate">{title}</span>
        </p>
        <p className="line-clamp-2 text-body-medium text-on-surface-variant">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button variant="text" size="sm" disabled={!prev} aria-keyshortcuts="[" title={`${d.prev} ([)`} onClick={() => prev && onNavigate(prev)} icon={<CaretLeftIcon aria-hidden="true" className="rtl:rotate-180" />}>
          {d.prev}
        </Button>
        <Button variant="text" size="sm" disabled={!next} aria-keyshortcuts="]" title={`${d.next} (])`} onClick={() => next && onNavigate(next)}>
          {d.next}
          <CaretRightIcon aria-hidden="true" className="rtl:rotate-180" />
        </Button>
      </div>
    </div>
  );
}
