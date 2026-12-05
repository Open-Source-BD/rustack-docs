/** Site-wide settings. Change these in one place. */
export const site = {
  name: "Rustack Docs",
  shortName: "Rustack",
  url: "https://docs.rustack.dev",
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
