import type { Metadata } from "next";

import { Header } from "@/components/docs/header";
import { Playground } from "@/components/playground/playground";
import { highlight } from "@/lib/highlight";
import { t } from "@/lib/i18n";
import { categories, examples } from "@/lib/playground/examples";
import { SEED_SQL } from "@/lib/playground/seed";
import { isLocale, locales, type Locale } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/[lang]/playground">): Promise<Metadata> {
  const { lang } = await params;
  const d = t(isLocale(lang) ? lang : "en").pg;
  return {
    title: d.title,
    description: d.lead,
    alternates: { languages: Object.fromEntries(locales.map((l) => [l, `/${l}/playground/`])) },
  };
}

export default async function PlaygroundPage({ params }: PageProps<"/[lang]/playground">) {
  const { lang } = await params;
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  // SeaORM code is highlighted at build time; only the SQL editor runs in the browser.
  const views = await Promise.all(examples.map(async (e) => ({ ...e, seaormHtml: await highlight(e.seaorm, "rust") })));

  return (
    <>
      <Header locale={locale} showMenu={false} />
      <Playground locale={locale} dict={t(locale)} examples={views} categories={categories} seed={SEED_SQL} />
    </>
  );
}
