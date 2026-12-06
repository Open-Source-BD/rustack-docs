import { allSlugs, getDoc } from "@/lib/content";
import { t } from "@/lib/i18n";
import { ogCard } from "@/lib/og";
import { findPage } from "@/lib/nav";
import { isLocale, locales, type Locale } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return locales.flatMap((lang) => allSlugs().map((slug) => ({ lang, name: `${slug.replaceAll("/", "--")}.png` })));
}

export async function GET(_req: Request, { params }: { params: Promise<{ lang: string; name: string }> }) {
  const { lang, name } = await params;
  const locale: Locale = isLocale(lang) ? lang : "en";
  const slug = name.replace(/\.png$/, "").replaceAll("--", "/");
  // English text for both locales: Satori cannot shape Bengali (see lib/og.tsx).
  const doc = getDoc("en", slug);
  const page = findPage(slug);
  if (!doc || !page) return new Response("Not found", { status: 404 });
  const level = doc.frontmatter.level ?? page.level;
  return ogCard({
    title: doc.frontmatter.title,
    eyebrow: `${page.section.title.en} · ${t("en").levels[level]}`,
    locale,
  });
}
