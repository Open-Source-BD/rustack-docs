"use client";

import * as React from "react";
import Link from "next/link";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/ssr";

import { Dialog, DialogContent, DialogTitle } from "@/components/expressive/dialog";
import { TextField } from "@/components/expressive/text-field";
import { cn } from "@/lib/expressive/utils";

interface Result {
  url: string;
  title: string;
  excerpt: string;
}

interface Pagefind {
  init: () => Promise<void>;
  debouncedSearch: (q: string) => Promise<{ results: { data: () => Promise<PagefindData> }[] } | null>;
}
interface PagefindData {
  url: string;
  excerpt: string;
  meta: { title?: string };
}

let pagefindPromise: Promise<Pagefind | null> | undefined;

const noopSubscribe = () => () => {};

/** Pagefind's index is generated after `next build`; in `next dev` it doesn't exist yet. */
function loadPagefind() {
  pagefindPromise ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "/pagefind/pagefind.js" as string)
    .then(async (pf: Pagefind) => {
      await pf.init();
      return pf;
    })
    .catch(() => null);
  return pagefindPromise;
}

export function Search({
  labels,
}: {
  labels: { search: string; placeholder: string; hint: string; noResults: string };
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<Result[]>([]);
  const [unavailable, setUnavailable] = React.useState(false);
  // Read once on the client; the server renders "Ctrl".
  const isMac = React.useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
  const q = query.trim();
  const shown = q.length >= 2 ? results : [];

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  React.useEffect(() => {
    if (open) void loadPagefind().then((pf) => setUnavailable(!pf));
  }, [open]);

  React.useEffect(() => {
    let cancelled = false;
    if (q.length < 2) return;
    void (async () => {
      const pf = await loadPagefind();
      const search = await pf?.debouncedSearch(q);
      if (!search || cancelled) return; // null = superseded by a newer query
      const data = await Promise.all(search.results.slice(0, 8).map((r) => r.data()));
      if (!cancelled) {
        setResults(data.map((d) => ({ url: d.url, title: d.meta.title ?? d.url, excerpt: d.excerpt })));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [q]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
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

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(40rem,calc(100vw-2rem))] max-w-none gap-4 self-start sm:mt-[10vh]">
          <DialogTitle className="sr-only">{labels.search}</DialogTitle>
          <TextField
            label={labels.placeholder}
            type="search"
            variant="outlined"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            leadingIcon={<MagnifyingGlassIcon aria-hidden="true" />}
            supportingText={q.length < 2 ? labels.hint : undefined}
            labelBackground="var(--ex-color-surface-container-high)"
          />
          <div aria-live="polite" className="max-h-[55vh] overflow-y-auto">
            {unavailable && (
              <p className="p-3 text-body-medium text-on-surface-variant">
                Search index not found. Run <code>npm run build</code> to generate it.
              </p>
            )}
            {!unavailable && q.length >= 2 && shown.length === 0 && (
              <p className="p-3 text-body-medium text-on-surface-variant">
                {labels.noResults} “{q}”
              </p>
            )}
            <ul className="flex flex-col gap-1">
              {shown.map((r) => (
                <li key={r.url}>
                  <Link
                    href={r.url}
                    onClick={() => setOpen(false)}
                    className="state-layer focus-ring flex flex-col gap-1 rounded-shape-medium p-3 text-on-surface"
                  >
                    <span className="text-title-small">{r.title}</span>
                    {/* Pagefind excerpts are escaped text with <mark> highlights. */}
                    <span
                      className="line-clamp-2 text-body-small text-on-surface-variant [&_mark]:bg-tertiary-container [&_mark]:text-on-tertiary-container"
                      dangerouslySetInnerHTML={{ __html: r.excerpt }}
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
