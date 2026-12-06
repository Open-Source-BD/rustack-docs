"use client";

import type * as React from "react";
import { ArrowCounterClockwiseIcon, LinkSimpleIcon, PlayIcon } from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import { cn } from "@/lib/expressive/utils";
import type { Dict } from "@/lib/i18n";

/**
 * Run (with the platform's shortcut), Reset database, Copy link, 8px apart, and the live status pill on the right.
 * Below `lg` it is the sticky bottom bar: 44px touch targets, and on phones Reset and Copy link are icon-only.
 */
export function Toolbar({
  onRun,
  onReset,
  onShare,
  running,
  ready,
  canReset,
  status,
  shortcut,
  dict,
  className,
}: {
  onRun: () => void;
  onReset: () => void;
  onShare: () => void;
  running: boolean;
  ready: boolean;
  /** Also true after a failed load, so Reset works as a retry. */
  canReset: boolean;
  status: React.ReactNode;
  /** Run shortcut text for this platform ("Ctrl + Enter" or "⌘ + Enter"). */
  shortcut: string;
  dict: Dict;
  className?: string;
}) {
  const d = dict.pg;
  return (
    <div className={cn("@container flex flex-wrap items-center gap-2", className)}>
      <Button
        onClick={onRun}
        disabled={!ready || running}
        icon={<PlayIcon weight="fill" />}
        aria-keyshortcuts="Control+Enter Meta+Enter"
        title={`${d.run} (${shortcut})`}
        className="max-lg:[--ex-control-height:2.75rem]"
      >
        {running ? d.running : d.run}
        {/* Dropped in a narrow toolbar so it stays on one row; aria-keyshortcuts and the editor hint still give the shortcut. */}
        <kbd className="hidden rounded-shape-small bg-current/15 px-1.5 py-0.5 font-sans text-label-small sm:inline @max-[52rem]:hidden">{shortcut}</kbd>
      </Button>
      {/* Icon-only on phones (44px circles), so the bar fits one row; the label stays the accessible name. */}
      <Button variant="text" onClick={onReset} disabled={!canReset} aria-label={d.reset} title={d.reset} icon={<ArrowCounterClockwiseIcon />} className={SECONDARY}>
        <span className="max-sm:sr-only">{d.reset}</span>
      </Button>
      <Button variant="text" onClick={onShare} aria-label={d.share} title={d.share} icon={<LinkSimpleIcon />} className={SECONDARY}>
        <span className="max-sm:sr-only">{d.share}</span>
      </Button>
      <div role="status" aria-live="polite" className="ms-auto flex min-w-0 items-center gap-2 text-label-medium text-on-surface-variant">
        {status}
      </div>
    </div>
  );
}

const SECONDARY = "max-lg:[--ex-control-height:2.75rem] max-sm:w-11 max-sm:gap-0 max-sm:px-0";
