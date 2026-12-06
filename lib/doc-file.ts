type Locale = "en" | "bn";

/** Locate the MDX file for a page; missing translations fall back to English. */
export function resolveDocFile(
  root: string,
  locale: Locale,
  slug: string,
  exists: (file: string) => boolean,
): { file: string; sourceLocale: Locale } | null {
  for (const sourceLocale of [locale, "en"] as const) {
    const file = `${root}/${sourceLocale}/${slug}.mdx`;
    if (exists(file)) return { file, sourceLocale };
  }
  return null;
}
