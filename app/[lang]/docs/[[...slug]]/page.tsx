import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeftIcon, ArrowRightIcon, ClockIcon, PencilSimpleIcon } from "@phosphor-icons/react/ssr";

import { Breadcrumb, BreadcrumbItem } from "@/components/expressive/breadcrumb";
import { Alert } from "@/components/expressive/alert";
import { LevelBadge } from "@/components/docs/level-badge";
import { Toc } from "@/components/docs/toc";
import { JsonLd } from "@/components/seo/json-ld";
import { allSlugs, getDoc } from "@/lib/content";
import { t } from "@/lib/i18n";
import { renderMdx } from "@/lib/mdx";
import { extractToc } from "@/lib/toc";
import { absoluteUrl, pageMetadata } from "@/lib/seo";
import { docHref, findPage, neighbours } from "@/lib/nav";
import { isLocale, locales, site, type Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";

export const dynamicParams = false;

const proficiency = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Expert" } as const;

export function generateStaticParams() {
  return locales.flatMap((lang) => [
    { lang, slug: [] as string[] },
    ...allSlugs().map((slug) => ({ lang, slug: slug.split("/") })),
  ]);
}

async function resolve(params: PageProps<"/[lang]/docs/[[...slug]]">["params"]) {
  const { lang, slug } = await params;
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  return { locale, slug: (slug ?? []).join("/") };
}

export async function generateMetadata({ params }: PageProps<"/[lang]/docs/[[...slug]]">): Promise<Metadata> {
  const { locale, slug } = await resolve(params);
  if (!slug) return { robots: { index: false, follow: true } }; // JS-only redirect stub
  const doc = getDoc(locale, slug);
  if (!doc) return {};
  return pageMetadata({
    locale,
    title: doc.frontmatter.title,
    description: doc.frontmatter.description,
    pathFor: (l) => docHref(l, slug),
    type: "article",
    image: `/${locale}/og/${slug.replaceAll("/", "--")}.png`,
  });
}

export default async function DocPage({ params }: PageProps<"/[lang]/docs/[[...slug]]">) {
  const { locale, slug } = await resolve(params);
  if (!slug) redirect(docHref(locale, "introduction"));

  const doc = getDoc(locale, slug);
  const page = findPage(slug);
  if (!doc || !page) notFound();

  const d = t(locale);
  const { prev, next } = neighbours(slug);
  const content = await renderMdx(doc.body, locale);
  const level = doc.frontmatter.level ?? page.level;
  const sectionSlug = page.section.items[0]!.slug;
  const url = absoluteUrl(docHref(locale, slug));
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: doc.frontmatter.title,
      description: doc.frontmatter.description,
      inLanguage: locale,
      url,
      mainEntityOfPage: url,
      proficiencyLevel: proficiency[level],
      ...(doc.modifiedAt ? { dateModified: doc.modifiedAt } : {}),
      isPartOf: { "@type": "WebSite", name: site.name, url: absoluteUrl(`/${locale}/`) },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { name: d.home, path: `/${locale}/` },
        { name: page.section.title[locale], path: docHref(locale, sectionSlug) },
        { name: page.title[locale], path: docHref(locale, slug) },
      ].map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: absoluteUrl(c.path) })),
    },
  ];

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_15rem]">
      <JsonLd data={jsonLd} />
      <main id="main" tabIndex={-1} className="min-w-0 px-5 pt-8 pb-24 outline-none sm:px-10 lg:px-14">
        <article
          className="mx-auto max-w-3xl"
          data-pagefind-body=""
          data-pagefind-filter={`level:${d.levels[level]}`}
          data-pagefind-meta={`section:${page.section.title[locale]}`}
        >
          <header className="flex flex-col gap-4 pb-6" data-pagefind-ignore="">
            <Breadcrumb>
              <BreadcrumbItem render={<Link href={`/${locale}/`} />}>{d.home}</BreadcrumbItem>
              <BreadcrumbItem render={<Link href={docHref(locale, page.section.items[0]!.slug)} />}>
                {page.section.title[locale]}
              </BreadcrumbItem>
              <BreadcrumbItem current>{page.title[locale]}</BreadcrumbItem>
            </Breadcrumb>
          </header>

          {/* Title is indexed by Pagefind; meta row isn't. */}
          <h1 className="text-display-small font-semibold tracking-tight text-balance text-on-surface">
            {doc.frontmatter.title}
          </h1>
          <p className="mt-4 text-title-large font-normal text-pretty text-on-surface-variant">{doc.frontmatter.description}</p>

          <div className="mt-6 flex flex-wrap items-center gap-3 border-b border-outline-variant/60 pb-6 text-label-large text-on-surface-variant" data-pagefind-ignore="">
            <LevelBadge level={level} locale={locale} />
            <span className="inline-flex items-center gap-1.5">
              <ClockIcon aria-hidden="true" className="size-4" />
              {new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en").format(doc.readingMinutes)} {d.readingTime}
            </span>
          </div>

          {doc.sourceLocale !== locale && (
            <Alert type="info" role="note" className="mt-6" data-pagefind-ignore="">
              {d.notTranslated}
            </Alert>
          )}

          {doc.frontmatter.prerequisites?.length ? (
            <aside aria-label={d.prerequisites} className="mt-6 rounded-shape-large bg-surface-container-low p-5" data-pagefind-ignore="">
              <p className="text-title-small text-on-surface">{d.prerequisites}</p>
              <ul className="mt-2 list-disc space-y-1 ps-5 text-body-medium text-on-surface-variant marker:text-primary">
                {doc.frontmatter.prerequisites.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </aside>
          ) : null}

          <div id="doc-body" lang={doc.sourceLocale} className="mt-2 [&>h2:first-child]:mt-8 [&>h2:first-child]:border-t-0 [&>h2:first-child]:pt-0">
            {content}
          </div>

          <footer className="mt-16 flex flex-col gap-8" data-pagefind-ignore="">
            <a
              href={`${site.editBase}/${doc.sourceLocale}/${slug}.mdx`}
              rel="noreferrer"
              className="focus-ring inline-flex items-center gap-2 self-start rounded-shape-extra-small text-label-large text-primary"
            >
              <PencilSimpleIcon aria-hidden="true" className="size-4" />
              {d.editPage}
            </a>
            <nav aria-label="Pagination" className="grid gap-3 sm:grid-cols-2">
              {prev && <PageLink href={docHref(locale, prev.slug)} label={d.previous} title={prev.title[locale]} dir="prev" />}
              {next && <PageLink href={docHref(locale, next.slug)} label={d.next} title={next.title[locale]} dir="next" />}
            </nav>
          </footer>
        </article>
      </main>

      <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] overflow-y-auto py-10 pe-6 xl:block">
        <Toc items={extractToc(doc.body)} title={d.onThisPage} backToTop={d.backToTop} />
      </aside>
    </div>
  );
}

function PageLink({ href, label, title, dir }: { href: string; label: string; title: string; dir: "prev" | "next" }) {
  const isNext = dir === "next";
  return (
    <Link
      href={href}
      rel={dir}
      className={cn(
        "state-layer focus-ring flex flex-col gap-1 rounded-shape-large border border-outline-variant p-4 transition-[border-radius] spring-spatial-fast active:rounded-shape-medium",
        isNext ? "sm:col-start-2 sm:items-end sm:text-end" : "",
      )}
    >
      <span className="inline-flex items-center gap-1 text-label-medium text-on-surface-variant">
        {!isNext && <ArrowLeftIcon aria-hidden="true" className="size-4" />}
        {label}
        {isNext && <ArrowRightIcon aria-hidden="true" className="size-4" />}
      </span>
      <span className="text-title-medium text-primary">{title}</span>
    </Link>
  );
}
