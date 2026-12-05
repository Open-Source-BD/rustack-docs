"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { docHref, nav } from "@/lib/nav";
import type { Level, Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";

const dot: Record<Level, string> = {
  beginner: "bg-tertiary",
  intermediate: "bg-secondary",
  advanced: "bg-primary",
};

/** Section list with the current page marked by aria-current (not color alone). */
export function Sidebar({ locale, onNavigate }: { locale: Locale; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Docs" className="flex flex-col gap-6 pb-10">
      {nav.map((section) => (
        <div key={section.id} className="flex flex-col gap-1">
          <h2 className={cn("px-3 pb-1 text-label-medium font-semibold tracking-wide text-on-surface-variant", locale === "en" && "uppercase")}>
            {section.title[locale]}
          </h2>
          <ul className="flex flex-col gap-0.5">
            {section.items.map((item) => {
              const href = docHref(locale, item.slug);
              const current = pathname === href || pathname === href.slice(0, -1);
              return (
                <li key={item.slug}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "state-layer focus-ring flex items-center gap-2.5 rounded-pill px-3 py-1.5 text-body-medium [--ex-control-height:2.25rem]",
                      "transition-[background-color,color] spring-effects-fast",
                      current
                        ? "bg-secondary-container font-medium text-on-secondary-container"
                        : "text-on-surface-variant hover:text-on-surface",
                    )}
                  >
                    <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-shape-full", dot[item.level])} />
                    <span className="min-w-0 truncate">{item.title[locale]}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
