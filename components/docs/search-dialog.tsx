"use client";

import * as React from "react";
import Link from "next/link";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/ssr";

import { Dialog, DialogContent, DialogTitle } from "@/components/expressive/dialog";
import { TextField } from "@/components/expressive/text-field";
import { useEnterTransition } from "./use-enter-transition";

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

export type SearchLabels = { search: string; placeholder: string; hint: string; noResults: string };

/** The search dialog itself; `Search` loads this module on first interaction. */
export function SearchDialog({
  open,
  onOpenChange,
  finalFocus,
  labels,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where focus goes on close (the dialog has no `Dialog.Trigger` to return to). */
  finalFocus: React.RefObject<HTMLElement | null>;
  labels: SearchLabels;
}) {
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<Result[]>([]);
  const [unavailable, setUnavailable] = React.useState(false);
  const q = query.trim();
  const shown = q.length >= 2 ? results : [];
  const visible = useEnterTransition(open);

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
    <Dialog open={visible} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={finalFocus} className="w-[min(40rem,calc(100vw-2rem))] max-w-none gap-4 self-start sm:mt-[10vh]">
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
                  onClick={() => onOpenChange(false)}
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
  );
}
