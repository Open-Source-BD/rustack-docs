/**
 * Checks the built static site (out/) for SEO essentials. Run after `npm run build`.
 *
 * Expectations default to what the build itself resolved: `.env` is loaded (without overriding variables already
 * set, like Next) and fed to the same helpers as next.config.ts. Optional explicit overrides:
 *   EXPECT_SITE_URL   origin the build was made with
 *   EXPECT_INDEXABLE  "1" / "0" to force indexable / non-indexable
 *
 * To add a check, push `{ name, run }` onto `checks`; throw (or call `assert`) to fail.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { flatNav } from "../lib/nav.ts";
import { isIndexable, resolveSiteUrl } from "../lib/site-url.ts";

// Same precedence as Next: variables already in the environment win over .env.
if (existsSync(join(import.meta.dirname, "..", ".env"))) process.loadEnvFile(join(import.meta.dirname, "..", ".env"));

export const OUT = join(import.meta.dirname, "..", "out");
export const expectedUrl = (process.env.EXPECT_SITE_URL ?? resolveSiteUrl(process.env).url).replace(/\/$/, "");
export const expectIndexable = process.env.EXPECT_INDEXABLE ? process.env.EXPECT_INDEXABLE === "1" : isIndexable(process.env);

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
    name: `${path} og:image and twitter:image`,
    run() {
      const h = html();
      for (const k of ["og:image", "twitter:image"]) {
        const url = metaContent(h, k);
        assert.ok(url, `missing ${k}`);
        assert.ok(url.startsWith(`${expectedUrl}/`), `${k} not under site URL: ${url}`);
        assert.match(new URL(url).pathname, /\.png$/, `${k} must end in .png (hosts type by extension): ${url}`);
        const file = readFileSync(join(OUT, url.slice(expectedUrl.length + 1).split("?")[0]!));
        assert.deepEqual([...file.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${k} is not a PNG`);
        assert.equal(file.readUInt32BE(16), 1200, `${k} width`);
        assert.equal(file.readUInt32BE(20), 630, `${k} height`);
      }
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

for (const l of ["en", "bn"]) {
  checks.push({
    name: `/${l}/docs/ redirect stub is noindex`,
    run() {
      assert.match(metaContent(readOut(`${l}/docs/index.html`), "robots") ?? "", /noindex/);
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

type LdNode = { "@type"?: string; [key: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Parsed contents of every `<script type="application/ld+json">` in the HTML. */
function jsonLd(html: string): LdNode[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
}

checks.push({
  name: "/en/docs/axum/routing/ JSON-LD TechArticle",
  run() {
    const path = "/en/docs/axum/routing/";
    const blocks = jsonLd(readOut(`${path.slice(1)}index.html`));
    const a = blocks.find((b) => b["@type"] === "TechArticle");
    assert.ok(a, "missing TechArticle");
    assert.ok(a.headline && a.description, "missing headline/description");
    assert.equal(a.inLanguage, "en");
    assert.equal(a.url, expectedUrl + path);
    assert.equal(a.isPartOf?.["@type"], "WebSite");
    assert.ok(["Beginner", "Intermediate", "Expert"].includes(a.proficiencyLevel), `bad proficiencyLevel ${a.proficiencyLevel}`);
    const entry = readOut("sitemap.xml").split("<url>").find((u) => u.includes(`<loc>${expectedUrl + path}</loc>`));
    assert.ok(entry, "page not in sitemap");
    const lastmod = entry.match(/<lastmod>([^<]*)<\/lastmod>/)?.[1];
    assert.equal(a.dateModified, lastmod, "dateModified must match sitemap lastmod (both present or both absent)");
  },
});

checks.push({
  name: "/en/docs/axum/routing/ JSON-LD BreadcrumbList",
  run() {
    const html = readOut("en/docs/axum/routing/index.html");
    const list = jsonLd(html).find((b) => b["@type"] === "BreadcrumbList");
    assert.ok(list, "missing BreadcrumbList");
    const items = list.itemListElement as { position: number; name: string; item: string }[];
    assert.equal(items.length, 3);
    assert.deepEqual(items.map((i) => i.position), [1, 2, 3]);
    for (const i of items) assert.ok(i.item.startsWith(`${expectedUrl}/`), `item not absolute: ${i.item}`);
    assert.equal(items[0]!.item, `${expectedUrl}/en/`);
    assert.equal(items[2]!.item, `${expectedUrl}/en/docs/axum/routing/`);
    // Names must match the visible breadcrumb (the nav that contains the page's "current" item).
    const nav = [...html.matchAll(/<nav[^>]*>[\s\S]*?<\/nav>/g)].map((m) => m[0]).find((n) => /aria-current="page"/.test(n) && /<ol/.test(n) && n.includes(items[0]!.name));
    assert.ok(nav, "visible breadcrumb not found");
    const visible = [...nav.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]!.replace(/<[^>]*>/g, "").trim()).filter(Boolean);
    assert.deepEqual(visible.slice(0, 3), items.map((i) => i.name));
  },
});

for (const l of ["bn", "en"]) {
  checks.push({
    name: `/${l}/ JSON-LD WebSite`,
    run() {
      const w = jsonLd(readOut(`${l}/index.html`)).find((b) => b["@type"] === "WebSite");
      assert.ok(w, "missing WebSite");
      assert.equal(w.inLanguage, l);
      assert.ok(w.name);
      assert.equal(w.url, `${expectedUrl}/${l}/`);
    },
  });
}

checks.push({
  name: "no extensionless opengraph-image files",
  run() {
    for (const l of ["en", "bn"]) assert.ok(!existsSync(join(OUT, l, "opengraph-image")), `out/${l}/opengraph-image must not exist`);
  },
});

checks.push({
  name: "llms.txt",
  run() {
    const txt = readOut("llms.txt");
    const lines = txt.split("\n");
    assert.equal(lines[0], "# Rustack Docs");
    assert.ok(lines.includes("## English"), "missing ## English");
    assert.ok(lines.includes("## বাংলা"), "missing ## বাংলা");
    const links = lines.filter((l) => l.startsWith("- ["));
    const docSlugs = flatNav.filter((i) => existsSync(join(import.meta.dirname, "..", "content", "en", `${i.slug}.mdx`)));
    assert.equal(links.length, 2 * docSlugs.length);
    for (const l of links) {
      const url = /\]\(([^)]+)\)/.exec(l)?.[1];
      assert.ok(url?.startsWith(`${expectedUrl}/`), `bad url in: ${l}`);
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
