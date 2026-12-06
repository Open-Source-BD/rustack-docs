import { ogCard, ogContentType, ogSize } from "@/lib/og";
import { isLocale, locales, site, type Locale } from "@/lib/site";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = site.name;

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export default async function Image({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const locale: Locale = isLocale(lang) ? lang : "en";
  // English for both locales: Satori cannot shape Bengali (see lib/og.tsx).
  return ogCard({ title: "Build fast, safe backends in Rust.", eyebrow: "Rust · Axum · SeaORM · PostgreSQL", locale });
}
