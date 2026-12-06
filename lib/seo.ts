import type { Metadata } from "next";

import { locales, site, type Locale } from "@/lib/site";

const ogLocale: Record<Locale, string> = { en: "en_US", bn: "bn_BD" };

/** Absolute URL for a site path (keeps any trailing slash). */
export function absoluteUrl(path: string): string {
  return `${site.url}${path}`;
}

/** Canonical for `locale`, plus hreflang alternates for every locale and x-default (English). */
export function localeAlternates(pathFor: (l: Locale) => string, locale: Locale): Metadata["alternates"] {
  return {
    canonical: pathFor(locale),
    languages: { ...Object.fromEntries(locales.map((l) => [l, pathFor(l)])), "x-default": pathFor("en") },
  };
}

/**
 * Shared page metadata: canonical/hreflang, Open Graph, Twitter and (on non-indexable builds) noindex.
 * Pass `absoluteTitle` to skip the "%s · site" title template.
 */
export function pageMetadata(opts: {
  locale: Locale;
  title?: string;
  absoluteTitle?: boolean;
  description: string;
  pathFor: (l: Locale) => string;
  type: "website" | "article";
  /** Site-relative path of a card image. Defaults to the locale's site card (`app/[lang]/og/[name]`, site.png); set explicitly because a page-level `openGraph` replaces inherited file-based images. */
  image?: string;
}): Metadata {
  const { locale, title, absoluteTitle, description, pathFor, type } = opts;
  const image = opts.image ?? `/${locale}/og/site.png`;
  const ogTitle = title === undefined ? site.name : absoluteTitle ? title : `${title} · ${site.name}`;
  return {
    ...(title === undefined ? {} : { title: absoluteTitle ? { absolute: title } : title }),
    description,
    alternates: localeAlternates(pathFor, locale),
    openGraph: {
      siteName: site.name,
      locale: ogLocale[locale],
      alternateLocale: locales.filter((l) => l !== locale).map((l) => ogLocale[l]),
      url: absoluteUrl(pathFor(locale)),
      type,
      title: ogTitle,
      description,
      images: [absoluteUrl(image)],
    },
    twitter: { card: "summary_large_image", images: [absoluteUrl(image)] },
    ...(site.indexable ? {} : { robots: { index: false, follow: false } }),
  };
}
