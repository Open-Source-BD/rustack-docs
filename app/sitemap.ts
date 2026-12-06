import type { MetadataRoute } from "next";

import { allSlugs, getDoc } from "@/lib/content";
import { docHref } from "@/lib/nav";
import { absoluteUrl } from "@/lib/seo";
import { locales, type Locale } from "@/lib/site";

type Entry = { path: (l: Locale) => string; slug?: string };

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const entries: Entry[] = [
    { path: (l) => `/${l}/` },
    { path: (l) => `/${l}/playground/` },
    { path: (l) => `/${l}/schema-designer/` },
    ...allSlugs().map((slug) => ({ slug, path: (l: Locale) => docHref(l, slug) })),
  ];

  return entries.flatMap(({ path, slug }) =>
    locales.map((locale) => {
      // getDoc reads the date from the source file, so Bangla fallbacks get the English date.
      const lastModified = slug ? getDoc(locale, slug)?.modifiedAt : undefined;
      return {
        url: absoluteUrl(path(locale)),
        ...(lastModified ? { lastModified } : {}),
        alternates: {
          languages: {
            ...Object.fromEntries(locales.map((l) => [l, absoluteUrl(path(l))])),
            "x-default": absoluteUrl(path("en")),
          },
        },
      };
    }),
  );
}
