"use client";

import { cn } from "@/lib/expressive/utils";
import type { Category } from "@/lib/playground/examples";
import type { Locale } from "@/lib/site";
import type { ExampleView } from "./playground";

export function ExampleList({
  locale,
  examples,
  categories,
  current,
  onChoose,
}: {
  locale: Locale;
  examples: ExampleView[];
  categories: { id: Category; title: Record<Locale, string> }[];
  current: string;
  onChoose: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      {categories.map((c) => (
        <div key={c.id} className="flex flex-col gap-1">
          <h2 className="px-3 pb-1 text-label-medium font-semibold text-on-surface-variant">{c.title[locale]}</h2>
          <ul className="flex flex-col gap-0.5">
            {examples
              .filter((e) => e.category === c.id)
              .map((e) => {
                const active = e.id === current;
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => onChoose(e.id)}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "state-layer focus-ring w-full rounded-pill px-3 py-1.5 text-start text-body-medium [--ex-control-height:2.25rem]",
                        active ? "bg-secondary-container font-medium text-on-secondary-container" : "text-on-surface-variant hover:text-on-surface",
                      )}
                    >
                      {e.title[locale]}
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </div>
  );
}
