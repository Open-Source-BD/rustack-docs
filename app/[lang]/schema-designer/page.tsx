import type { Metadata } from "next";

import { Header } from "@/components/docs/header";
import { DesignerLoader } from "@/components/schema-designer/designer-loader";
import { t } from "@/lib/i18n";
import { isLocale, locales, type Locale } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/[lang]/schema-designer">): Promise<Metadata> {
  const { lang } = await params;
  const d = t(isLocale(lang) ? lang : "en").sd;
  return {
    title: d.title,
    description: d.lead,
    alternates: { languages: Object.fromEntries(locales.map((l) => [l, `/${l}/schema-designer/`])) },
  };
}

export default async function SchemaDesignerPage({ params }: PageProps<"/[lang]/schema-designer">) {
  const { lang } = await params;
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  return (
    <>
      <Header locale={locale} showMenu={false} />
      <main id="main" tabIndex={-1} className="outline-none">
        <DesignerLoader locale={locale} dict={t(locale)} />
      </main>
    </>
  );
}
