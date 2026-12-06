import { allSlugs, getDoc } from "@/lib/content";
import { t } from "@/lib/i18n";
import { ogCard } from "@/lib/og";
import { findPage } from "@/lib/nav";
import { isLocale, locales, type Locale } from "@/lib/site";

export const dynamicParams = false;

const SITE = "site";

/** Doc card file name: slug with "/" encoded as "--". "site" is reserved for the site card. */
function encode(slug: string) {
  if (slug.includes("--") || slug === SITE) throw new Error(`OG card name collision for doc slug "${slug}"`);
  return `${slug.replaceAll("/", "--")}.png`;
}

export function generateStaticParams() {
  return locales.flatMap((lang) => [SITE, ...allSlugs().map(encode).map((n) => n.slice(0, -4))].map((n) => ({ lang, name: `${n}.png` })));
}

export async function GET(_req: Request, { params }: { params: Promise<{ lang: string; name: string }> }) {
  const { lang, name } = await params;
  const locale: Locale = isLocale(lang) ? lang : "en";
  const slug = name.replace(/\.png$/, "").replaceAll("--", "/");
  // English text for both locales: Satori cannot shape Bengali (see lib/og.tsx).
  if (slug === SITE) {
    return ogCard({ title: "Build fast, safe backends in Rust.", eyebrow: "Rust · Axum · SeaORM · PostgreSQL", locale });
  }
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
