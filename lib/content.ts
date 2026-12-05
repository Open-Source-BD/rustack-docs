import "server-only";

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { cache } from "react";

import { flatNav } from "./nav";
import type { Level, Locale } from "./site";

const CONTENT_DIR = path.join(process.cwd(), "content");

export interface DocFrontmatter {
  title: string;
  description: string;
  level?: Level;
  /** Short list shown in a "Before you start" box. */
  prerequisites?: string[];
}

export interface Doc {
  slug: string;
  locale: Locale;
  /** The locale the file was actually read from (falls back to English). */
  sourceLocale: Locale;
  frontmatter: DocFrontmatter;
  body: string;
  readingMinutes: number;
  updatedAt: string;
}

function filePath(locale: Locale, slug: string) {
  return path.join(CONTENT_DIR, locale, `${slug}.mdx`);
}

/** Read one page. Missing translations fall back to English. */
export const getDoc = cache((locale: Locale, slug: string): Doc | null => {
  let sourceLocale: Locale = locale;
  let file = filePath(locale, slug);
  if (!fs.existsSync(file)) {
    sourceLocale = "en";
    file = filePath("en", slug);
    if (!fs.existsSync(file)) return null;
  }

  const raw = fs.readFileSync(file, "utf8");
  const { data, content } = matter(raw);
  // Rough reading time: prose words only, code blocks count less.
  const prose = content.replace(/```[\s\S]*?```/g, " ");
  const words = prose.split(/\s+/).filter(Boolean).length;

  return {
    slug,
    locale,
    sourceLocale,
    frontmatter: data as DocFrontmatter,
    body: content,
    readingMinutes: Math.max(1, Math.round(words / 200)),
    updatedAt: fs.statSync(file).mtime.toISOString().slice(0, 10),
  };
});

/** Every slug listed in the nav that has an English source file. */
export function allSlugs(): string[] {
  return flatNav.map((item) => item.slug).filter((slug) => fs.existsSync(filePath("en", slug)));
}
