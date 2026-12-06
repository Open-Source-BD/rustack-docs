import type { Metadata } from "next";

import { Header } from "@/components/docs/header";
import { DesignerLoader } from "@/components/schema-designer/designer-loader";
import { t } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";
import { isLocale, type Locale } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/[lang]/schema-designer">): Promise<Metadata> {
  const { lang } = await params;
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  const d = t(locale).sd;
  return pageMetadata({
    locale,
    title: d.title,
    description: d.lead,
    pathFor: (l) => `/${l}/schema-designer/`,
    type: "website",
  });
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
