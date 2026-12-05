import { Header } from "@/components/docs/header";
import { Footer } from "@/components/docs/footer";
import { Sidebar } from "@/components/docs/sidebar";
import { isLocale, type Locale } from "@/lib/site";

export default async function DocsLayout({ children, params }: LayoutProps<"/[lang]/docs">) {
  const { lang } = await params;
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  return (
    <>
      <Header locale={locale} />
      <div className="mx-auto grid max-w-[96rem] lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-e border-outline-variant/60 px-3 py-8 lg:block">
          <Sidebar locale={locale} />
        </aside>
        {children}
      </div>
      <Footer locale={locale} />
    </>
  );
}
