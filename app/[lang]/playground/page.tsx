import type { Metadata } from "next";

import { Header } from "@/components/docs/header";
import { Playground } from "@/components/playground/playground";
import { highlight } from "@/lib/highlight";
import { t } from "@/lib/i18n";
import { categories, examples } from "@/lib/playground/examples";
import { panelPrefsScript } from "@/lib/playground/workbench";
import { SEED_SQL } from "@/lib/playground/seed";
import { pageMetadata } from "@/lib/seo";
import { isLocale, type Locale } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/[lang]/playground">): Promise<Metadata> {
  const { lang } = await params;
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  const d = t(locale).pg;
  return pageMetadata({
    locale,
    title: d.title,
    description: d.lead,
    pathFor: (l) => `/${l}/playground/`,
    type: "website",
  });
}

export default async function PlaygroundPage({ params }: PageProps<"/[lang]/playground">) {
  const { lang } = await params;
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  // SeaORM code is highlighted at build time; only the SQL editor runs in the browser.
  const views = await Promise.all(examples.map(async (e) => ({ ...e, seaormHtml: await highlight(e.seaorm, "rust") })));

  return (
    <>
      <Header locale={locale} showMenu={false} />
      {/* Stored panel open/closed choices, applied before first paint (the layout's CSS reads them). */}
      <script dangerouslySetInnerHTML={{ __html: panelPrefsScript() }} />
      <Playground locale={locale} dict={t(locale)} examples={views} categories={categories} seed={SEED_SQL} />
    </>
  );
}
