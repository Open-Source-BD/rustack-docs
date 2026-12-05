import Link from "next/link";
import { GithubLogoIcon } from "@phosphor-icons/react/ssr";

import { IconButton } from "@/components/expressive/icon-button";
import { TooltipProvider } from "@/components/expressive/tooltip";
import { t } from "@/lib/i18n";
import { site, type Locale } from "@/lib/site";
import { LangSwitch } from "./lang-switch";
import { Logo } from "./logo";
import { MobileNav } from "./mobile-nav";
import { Search } from "./search";
import { ThemeToggle } from "./theme-toggle";

export function Header({ locale, showMenu = true }: { locale: Locale; showMenu?: boolean }) {
  const d = t(locale);
  return (
    <TooltipProvider>
      <header className="sticky top-0 z-40 border-b border-outline-variant/60 bg-surface/85 backdrop-blur-md supports-[not(backdrop-filter:blur(1px))]:bg-surface">
        <div className="mx-auto flex h-16 max-w-[96rem] items-center gap-2 px-3 sm:px-6">
          {showMenu && <MobileNav locale={locale} labels={{ open: d.menu, close: d.closeMenu, title: d.docs }} />}
          <Link
            href={`/${locale}/`}
            className="focus-ring flex items-center gap-2.5 rounded-shape-small pe-2 text-title-medium font-semibold text-on-surface"
          >
            <Logo />
            <span>
              {site.shortName}
              <span className="ms-1.5 font-normal text-on-surface-variant">{d.docs}</span>
            </span>
          </Link>
          <nav aria-label="Primary" className="ms-4 hidden items-center gap-1 lg:flex">
            <Link href={`/${locale}/docs/introduction/`} className="state-layer focus-ring rounded-pill px-3 py-2 text-label-large text-on-surface-variant hover:text-on-surface [--ex-control-height:2.5rem]">
              {d.docs}
            </Link>
            <Link href={`/${locale}/docs/tutorial/setup/`} className="state-layer focus-ring rounded-pill px-3 py-2 text-label-large text-on-surface-variant hover:text-on-surface [--ex-control-height:2.5rem]">
              {locale === "bn" ? "টিউটোরিয়াল" : "Tutorial"}
            </Link>
            <Link href={`/${locale}/playground/`} className="state-layer focus-ring rounded-pill px-3 py-2 text-label-large text-on-surface-variant hover:text-on-surface [--ex-control-height:2.5rem]">
              {d.playground}
            </Link>
            <Link href={`/${locale}/schema-designer/`} className="state-layer focus-ring rounded-pill px-3 py-2 text-label-large text-on-surface-variant hover:text-on-surface [--ex-control-height:2.5rem]">
              {d.schemaDesigner}
            </Link>
            <Link href={`/${locale}/docs/reference/cheatsheet/`} className="state-layer focus-ring rounded-pill px-3 py-2 text-label-large text-on-surface-variant hover:text-on-surface [--ex-control-height:2.5rem]">
              {locale === "bn" ? "রেফারেন্স" : "Reference"}
            </Link>
          </nav>
          <div className="ms-auto flex items-center gap-1">
            <Search labels={{ search: d.search, placeholder: d.searchPlaceholder, hint: d.searchHint, noResults: d.noResults }} />
            <LangSwitch locale={locale} label={d.language} />
            <ThemeToggle labels={{ toLight: d.themeToLight, toDark: d.themeToDark }} />
            <IconButton aria-label="GitHub" render={<a href={site.repo} rel="noreferrer" />} nativeButton={false} className="hidden sm:inline-flex">
              <GithubLogoIcon />
            </IconButton>
          </div>
        </div>
      </header>
    </TooltipProvider>
  );
}
