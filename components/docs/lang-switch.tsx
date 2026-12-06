"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TranslateIcon } from "@phosphor-icons/react/ssr";

import { localeNames, type Locale } from "@/lib/site";

/** With two locales, a single link to "the same page in the other language" is the simplest control. */
export function LangSwitch({ locale, label }: { locale: Locale; label: string }) {
  const pathname = usePathname() ?? `/${locale}/`;
  const other: Locale = locale === "en" ? "bn" : "en";
  const href = pathname.replace(new RegExp(`^/${locale}(?=/|$)`), `/${other}`);
  return (
    <Link
      href={href}
      hrefLang={other}
      lang={other}
      aria-label={`${label}: ${localeNames[other]}`}
      className="state-layer focus-ring flex h-10 items-center gap-1.5 rounded-pill px-3 text-label-large text-on-surface-variant [--ex-control-height:2.5rem]"
    >
      <TranslateIcon aria-hidden="true" className="size-5" />
      <span className="hidden sm:inline">{localeNames[other]}</span>
    </Link>
  );
}
