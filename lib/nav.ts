import type { Level, Locale } from "./site";

/**
 * The single source of truth for the sidebar, page order (prev/next),
 * breadcrumbs and learning paths. A page exists when its slug is listed here
 * AND a file exists at content/<locale>/<slug>.mdx.
 */
export interface NavItem {
  slug: string;
  title: Record<Locale, string>;
  level: Level;
}

export interface NavSection {
  id: string;
  title: Record<Locale, string>;
  items: NavItem[];
}

export const nav: NavSection[] = [
  {
    id: "getting-started",
    title: { en: "Getting Started", bn: "শুরু করা" },
    items: [
      { slug: "introduction", title: { en: "Introduction", bn: "পরিচিতি" }, level: "beginner" },
      { slug: "installation", title: { en: "Installation", bn: "ইনস্টলেশন" }, level: "beginner" },
      { slug: "quickstart", title: { en: "Quickstart", bn: "কুইকস্টার্ট" }, level: "beginner" },
      { slug: "project-structure", title: { en: "Project Structure", bn: "প্রজেক্ট স্ট্রাকচার" }, level: "beginner" },
    ],
  },
  {
    id: "rust-essentials",
    title: { en: "Rust Essentials", bn: "Rust-এর মূল বিষয়" },
    items: [
      { slug: "rust/rust-for-backend", title: { en: "Rust for Backend Devs", bn: "ব্যাকএন্ডের জন্য Rust" }, level: "beginner" },
      { slug: "rust/async-tokio", title: { en: "Async & Tokio", bn: "Async ও Tokio" }, level: "beginner" },
    ],
  },
  {
    id: "tutorial",
    title: { en: "Tutorial: Blog API", bn: "টিউটোরিয়াল: Blog API" },
    items: [
      { slug: "tutorial/setup", title: { en: "1. Setup & Database", bn: "১. সেটআপ ও ডাটাবেস" }, level: "beginner" },
      { slug: "tutorial/crud", title: { en: "2. Entities & CRUD", bn: "২. Entity ও CRUD" }, level: "beginner" },
      { slug: "tutorial/auth", title: { en: "3. Authentication", bn: "৩. অথেনটিকেশন" }, level: "intermediate" },
      { slug: "tutorial/testing", title: { en: "4. Testing", bn: "৪. টেস্টিং" }, level: "intermediate" },
    ],
  },
  {
    id: "recipes",
    title: { en: "Recipes", bn: "রেসিপি" },
    items: [
      { slug: "recipes", title: { en: "Overview", bn: "সংক্ষিপ্ত বিবরণ" }, level: "beginner" },
      { slug: "recipes/validation", title: { en: "Request Validation", bn: "রিকোয়েস্ট ভ্যালিডেশন" }, level: "beginner" },
      { slug: "recipes/pagination", title: { en: "Pagination & Filtering", bn: "পেজিনেশন ও ফিল্টারিং" }, level: "beginner" },
      { slug: "recipes/http-hardening", title: { en: "HTTP Hardening", bn: "HTTP হার্ডেনিং" }, level: "beginner" },
      { slug: "recipes/health-shutdown", title: { en: "Health Checks & Shutdown", bn: "হেলথ চেক ও শাটডাউন" }, level: "beginner" },
      { slug: "recipes/authorization", title: { en: "Authorization", bn: "অথরাইজেশন" }, level: "intermediate" },
      { slug: "recipes/file-uploads", title: { en: "File Uploads", bn: "ফাইল আপলোড" }, level: "intermediate" },
      { slug: "recipes/email", title: { en: "Sending Email", bn: "ইমেইল পাঠানো" }, level: "intermediate" },
      { slug: "recipes/scheduled-tasks", title: { en: "Scheduled Tasks", bn: "শিডিউলড টাস্ক" }, level: "intermediate" },
      { slug: "recipes/rate-limiting", title: { en: "Rate Limiting", bn: "রেট লিমিটিং" }, level: "intermediate" },
      { slug: "recipes/background-jobs", title: { en: "Background Jobs", bn: "ব্যাকগ্রাউন্ড জব" }, level: "advanced" },
    ],
  },
  {
    id: "axum",
    title: { en: "Axum", bn: "Axum" },
    items: [
      { slug: "axum/routing", title: { en: "Routing", bn: "রাউটিং" }, level: "beginner" },
      { slug: "axum/extractors", title: { en: "Extractors", bn: "এক্সট্র্যাক্টর" }, level: "intermediate" },
      { slug: "axum/state", title: { en: "Shared State", bn: "শেয়ার্ড স্টেট" }, level: "intermediate" },
      { slug: "axum/error-handling", title: { en: "Error Handling", bn: "এরর হ্যান্ডলিং" }, level: "intermediate" },
      { slug: "axum/middleware", title: { en: "Middleware", bn: "মিডলওয়্যার" }, level: "advanced" },
    ],
  },
  {
    id: "sea-orm",
    title: { en: "SeaORM", bn: "SeaORM" },
    items: [
      { slug: "sea-orm/connection-migrations", title: { en: "Connection & Migrations", bn: "কানেকশন ও মাইগ্রেশন" }, level: "beginner" },
      { slug: "sea-orm/entities", title: { en: "Entities", bn: "Entity" }, level: "beginner" },
      { slug: "sea-orm/crud", title: { en: "CRUD Operations", bn: "CRUD অপারেশন" }, level: "beginner" },
      { slug: "sea-orm/relations", title: { en: "Relations", bn: "রিলেশন" }, level: "intermediate" },
      { slug: "sea-orm/advanced-queries", title: { en: "Advanced Queries", bn: "অ্যাডভান্সড কুয়েরি" }, level: "advanced" },
    ],
  },
  {
    id: "postgres",
    title: { en: "PostgreSQL", bn: "PostgreSQL" },
    items: [
      { slug: "postgres/schema-design", title: { en: "Schema Design", bn: "স্কিমা ডিজাইন" }, level: "intermediate" },
      { slug: "postgres/performance", title: { en: "Performance", bn: "পারফরম্যান্স" }, level: "advanced" },
    ],
  },
  {
    id: "production",
    title: { en: "Production", bn: "প্রোডাকশন" },
    items: [
      { slug: "production/config-logging", title: { en: "Config & Logging", bn: "কনফিগ ও লগিং" }, level: "intermediate" },
      { slug: "production/deployment", title: { en: "Deployment", bn: "ডিপ্লয়মেন্ট" }, level: "advanced" },
      { slug: "production/security", title: { en: "Security Checklist", bn: "সিকিউরিটি চেকলিস্ট" }, level: "advanced" },
    ],
  },
  {
    id: "reference",
    title: { en: "Reference", bn: "রেফারেন্স" },
    items: [
      { slug: "reference/cheatsheet", title: { en: "Cheatsheet", bn: "চিটশিট" }, level: "beginner" },
      { slug: "reference/faq", title: { en: "FAQ & Troubleshooting", bn: "FAQ ও সমস্যা সমাধান" }, level: "beginner" },
    ],
  },
];

/** Flat, ordered list of every page; drives prev/next links. */
export const flatNav: (NavItem & { section: NavSection })[] = nav.flatMap((section) =>
  section.items.map((item) => ({ ...item, section })),
);

export function findPage(slug: string) {
  return flatNav.find((item) => item.slug === slug);
}

export function neighbours(slug: string) {
  const index = flatNav.findIndex((item) => item.slug === slug);
  return {
    prev: index > 0 ? flatNav[index - 1] : undefined,
    next: index >= 0 && index < flatNav.length - 1 ? flatNav[index + 1] : undefined,
  };
}

export function docHref(locale: Locale, slug: string) {
  return `/${locale}/docs/${slug}/`;
}

/** Ordered reading lists for each audience, shown on the home page and the intro. */
export const learningPaths: { level: Level; slugs: string[] }[] = [
  {
    level: "beginner",
    slugs: [
      "installation",
      "quickstart",
      "rust/rust-for-backend",
      "rust/async-tokio",
      "tutorial/setup",
      "tutorial/crud",
      "recipes",
      "recipes/validation",
      "recipes/pagination",
      "recipes/http-hardening",
      "recipes/health-shutdown",
    ],
  },
  {
    level: "intermediate",
    slugs: [
      "tutorial/auth",
      "tutorial/testing",
      "axum/extractors",
      "axum/state",
      "axum/error-handling",
      "sea-orm/relations",
      "postgres/schema-design",
      "recipes/authorization",
      "recipes/file-uploads",
      "recipes/email",
      "recipes/scheduled-tasks",
      "recipes/rate-limiting",
    ],
  },
  {
    level: "advanced",
    slugs: [
      "axum/middleware",
      "sea-orm/advanced-queries",
      "postgres/performance",
      "production/config-logging",
      "production/deployment",
      "production/security",
      "recipes/background-jobs",
    ],
  },
];
