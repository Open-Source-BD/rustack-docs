/** Site-wide settings. Change these in one place. */
export const site = {
  name: "Rustack Docs",
  shortName: "Rustack",
  /** Resolved once in next.config.ts (see lib/site-url.ts) and inlined via `env`. */
  url: process.env.SITE_URL ?? "http://localhost:3000",
  /** False on previews and when no public URL is configured: pages get noindex. */
  indexable: process.env.SITE_INDEXABLE === "1",
  /** Google Search Console "HTML tag" verification token (rendered as <meta name="google-site-verification">). */
  googleSiteVerification: "QrvcpFEZBHSJo9VYuAhFIc6lXJ7mJQWvJfw07jAoVRA",
  repo: "https://github.com/your-org/rustack-docs",
  /** Used for "Edit this page" links. */
  editBase: "https://github.com/your-org/rustack-docs/edit/main/content",
  exampleRepo: "https://github.com/your-org/rustack-blog-api",
  versions: {
    rust: "1.97",
    edition: "2024",
    axum: "0.8",
    seaOrm: "2.0",
    tokio: "1.x",
    postgres: "18+",
  },
} as const;

export const locales = ["en", "bn"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

export const localeNames: Record<Locale, string> = { en: "English", bn: "বাংলা" };

/** Learning levels shown as badges and used for the learning paths. */
export type Level = "beginner" | "intermediate" | "advanced";
