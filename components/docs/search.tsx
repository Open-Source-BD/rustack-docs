"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/ssr";

import { cn } from "@/lib/expressive/utils";
import type { SearchLabels } from "./search-dialog";

// The dialog (Base UI Dialog, TextField, Pagefind client) is fetched on first
// hover/focus of the trigger, or on open, so it stays out of the page's initial JS.
const loadDialog = () => import("./search-dialog");
const SearchDialog = dynamic(() => loadDialog().then((m) => m.SearchDialog), { ssr: false });
const preload = () => void loadDialog().catch(() => {}); // a failed preload retries on open

const noopSubscribe = () => () => {};

export function Search({ labels }: { labels: SearchLabels }) {
  const [open, setOpen] = React.useState(false);
  // Mount the dialog on first open and keep it mounted (query survives, exit animation plays).
  const [mounted, setMounted] = React.useState(false);
  // Read once on the client; the server renders "Ctrl".
  const isMac = React.useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );

  const triggerRef = React.useRef<HTMLButtonElement>(null);
  // On close, focus goes back to what had it before opening (e.g. a link, when opened
  // with the shortcut), else to the trigger.
  const returnFocusRef = React.useRef<HTMLElement | null>(null);

  const show = React.useCallback(() => {
    const active = document.activeElement;
    const keep = active instanceof HTMLElement && active !== document.body && !active.closest('[role="dialog"]');
    returnFocusRef.current = keep ? active : triggerRef.current;
    setMounted(true);
    setOpen(true);
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={show}
        onPointerEnter={preload}
        onFocus={preload}
        aria-keyshortcuts="Control+K Meta+K /"
        className={cn(
          "state-layer focus-ring flex h-10 items-center gap-2 rounded-pill bg-surface-container-high ps-3 pe-2 text-body-medium text-on-surface-variant [--ex-control-height:2.5rem]",
          "w-10 justify-center sm:w-56 sm:justify-start",
        )}
      >
        <MagnifyingGlassIcon aria-hidden="true" className="size-5 shrink-0" />
        <span className="sr-only sm:not-sr-only sm:flex-1 sm:text-start">{labels.search}</span>
        <kbd className="hidden rounded-shape-extra-small border border-outline-variant px-1.5 font-mono text-label-small sm:inline">
          {isMac ? "⌘" : "Ctrl"} K
        </kbd>
      </button>

      {mounted && <SearchDialog open={open} onOpenChange={setOpen} finalFocus={returnFocusRef} labels={labels} />}
    </>
  );
}
