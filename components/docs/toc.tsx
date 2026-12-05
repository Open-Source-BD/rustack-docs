"use client";

import * as React from "react";

import type { TocItem } from "@/lib/toc";
import { cn } from "@/lib/expressive/utils";

/**
 * "On this page". Items come from the server; this component only tracks the
 * section in view (IntersectionObserver) and exposes it with aria-current, so
 * the state isn't conveyed by color alone.
 */
export function Toc({ items, title, backToTop }: { items: TocItem[]; title: string; backToTop: string }) {
  const [active, setActive] = React.useState<string | null>(null);

  React.useEffect(() => {
    const headings = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);
    if (!headings.length) return;

    const visible = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) visible.set(entry.target.id, entry.isIntersecting);
        // First heading in document order inside the "reading band".
        const first = headings.find((h) => visible.get(h.id));
        if (first) setActive(first.id);
      },
      { rootMargin: "-80px 0px -65% 0px" },
    );
    headings.forEach((h) => observer.observe(h));
    return () => observer.disconnect();
  }, [items]);

  if (!items.length) return null;

  return (
    <nav aria-labelledby="toc-title" className="flex flex-col gap-3">
      <p id="toc-title" className="text-label-medium font-semibold tracking-wide text-on-surface-variant">
        {title}
      </p>
      <ul className="flex flex-col border-s border-outline-variant">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "focus-ring -ms-px block rounded-e-shape-small border-s-2 py-1 pe-2 text-body-small transition-colors spring-effects-fast",
                  item.level === 3 ? "ps-6" : "ps-3",
                  current
                    ? "border-primary font-medium text-primary"
                    : "border-transparent text-on-surface-variant hover:text-on-surface",
                )}
              >
                {item.text}
              </a>
            </li>
          );
        })}
      </ul>
      <a href="#top" className="focus-ring self-start rounded-shape-extra-small text-label-medium text-on-surface-variant hover:text-on-surface">
        {backToTop} ↑
      </a>
    </nav>
  );
}
