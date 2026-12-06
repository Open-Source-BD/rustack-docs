/**
 * Checks the built static site (out/) for SEO essentials. Run after `npm run build`.
 *
 *   EXPECT_SITE_URL   origin the build was made with (default http://localhost:3000)
 *   EXPECT_INDEXABLE  "1" when the build should be indexable (no noindex)
 *
 * To add a check, push `{ name, run }` onto `checks`; throw (or call `assert`) to fail.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { flatNav } from "../lib/nav.ts";

export const OUT = join(import.meta.dirname, "..", "out");
export const expectedUrl = (process.env.EXPECT_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const expectIndexable = process.env.EXPECT_INDEXABLE === "1";

/** Reads a file under out/ (path relative to out/). */
export function readOut(path: string): string {
  const file = join(OUT, path);
  assert.ok(existsSync(file), `missing out/${path}`);
  return readFileSync(file, "utf8");
}

/** Every `<tag ...>` in the HTML as an attribute map. */
function tags(html: string, tag: "meta" | "link"): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${tag}\\s[^>]*>`, "g"))].map((m) =>
    Object.fromEntries([...m[0].matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1]!.toLowerCase(), a[2]!.replace(/&amp;/g, "&")])),
  );
}

export function metaContent(html: string, key: string): string | undefined {
  return tags(html, "meta").find((m) => m.property === key || m.name === key)?.content;
}

type Check = { name: string; run: () => void };
export const checks: Check[] = [];

const pages = [
  "/en/",
  "/bn/",
  "/en/docs/axum/routing/",
  "/bn/docs/tutorial/crud/",
  "/en/playground/",
  "/en/schema-designer/",
];

for (const path of pages) {
  const locale = path.split("/")[1]!;
  const rest = path.slice(locale.length + 1);
  const html = () => readOut(`${path.slice(1)}index.html`);

  checks.push({
    name: `${path} canonical`,
    run() {
      const links = tags(html(), "link").filter((l) => l.rel === "canonical");
      assert.equal(links.length, 1, "expected exactly one canonical link");
      assert.equal(links[0]!.href, expectedUrl + path);
    },
  });
  checks.push({
    name: `${path} hreflang`,
    run() {
      const alt = Object.fromEntries(
        tags(html(), "link").filter((l) => l.rel === "alternate" && l.hreflang).map((l) => [l.hreflang!, l.href!]),
      );
      assert.equal(alt.en, `${expectedUrl}/en${rest}`);
      assert.equal(alt.bn, `${expectedUrl}/bn${rest}`);
      assert.equal(alt["x-default"], `${expectedUrl}/en${rest}`);
    },
  });
  checks.push({
    name: `${path} Open Graph and Twitter`,
    run() {
      const h = html();
      for (const k of ["og:title", "og:description", "og:url"]) assert.ok(metaContent(h, k), `missing ${k}`);
      assert.equal(metaContent(h, "og:url"), expectedUrl + path);
      assert.equal(metaContent(h, "og:locale"), locale === "bn" ? "bn_BD" : "en_US");
      assert.equal(metaContent(h, "twitter:card"), "summary_large_image");
    },
  });
  checks.push({
    name: `${path} robots`,
    run() {
      const robots = metaContent(html(), "robots") ?? "";
      if (expectIndexable) assert.ok(!/noindex/.test(robots), `unexpected noindex: ${robots}`);
      else assert.match(robots, /noindex/);
    },
  });
}

checks.push({
  name: "robots.txt",
  run() {
    const txt = readOut("robots.txt");
    if (expectIndexable) {
      assert.match(txt, /^Allow: \/$/m);
      assert.ok(txt.includes(`Sitemap: ${expectedUrl}/sitemap.xml`), "missing Sitemap line");
    } else {
      assert.match(txt, /^Disallow: \/$/m);
    }
  },
});

checks.push({
  name: "sitemap.xml",
  run() {
    const xml = readOut("sitemap.xml");
    const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!);
    const slugs = flatNav.map((i) => i.slug).filter((s) => existsSync(join(OUT, "..", "content", "en", `${s}.mdx`)));
    const expected = ["en", "bn"].flatMap((l) => [
      `/${l}/`,
      `/${l}/playground/`,
      `/${l}/schema-designer/`,
      ...slugs.map((s) => `/${l}/docs/${s}/`),
    ]);
    // Each page is a <url> with a <loc>; alternates add xhtml:link (not <loc>).
    assert.equal(locs.length, expected.length, `expected ${expected.length} urls, got ${locs.length}`);
    for (const path of expected) assert.ok(locs.includes(expectedUrl + path), `missing ${path}`);
    assert.ok(!locs.includes(`${expectedUrl}/`), "root / must not be listed");
    for (const l of ["en", "bn"]) assert.ok(!locs.includes(`${expectedUrl}/${l}/docs/`), `redirect stub /${l}/docs/ listed`);
    assert.match(xml, /<xhtml:link[^>]*hreflang="bn"/);
    assert.match(xml, /<xhtml:link[^>]*hreflang="en"/);
    for (const m of xml.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)) {
      assert.ok(!Number.isNaN(Date.parse(m[1]!)), `bad lastmod ${m[1]}`);
    }
  },
});

let failed = 0;
for (const { name, run } of checks) {
  try {
    run();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}: ${(e as Error).message.split("\n")[0]}`);
  }
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
