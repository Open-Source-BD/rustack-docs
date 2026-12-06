import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRightIcon,
  DatabaseIcon,
  GearSixIcon,
  LightningIcon,
  PlayIcon,
  ShieldCheckIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react/ssr";

import { Button } from "@/components/expressive/button";
import { CodeBlock } from "@/components/expressive/code-block";
import { Footer } from "@/components/docs/footer";
import { Header } from "@/components/docs/header";
import { LevelBadge } from "@/components/docs/level-badge";
import { JsonLd } from "@/components/seo/json-ld";
import { highlight } from "@/lib/highlight";
import { t } from "@/lib/i18n";
import { docHref, findPage, learningPaths } from "@/lib/nav";
import { absoluteUrl, pageMetadata } from "@/lib/seo";
import { isLocale, site, type Level, type Locale } from "@/lib/site";

const copy = {
  en: {
    eyebrow: "Rust · Axum · SeaORM · PostgreSQL",
    title: "Build fast, safe backends in Rust.",
    lead: "A complete, opinionated guide from your first `cargo new` to a production API: routing, database, auth, testing and deployment, explained for every level.",
    primary: "Start learning",
    secondary: "Jump to the tutorial",
    pathsTitle: "Pick your path",
    pathsLead: "Every page is tagged with a level. Follow a path in order, or jump straight to what you need.",
    paths: {
      beginner: { title: "New to Rust backends", body: "Install the toolchain, learn the Rust you actually need, and build your first API with a database." },
      intermediate: { title: "Shipping real features", body: "Auth, validation, error handling, relations and tests: the patterns every production API needs." },
      advanced: { title: "Running in production", body: "Middleware, query performance, deployment, observability and a security checklist." },
    } as Record<Level, { title: string; body: string }>,
    stackTitle: "The stack",
    stack: [
      { name: "Rust", body: "Memory safety without a garbage collector. Bugs that crash other servers don't compile here." },
      { name: "Axum", body: "An ergonomic web framework from the Tokio team, built on Tower and Hyper." },
      { name: "SeaORM", body: "An async, dynamic ORM with migrations, relations and an entity-first workflow." },
      { name: "PostgreSQL", body: "The reliable, feature-rich relational database that scales with you." },
    ],
    buildTitle: "What you'll build",
    buildLead: "The tutorial builds a Blog API with users, JWT auth and posts. All code on this site compiles and is tested against the versions below.",
    features: ["Typed routes & extractors", "Migrations & entities", "Argon2 + JWT auth", "Integration tests", "Docker & systemd deploy", "Structured logging"],
    comingFrom: "Coming from Node.js?",
    comingFromBody: "If you know NestJS, Express, Prisma or TypeORM, the concepts map closely. See the comparison table in the introduction.",
  },
  bn: {
    eyebrow: "Rust · Axum · SeaORM · PostgreSQL",
    title: "Rust দিয়ে দ্রুত ও নিরাপদ ব্যাকএন্ড বানান।",
    lead: "প্রথম `cargo new` থেকে প্রোডাকশন API পর্যন্ত একটি পূর্ণাঙ্গ গাইড: রাউটিং, ডাটাবেস, অথেনটিকেশন, টেস্টিং ও ডিপ্লয়মেন্ট — সব লেভেলের জন্য সহজ করে বোঝানো।",
    primary: "শেখা শুরু করুন",
    secondary: "সরাসরি টিউটোরিয়ালে যান",
    pathsTitle: "আপনার পথ বেছে নিন",
    pathsLead: "প্রতিটি পেজে লেভেল ট্যাগ করা আছে। ক্রম অনুযায়ী পড়ুন, অথবা যা দরকার সেখানে সরাসরি চলে যান।",
    paths: {
      beginner: { title: "Rust ব্যাকএন্ডে নতুন", body: "টুলচেইন ইনস্টল করুন, প্রয়োজনীয় Rust শিখুন, আর ডাটাবেসসহ প্রথম API বানান।" },
      intermediate: { title: "রিয়েল ফিচার বানাচ্ছেন", body: "Auth, ভ্যালিডেশন, এরর হ্যান্ডলিং, রিলেশন ও টেস্ট — প্রতিটি প্রোডাকশন API-এর জরুরি প্যাটার্ন।" },
      advanced: { title: "প্রোডাকশনে চালাচ্ছেন", body: "মিডলওয়্যার, কুয়েরি পারফরম্যান্স, ডিপ্লয়মেন্ট, অবজার্ভেবিলিটি ও সিকিউরিটি চেকলিস্ট।" },
    } as Record<Level, { title: string; body: string }>,
    stackTitle: "স্ট্যাক",
    stack: [
      { name: "Rust", body: "গারবেজ কালেক্টর ছাড়াই মেমরি সেফটি। যে বাগে অন্য সার্ভার ক্র্যাশ করে, এখানে তা কম্পাইলই হয় না।" },
      { name: "Axum", body: "Tokio টিমের তৈরি সহজে ব্যবহারযোগ্য ওয়েব ফ্রেমওয়ার্ক, Tower ও Hyper-এর উপর বানানো।" },
      { name: "SeaORM", body: "মাইগ্রেশন, রিলেশন ও entity-first workflow সহ async, ডাইনামিক ORM।" },
      { name: "PostgreSQL", body: "নির্ভরযোগ্য, ফিচারসমৃদ্ধ রিলেশনাল ডাটাবেস যা আপনার সাথে স্কেল করে।" },
    ],
    buildTitle: "আপনি যা বানাবেন",
    buildLead: "টিউটোরিয়ালে users, JWT auth ও posts সহ একটি Blog API বানানো হবে। এই সাইটের সব কোড নিচের ভার্সনগুলোর সাথে কম্পাইল ও টেস্ট করা।",
    features: ["টাইপড রাউট ও এক্সট্র্যাক্টর", "মাইগ্রেশন ও entity", "Argon2 + JWT auth", "ইন্টিগ্রেশন টেস্ট", "Docker ও systemd ডিপ্লয়", "স্ট্রাকচার্ড লগিং"],
    comingFrom: "Node.js থেকে আসছেন?",
    comingFromBody: "NestJS, Express, Prisma বা TypeORM জানলে ধারণাগুলো প্রায় একই রকম। পরিচিতি পেজে তুলনামূলক টেবিল দেখুন।",
  },
} as const;

const stackIcons = [ShieldCheckIcon, LightningIcon, TreeStructureIcon, DatabaseIcon];

const sample = `use axum::{Router, routing::get, Json};
use serde_json::{json, Value};
use tokio::net::TcpListener;

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok" }))
}

#[tokio::main]
async fn main() {
    let app = Router::new().route("/health", get(health));
    let listener = TcpListener::bind("0.0.0.0:3000").await.unwrap();
    axum::serve(listener, app).await.unwrap();
}`;

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  const c = copy[isLocale(lang) ? lang : "en"];
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  return pageMetadata({
    locale,
    title: `${site.name} — ${c.eyebrow}`,
    absoluteTitle: true,
    description: c.lead.replace(/`/g, ""),
    pathFor: (l) => `/${l}/`,
    type: "website",
  });
}

function inlineCode(text: string) {
  return text.split(/(`[^`]+`)/).map((part, i) =>
    part.startsWith("`") ? (
      <code key={i} className="rounded-shape-extra-small bg-surface-container-high px-1.5 font-mono text-[0.9em] text-on-surface">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  const locale = (isLocale(lang) ? lang : "en") as Locale;
  const c = copy[locale];
  const d = t(locale);
  const html = await highlight(sample, "rust");

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: site.name,
          url: absoluteUrl(`/${locale}/`),
          inLanguage: locale,
          description: c.lead.replace(/`/g, ""),
        }}
      />
      <Header locale={locale} showMenu={false} />
      <main id="main" tabIndex={-1} className="outline-none">
        {/* Hero */}
        <section className="mx-auto grid max-w-[80rem] items-center gap-12 px-6 pt-16 pb-20 lg:grid-cols-[1.1fr_1fr] lg:pt-24">
          <div className="flex flex-col items-start gap-6">
            <p className="rounded-pill bg-primary-container px-3 py-1 font-mono text-label-medium text-on-primary-container [--ex-control-height:1.75rem]">
              {c.eyebrow}
            </p>
            <h1 className="text-display-medium font-semibold tracking-tight text-balance text-on-surface sm:text-display-large">
              {c.title}
            </h1>
            <p className="max-w-xl text-title-large font-normal text-pretty text-on-surface-variant">{inlineCode(c.lead)}</p>
            <div className="flex flex-wrap gap-3">
              <Button size="md" render={<Link href={docHref(locale, "introduction")} />} nativeButton={false} icon={<ArrowRightIcon />}>
                {c.primary}
              </Button>
              <Button size="md" variant="tonal" render={<Link href={docHref(locale, "tutorial/setup")} />} nativeButton={false}>
                {c.secondary}
              </Button>
              <Button size="md" variant="text" render={<Link href={`/${locale}/playground/`} />} nativeButton={false} icon={<PlayIcon weight="fill" />}>
                {d.pg.title}
              </Button>
            </div>
          </div>
          <CodeBlock className="bg-surface-container-lowest ring-1 ring-outline-variant" code={sample} html={html} title="src/main.rs" language="rust" labels={{ copy: d.copy, copied: d.copied }} />
        </section>

        {/* Learning paths */}
        <section aria-labelledby="paths" className="bg-surface-container-low py-20">
          <div className="mx-auto max-w-[80rem] px-6">
            <h2 id="paths" className="text-headline-large font-semibold text-on-surface">{c.pathsTitle}</h2>
            <p className="mt-3 max-w-2xl text-body-large text-on-surface-variant">{c.pathsLead}</p>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {/* Subgrid lines up badge, title, text and list across the three cards. */}
              {learningPaths.map((path) => (
                <div key={path.level} className="grid gap-4 rounded-shape-extra-large bg-surface p-6 md:row-span-4 md:grid-rows-subgrid">
                  <LevelBadge level={path.level} locale={locale} className="self-start justify-self-start" />
                  <h3 className="text-title-large font-semibold text-on-surface">{c.paths[path.level].title}</h3>
                  <p className="text-body-medium text-on-surface-variant">{c.paths[path.level].body}</p>
                  <ol className="flex flex-col gap-1 self-start border-t border-outline-variant/60 pt-4">
                    {path.slugs.map((slug, i) => {
                      const page = findPage(slug);
                      if (!page) return null;
                      return (
                        <li key={slug}>
                          <Link
                            href={docHref(locale, slug)}
                            className="state-layer focus-ring flex items-center gap-3 rounded-shape-small px-2 py-1.5 text-body-medium text-on-surface"
                          >
                            <span aria-hidden="true" className="w-5 font-mono text-label-small text-on-surface-variant">
                              {String(i + 1).padStart(2, "0")}
                            </span>
                            {page.title[locale].replace(/^[\d১-৯]+\.\s*/, "")}
                          </Link>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Stack */}
        <section aria-labelledby="stack" className="mx-auto max-w-[80rem] px-6 py-20">
          <h2 id="stack" className="text-headline-large font-semibold text-on-surface">{c.stackTitle}</h2>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {c.stack.map((item, i) => {
              const Icon = stackIcons[i]!;
              return (
                <li key={item.name} className="flex flex-col gap-3 rounded-shape-large border border-outline-variant p-6">
                  <span className="flex size-11 items-center justify-center rounded-shape-medium bg-secondary-container text-on-secondary-container">
                    <Icon aria-hidden="true" className="size-6" weight="duotone" />
                  </span>
                  <h3 className="text-title-large font-semibold text-on-surface">{item.name}</h3>
                  <p className="text-body-medium text-on-surface-variant">{item.body}</p>
                </li>
              );
            })}
          </ul>
        </section>

        {/* What you'll build */}
        <section aria-labelledby="build" className="mx-auto max-w-[80rem] px-6 pb-24">
          <div className="grid gap-10 rounded-shape-extra-large bg-primary-container p-8 text-on-primary-container sm:p-12 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <h2 id="build" className="text-headline-large font-semibold">{c.buildTitle}</h2>
              <p className="text-body-large">{c.buildLead}</p>
              <p className="font-mono text-label-large">
                Rust {site.versions.rust} · edition {site.versions.edition} · Axum {site.versions.axum} · SeaORM {site.versions.seaOrm}
              </p>
            </div>
            <ul className="grid content-start gap-3 sm:grid-cols-2">
              {c.features.map((f) => (
                <li key={f} className="flex items-center gap-3 rounded-shape-medium bg-surface/50 px-4 py-3 text-title-small">
                  <GearSixIcon aria-hidden="true" className="size-5 shrink-0" />
                  {f}
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2 border-t border-on-primary-container/20 pt-6 lg:col-span-2">
              <h3 className="text-title-large font-semibold">{c.comingFrom}</h3>
              <p className="text-body-large">
                {c.comingFromBody}{" "}
                <Link href={`${docHref(locale, "introduction")}${locale === "en" ? "#coming-from-nodejs" : ""}`} className="focus-ring rounded-shape-extra-small font-medium underline underline-offset-4">
                  {d.docs} →
                </Link>
              </p>
            </div>
          </div>
        </section>
      </main>
      <Footer locale={locale} />
    </>
  );
}
