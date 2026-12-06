"use client";

import type * as React from "react";
import { ArrowCounterClockwiseIcon, LinkSimpleIcon, PlayIcon } from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import type { Dict } from "@/lib/i18n";

/** Run (with the platform's shortcut), Reset database, Copy link, and a live status line. */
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
}) {
  const d = dict.pg;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button onClick={onRun} disabled={!ready || running} icon={<PlayIcon weight="fill" />} aria-keyshortcuts="Control+Enter Meta+Enter">
        {running ? d.running : d.run}
        <kbd className="hidden font-sans text-label-small opacity-80 sm:inline">{shortcut}</kbd>
      </Button>
      <Button variant="text" onClick={onReset} disabled={!canReset} icon={<ArrowCounterClockwiseIcon />}>
        {d.reset}
      </Button>
      <Button variant="text" onClick={onShare} icon={<LinkSimpleIcon />}>
        {d.share}
      </Button>
      <div role="status" aria-live="polite" className="ms-auto flex min-w-0 items-center gap-2 text-label-medium text-on-surface-variant">
        {status}
      </div>
    </div>
  );
}
