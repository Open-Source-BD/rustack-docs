# SEO & Performance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Rustack Docs ready to submit to Google (sitemap, robots, canonicals, hreflang, OG, JSON-LD, llms.txt) and make docs pages measurably faster, without changing the design.

**Architecture:** Build-time only. A pure `lib/site-url.ts` decides the site URL and whether the build is indexable from env vars; every metadata surface (layouts, `app/sitemap.ts`, `app/robots.ts`, OG images, JSON-LD, `llms.txt`) reads from it. Performance work is measurement-gated: `scripts/measure-perf.mjs` records JS bytes + Lighthouse medians, each fix is kept only if it passes the yardstick.

**Tech Stack:** Next.js 16.5 static export (`output: "export"`), React 19, `next/og` `ImageResponse`, Node 24 `node:test`, Lighthouse CLI, Pagefind.

**Spec:** `docs/superpowers/specs/2026-12-06-seo-performance-design.md`

## Global Constraints

- Branch `feat/seo-performance`; never commit to `main`.
- Read the matching page in `node_modules/next/dist/docs/` before writing Next code (AGENTS.md). Relevant: `app/api-reference/file-conventions/metadata/{sitemap,robots,opengraph-image}.md`, `app/guides/static-exports.md`.
- Static export must hold: no request-time APIs; route handlers use `export const dynamic = "force-static"`; build table shows every new metadata route as `○` (Static).
- Site URL precedence: `NEXT_PUBLIC_SITE_URL` → `https://${VERCEL_PROJECT_PRODUCTION_URL}` → `http://localhost:3000`; stored without trailing slash.
- Indexable = URL came from rule 1 or 2 AND (`VERCEL_ENV` unset or `"production"`). Not indexable → `robots.txt` `Disallow: /` + `<meta name="robots" content="noindex, nofollow">` on every page + a build warning.
- `x-default` hreflang → the `en` URL. OG locale `en_US` / `bn_BD`. OG image 1200×630 PNG. Twitter card `summary_large_image`.
- No mtime fallback for dates: git date only when the repo is not shallow and the file has a commit; otherwise omit. Bangla page falling back to English uses the English file's date. No visible date on pages.
- Perf yardstick: gate = gzip JS bytes per page from `out/`; guard = Lighthouse mobile median of 3 runs. Keep a fix if bytes go down without LCP/TBT getting worse, or LCP/TBT medians improve without bytes going up. Otherwise revert it and note it in `perf-baseline.md`.
- Measured pages: `/en/`, `/en/docs/axum/routing/`, `/bn/docs/tutorial/crud/`, plus `/en/playground/` (baseline/final only).
- No UI/visual change on docs pages; theme toggle, search, mobile nav, TOC, language switch, playground, schema designer must keep working.
- `make check` and `npm run build` pass after every task.

## Review Focus

1. **Docker/Jenkins build with no env** → must be non-indexable (robots disallow + noindex meta), never localhost canonicals that are indexable. Test: Task 2 unit test + Task 3 `verify:seo` run with env unset.
2. **Vercel preview build** (`VERCEL_ENV=preview` with a production URL set) → non-indexable. Test: Task 2 unit test.
3. **Bangla page without a Bangla file** (falls back to English; none exists today, but content grows) → sitemap/JSON-LD date from the English file, canonical stays `/bn/...`. Test: Task 4 unit test on `resolveDocFile`.
4. **`NEXT_PUBLIC_SITE_URL` with trailing slash or no scheme** (`https://x.dev/`, `x.dev`) → normalized to `https://x.dev`, no `//` in URLs. Test: Task 2 unit test.
5. **JSON-LD with `</script>` or quotes in a title/description** → script tag not broken, JSON parses. Test: Task 5 unit test on the serializer.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `lib/site-url.ts` (new, no imports) | `resolveSiteUrl(env)`, `isIndexable(env)` pure functions |
| `lib/site.ts` (modify) | `site.url` and new `site.indexable` from `lib/site-url.ts` + `process.env` |
| `lib/seo.ts` (new) | `absoluteUrl`, `localeAlternates`, `pageMetadata` shared by every page |
| `lib/git-dates.ts` (new, node-only) | `gitLastModified(file)` with shallow-repo guard |
| `lib/doc-file.ts` (new, imports only `node:path`) | `resolveDocFile(...)`: which file a locale/slug reads (fallback rule), used by `lib/content.ts` |
| `lib/content.ts` (modify) | `Doc.updatedAt` → `Doc.modifiedAt?: string` from git-dates |
| `lib/json-ld.ts` + `components/seo/json-ld.tsx` (new) | `serializeJsonLd(obj)`, `<JsonLd data>` |
| `app/robots.ts`, `app/sitemap.ts`, `app/llms.txt/route.ts` (new) | metadata routes |
| `app/[lang]/opengraph-image.tsx`, `app/[lang]/docs/[[...slug]]/opengraph-image.tsx` (new) | OG PNGs |
| `lib/og.tsx` (new) | shared `ogCard({ title, eyebrow, locale })` + font loading |
| `scripts/measure-perf.mjs` (new) | baseline/after measurement |
| `scripts/verify-seo.mts` (new) | asserts on `out/` after build |
| `tests/*.test.mts` (new) | `node:test` unit tests for pure lib functions |

`package.json` scripts added: `"test": "node --no-warnings --test tests/"`, `"verify:seo": "node --no-warnings scripts/verify-seo.mts"`, `"measure:perf": "node scripts/measure-perf.mjs"`.
Unit-tested lib files must use only extension-qualified relative imports or none, so Node can load them directly.

---

### Task 1: Performance baseline

**Files:**
- Create: `scripts/measure-perf.mjs`
- Create: `docs/superpowers/specs/perf-baseline.md`
- Modify: `package.json` (add `measure:perf`)

**Interfaces:**
- Produces: `node scripts/measure-perf.mjs [--label <name>]` → prints a Markdown table and appends it under a `## <label>` heading in `perf-baseline.md`.

- [ ] **Step 1: Write `scripts/measure-perf.mjs`.** For each measured page: parse `out/<path>/index.html`, sum raw and gzip (`zlib.gzipSync`) bytes of every `<script src>` and `<link rel=stylesheet>` under `/_next/`, plus HTML bytes. Then start `npx serve out -l 4000`, run `npx -y lighthouse <url> --form-factor=mobile --only-categories=performance --output=json --quiet --chrome-flags="--headless=new"` 3 times, take the median of performance score, LCP, TBT, CLS, total transfer. Kill the server. Columns: page, HTML gz, JS raw, JS gz, CSS gz, score, LCP, TBT, CLS, transfer.
- [ ] **Step 2: Build and run it.** `npm run build && npm run measure:perf -- --label baseline`. Expected: table with 4 rows written to `perf-baseline.md`; docs page JS gz ≈ 260 KB.
- [ ] **Step 3: Record the font and dev observations** in `perf-baseline.md`: from one Lighthouse JSON for `/en/docs/axum/routing/`, list font files requested (is any `noto-sans-bengali` file fetched on an English page?); list the 5 largest JS chunks with what they contain (search chunk text for `base-ui`, `phosphor`, `spring`, `pagefind`); time `npm run dev` first load of `/en/docs/axum/routing/` (`curl -o /dev/null -w '%{time_total}'`, twice). Add one line: where the slowness most likely is.
- [ ] **Step 4: Commit.** `git add scripts/measure-perf.mjs docs/superpowers/specs/perf-baseline.md package.json && git commit -m "perf: add measurement script and baseline"`

### Task 2: Site URL and indexability

**Files:**
- Create: `lib/site-url.ts`, `tests/site-url.test.mts`
- Modify: `lib/site.ts`, `package.json` (add `test`), `.env.example`, `Dockerfile`, `Jenkinsfile`, `deploy/deploy.sh` (comment only), `Makefile` (`check` runs `npm test`), `.github/workflows/ci.yml` (`npm test`)

**Interfaces:**
- Produces: `type SiteEnv = Partial<Record<"NEXT_PUBLIC_SITE_URL" | "VERCEL_PROJECT_PRODUCTION_URL" | "VERCEL_ENV", string>>`; `resolveSiteUrl(env: SiteEnv): { url: string; source: "explicit" | "vercel" | "fallback" }`; `isIndexable(env: SiteEnv): boolean`. `site.url: string`, `site.indexable: boolean` in `lib/site.ts`.

- [ ] **Step 1: Write failing tests** in `tests/site-url.test.mts` (`node:test`, `assert/strict`):
  - `{}` → `{ url: "http://localhost:3000", source: "fallback" }`, `isIndexable` false
  - `{ VERCEL_PROJECT_PRODUCTION_URL: "rustack-docs.vercel.app" }` → `https://rustack-docs.vercel.app`, indexable true
  - same + `VERCEL_ENV: "preview"` → indexable false; `VERCEL_ENV: "production"` → true
  - `{ NEXT_PUBLIC_SITE_URL: "https://docs.x.dev/" }` wins over a Vercel URL → `https://docs.x.dev`, source `explicit`
  - `{ NEXT_PUBLIC_SITE_URL: "docs.x.dev" }` → `https://docs.x.dev`
  - `{ NEXT_PUBLIC_SITE_URL: "  " }` treated as unset
- [ ] **Step 2: Run** `npm test`. Expected: FAIL, cannot find `lib/site-url.ts`.
- [ ] **Step 3: Implement `lib/site-url.ts`** (no imports). Normalize: trim, prepend `https://` when no scheme, strip trailing `/`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Wire `lib/site.ts`:** `url` and `indexable` computed from `process.env` via `lib/site-url.ts` (import with `./site-url` is fine here; `lib/site.ts` is not unit-tested). When `!indexable` and `NODE_ENV === "production"`, `console.warn` once: `[seo] Site is not indexable: set NEXT_PUBLIC_SITE_URL (source: <source>, VERCEL_ENV: <v>)`.
- [ ] **Step 6: Plumbing.** `.env.example`: `NEXT_PUBLIC_SITE_URL=` with a comment (set once the domain exists; leave empty on Vercel to use the production URL). `Dockerfile` build stage: `ARG NEXT_PUBLIC_SITE_URL` + `ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL` before `npm run build`. `Jenkinsfile` `environment`: `NEXT_PUBLIC_SITE_URL = ''  // set to https://your-domain to make the build indexable`. `deploy.sh`: comment that `.env` may set `NEXT_PUBLIC_SITE_URL` (it already sources `.env` before building). `Makefile` `check` and CI: add `npm test`.
- [ ] **Step 7: Verify** `make check` passes; `npm run build` prints the warning.
- [ ] **Step 8: Commit.** `git commit -m "feat(seo): resolve site URL and indexability from env"`

### Task 3: Per-page metadata (canonical, hreflang, OG, Twitter, noindex)

**Files:**
- Create: `lib/seo.ts`, `scripts/verify-seo.mts`
- Modify: `app/[lang]/layout.tsx`, `app/[lang]/page.tsx`, `app/[lang]/docs/[[...slug]]/page.tsx`, `app/[lang]/playground/page.tsx`, `app/[lang]/schema-designer/page.tsx`, `package.json` (add `verify:seo`), `Makefile` + CI (run `verify:seo` after `npm run build`)

**Interfaces:**
- Consumes: `site.url`, `site.indexable`, `locales`, `docHref` (`lib/nav.ts`).
- Produces: `absoluteUrl(path: string): string`; `localeAlternates(pathFor: (l: Locale) => string, locale: Locale): Metadata["alternates"]` (canonical = `pathFor(locale)`, `languages` = each locale + `x-default: pathFor("en")`); `pageMetadata(opts: { locale: Locale; title?: string; description: string; pathFor: (l: Locale) => string; type: "website" | "article" }): Metadata` returning alternates, `openGraph` (siteName, locale `en_US`/`bn_BD`, alternateLocale, url, type, title, description), `twitter: { card: "summary_large_image" }`, and `robots: { index: false, follow: false }` when `!site.indexable`.
- Produces: `scripts/verify-seo.mts` — a list of named checks over `out/`, exits 1 on any failure; later tasks append checks.

- [ ] **Step 1: Write `scripts/verify-seo.mts` checks** (parse HTML with regex; no new dependency). For `en/index.html`, `bn/index.html`, `en/docs/axum/routing/index.html`, `bn/docs/tutorial/crud/index.html`, `en/playground/index.html`, `en/schema-designer/index.html`:
  - exactly one `<link rel="canonical">`, absolute, equals `${expectedUrl}` + page path
  - `hreflang` links for `en`, `bn`, `x-default` (x-default href = en path)
  - `og:title`, `og:description`, `og:url`, `og:locale` (`en_US` on en, `bn_BD` on bn), `twitter:card=summary_large_image`
  - robots meta: when env `EXPECT_INDEXABLE=1`, no `noindex`; otherwise `noindex` present
  - `expectedUrl` comes from env `EXPECT_SITE_URL`, default `http://localhost:3000`
- [ ] **Step 2: Run** `npm run build && npm run verify:seo`. Expected: FAIL (no canonical on home/playground, no x-default, no og:locale).
- [ ] **Step 3: Implement `lib/seo.ts`** and use `pageMetadata` in all five files (layout keeps `metadataBase`, title template, icons; drop its locale-agnostic description only if every page sets one).
- [ ] **Step 4: Run** `npm run build && npm run verify:seo` → PASS. Then `NEXT_PUBLIC_SITE_URL=https://docs.example.dev npm run build && EXPECT_SITE_URL=https://docs.example.dev EXPECT_INDEXABLE=1 npm run verify:seo` → PASS.
- [ ] **Step 5: Run** `make check`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(seo): canonical, hreflang, Open Graph and noindex for every page"`

### Task 4: robots.txt, sitemap.xml and git dates

**Files:**
- Create: `lib/git-dates.ts`, `tests/git-dates.test.mts`, `lib/doc-file.ts`, `tests/doc-file.test.mts`, `app/robots.ts`, `app/sitemap.ts`
- Modify: `lib/content.ts` (replace `updatedAt` with `modifiedAt?: string`), `scripts/verify-seo.mts`

**Interfaces:**
- Consumes: `site.url`, `site.indexable`, `allSlugs()`, `getDoc()`, `docHref`, `locales`.
- Produces: `resolveDocFile(root: string, locale: Locale, slug: string, exists: (file: string) => boolean): { file: string; sourceLocale: Locale } | null` (declare `type Locale = "en" | "bn"` locally to stay import-free); `getDoc` uses it.
- Produces: `gitLastModified(file: string): string | undefined` (ISO 8601; `undefined` when git missing, repo shallow via `git rev-parse --is-shallow-repository`, or file has no commit; memoize shallow check). `Doc.modifiedAt?: string` taken from the **source** file (`sourceLocale`), so Bangla fallbacks get the English date.

- [ ] **Step 1: Write failing tests** `tests/git-dates.test.mts`: tracked file `package.json` → string matching `/^\d{4}-\d{2}-\d{2}T/`; a temp untracked file in the scratch/OS tmp dir → `undefined`; nonexistent path → `undefined`. Also `tests/doc-file.test.mts`: with `exists` returning true only for `<root>/en/a.mdx`, `("bn","a")` → `{ file: "<root>/en/a.mdx", sourceLocale: "en" }`; with both files, `("bn","a")` → bn file, `sourceLocale: "bn"`; neither → `null`.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement `lib/doc-file.ts`** and use it in `getDoc`; **implement `lib/git-dates.ts`** with `execFileSync("git", [...], { stdio: ["ignore","pipe","ignore"] })` inside try/catch.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Add verify-seo checks:** `out/robots.txt` exists; non-indexable build contains `Disallow: /`; indexable build contains `Allow: /` and `Sitemap: ${EXPECT_SITE_URL}/sitemap.xml`. `out/sitemap.xml` exists, contains `/en/` and `/bn/` home, every slug from `lib/nav.ts` in both locales (count = 2 × slugs with an English file + 2 homes + 2 playground + 2 schema-designer), `xhtml:link` alternates with `hreflang="bn"`; does not contain `/en/docs/</loc>` redirect stubs or the root `/`; every `<lastmod>` (if present) parses as a date.
- [ ] **Step 6: Implement `app/robots.ts`** (`MetadataRoute.Robots`; indexable → allow `/`, sitemap URL; else disallow `/`) and **`app/sitemap.ts`** (`MetadataRoute.Sitemap`, entries with `alternates.languages`, `lastModified` only when `modifiedAt` exists). Both statically rendered; add `export const dynamic = "force-static"` if the build marks them `ƒ`.
- [ ] **Step 7: Run** `npm run build` (confirm `○ /robots.txt`, `○ /sitemap.xml` in the table) `&& npm run verify:seo` → PASS; repeat with the indexable env pair from Task 3 Step 4 → PASS.
- [ ] **Step 8: Commit.** `git commit -m "feat(seo): add robots.txt and sitemap.xml with git-based lastmod"`

### Task 5: JSON-LD structured data

**Files:**
- Create: `lib/json-ld.ts`, `tests/json-ld.test.mts`, `components/seo/json-ld.tsx`
- Modify: `app/[lang]/docs/[[...slug]]/page.tsx`, `app/[lang]/page.tsx`, `scripts/verify-seo.mts`

**Interfaces:**
- Produces: `serializeJsonLd(data: object): string` (JSON.stringify, then replace `<` with `<`); `<JsonLd data={object | object[]} />` renders one `<script type="application/ld+json">` per object.

- [ ] **Step 1: Failing test** `tests/json-ld.test.mts`: input `{ name: 'a </script><b> "q"' }` → output contains no `</script` and no `<`, and `JSON.parse(output)` deep-equals the input.
- [ ] **Step 2: Run** `npm test` → FAIL. **Step 3:** implement. **Step 4:** `npm test` → PASS.
- [ ] **Step 5: verify-seo checks:** on `en/docs/axum/routing/index.html` every ld+json block parses; one has `@type: "TechArticle"` with `headline`, `description`, `inLanguage: "en"`, `url` (absolute, = canonical), `isPartOf.@type: "WebSite"`, `proficiencyLevel` (`Beginner` / `Intermediate` / `Expert` mapped from `beginner` / `intermediate` / `advanced`), and `dateModified` only if the sitemap has a lastmod for it; one `BreadcrumbList` with 3 items (Home → section → page) whose names match the visible breadcrumb and `item` URLs are absolute. On `bn/index.html`: a `WebSite` with `inLanguage: "bn"`, `name`, `url`.
- [ ] **Step 6: Implement** in the two pages (data built from `doc`, `page`, `site`, `absoluteUrl`). No FAQ markup.
- [ ] **Step 7: Run** `npm run build && npm run verify:seo` → PASS.
- [ ] **Step 8: Commit.** `git commit -m "feat(seo): add TechArticle, BreadcrumbList and WebSite JSON-LD"`

### Task 6: Open Graph images

**Files:**
- Create: `lib/og.tsx`, `app/[lang]/opengraph-image.tsx`, `app/[lang]/docs/[[...slug]]/opengraph-image.tsx`
- Modify: `package.json` (devDependency `@fontsource/noto-sans-bengali` and `@fontsource/inter`, for `.woff` files Satori can read), `scripts/verify-seo.mts`

**Interfaces:**
- Consumes: `site`, `getDoc`, `findPage`, `t(locale).levels`, Expressive color tokens (read hex values from `app/globals.css` `:root`: surface, primary, on-surface).
- Produces: `ogCard(opts: { title: string; eyebrow: string; locale: Locale }): Promise<ImageResponse>` with `size = { width: 1200, height: 630 }`, `contentType = "image/png"`; fonts loaded with `fs.readFile` from `node_modules/@fontsource/{inter,noto-sans-bengali}/files/*-{latin,bengali}-{400,700}-normal.woff`.

- [ ] **Step 1: verify-seo checks:** each of the 6 pages from Task 3 has `og:image` (absolute, under the site URL) and `twitter:image`; the referenced file exists in `out/` and starts with the PNG signature `89 50 4E 47`; PNG width/height bytes (IHDR) = 1200×630.
- [ ] **Step 2: Run** build + verify → FAIL.
- [ ] **Step 3: Implement.** Site card (`app/[lang]/opengraph-image.tsx`): site name + locale tagline. Doc card: title, `eyebrow` = `section · level`, site name. Read the opengraph-image doc first for `params` and `generateStaticParams` behaviour on `[[...slug]]`; the docs route must emit one image per doc page (if the optional catch-all cannot host it, move the doc card to `app/[lang]/docs/[...slug]/` or use `generateImageMetadata`, and note why in the commit). Playground and schema designer inherit the site card.
- [ ] **Step 4: Run** build (all OG routes `○`) + verify → PASS. Open `out/bn/docs/tutorial/crud/opengraph-image*.png` and one en PNG and look at them. If Bengali conjuncts render broken, switch bn doc cards to the English title (spec §4 fallback) and say so in the commit.
- [ ] **Step 5: Commit.** `git commit -m "feat(seo): generate Open Graph images at build time"`

### Task 7: llms.txt

**Files:**
- Create: `app/llms.txt/route.ts`
- Modify: `scripts/verify-seo.mts`

**Interfaces:**
- Consumes: `nav`, `getDoc`, `absoluteUrl`, `docHref`, `site`.
- Produces: `GET` → `text/plain; charset=utf-8`, `dynamic = "force-static"`. Format: `# Rustack Docs`, blank line, `> <en footer description>`, then `## English` and `## বাংলা`, each with one `### <section title>` per nav section and `- [<title>](<absolute url>): <description>` per page in nav order.

- [ ] **Step 1: verify-seo check:** `out/llms.txt` exists, first line `# Rustack Docs`, contains both `## English` and `## বাংলা`, number of `- [` lines = 2 × doc slug count, every URL absolute under `EXPECT_SITE_URL`.
- [ ] **Step 2:** build + verify → FAIL. **Step 3:** implement. **Step 4:** build (`○ /llms.txt`) + verify → PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(seo): add llms.txt"`

### Task 8: Server-render docs chrome and server icons

**Files:**
- Modify: `components/docs/{header,sidebar,toc,mobile-nav,lang-switch,theme-toggle,search}.tsx`, Expressive components only where a `"use client"` can move to a smaller leaf (`components/expressive/{breadcrumb,button,icon-button,tooltip}.tsx`), `docs/superpowers/specs/perf-baseline.md`

**Interfaces:** No public prop changes; components keep their current names and props.

- [ ] **Step 1: Audit.** For each `"use client"` file reachable from `app/[lang]/docs/**`, write in `perf-baseline.md` one line: needs client for X / can be server. Candidates: `sidebar` (active-link highlight only → server component + a tiny client `ActiveLink`), `breadcrumb` (static markup), `toc` (keep: scroll spy), icons imported from `@phosphor-icons/react` in files that become server components → `@phosphor-icons/react/ssr`.
- [ ] **Step 2: Apply** the moves the audit marked "can be server", smallest first.
- [ ] **Step 2b: HTML weight.** Check whether highlighted code appears twice in a docs page (once as HTML, once inside the `self.__next_f` RSC payload): count occurrences of one distinctive code line in `out/en/docs/axum/routing/index.html`. If duplicated and a cheap fix exists (e.g. passing highlighted HTML as a prop to a client component is the usual cause; keep code blocks server-rendered), apply it; otherwise record "not duplicated / no cheap fix" in `perf-baseline.md`.
- [ ] **Step 3: Verify behaviour** in `npm run build && npm start`: sidebar active item, TOC highlight, breadcrumb, header buttons, tooltips look and behave as before (compare with `main` side by side).
- [ ] **Step 4: Measure** `npm run measure:perf -- --label "server chrome"`. Apply the yardstick; revert any part that fails it and note it.
- [ ] **Step 5:** `make check && npm run verify:seo` → PASS. **Commit** `git commit -m "perf: render static docs chrome on the server"`

### Task 9: Load search, mobile nav and language menu on interaction

**Files:**
- Modify: `components/docs/search.tsx`, `components/docs/mobile-nav.tsx`, `components/docs/lang-switch.tsx`; Create: `components/docs/search-dialog.tsx` (heavy part split out), likewise `mobile-nav-drawer.tsx`, `lang-menu.tsx` if the split helps.

**Interfaces:** `Search`, `MobileNav`, `LangSwitch` keep their props. Each becomes a light trigger (button with the same look, keyboard shortcut kept) that `import()`s its heavy part on first `pointerenter`/`focus`/`click`/shortcut, then renders it opened.

- [ ] **Step 1: Search.** Move dialog + TextField + results into `search-dialog.tsx`; `search.tsx` keeps the trigger and the global shortcut (currently in the component; keep identical key handling), preloads on `pointerenter`/`focus`, mounts `next/dynamic(() => import("./search-dialog"), { ssr: false })` on open.
- [ ] **Step 2: Verify** in `npm start`: shortcut opens search on first press, results work (Pagefind needs the build), focus returns to the trigger on close, no layout shift of the header.
- [ ] **Step 3: Measure** (`--label "lazy search"`), apply yardstick.
- [ ] **Step 4: Repeat Steps 1–3** for mobile nav drawer (verify at 375px width: opens, closes on Escape and on navigation) and language menu (verify switching keeps the same page). Measure each separately; keep only what passes.
- [ ] **Step 5:** `make check && npm run verify:seo` → PASS. **Commit** per component kept: `git commit -m "perf: load <component> on first interaction"`

### Task 10: Bengali font only where needed

**Files:**
- Modify (only if Task 1 Step 3 found a Bengali font file fetched on English pages): `app/globals.css`, `app/[lang]/layout.tsx`, `scripts/copy-pglite.mjs` → generalize to also copy fonts, or create `scripts/copy-fonts.mjs` and add it to `predev`/`prebuild`; `.gitignore` (`/public/fonts`).

**Interfaces:** `public/fonts/noto-sans-bengali/` holds the fontsource CSS (with `url()`s rewritten to `/fonts/noto-sans-bengali/files/…`) and its woff2 files.

- [ ] **Step 1: Skip check.** If the baseline shows no Bengali font request on `/en/` pages (unicode-range already prevents it), mark this task "skipped: not needed" in `perf-baseline.md`, commit that note, and stop.
- [ ] **Step 2: Implement.** Remove `@import "@fontsource-variable/noto-sans-bengali"` from `globals.css`; render `<link rel="stylesheet" href="/fonts/noto-sans-bengali/index.css" precedence="default" />` only when `lang === "bn"` in `app/[lang]/layout.tsx`. English pages that show the word "বাংলা" (language switch) fall back to the system Bengali font: acceptable for one label.
- [ ] **Step 3: Verify** Bangla pages render with Noto Sans Bengali (DevTools computed font), no FOUT worse than before.
- [ ] **Step 4: Measure** (`--label "bn font"`), yardstick. **Step 5:** `make check` → PASS. **Commit** `git commit -m "perf: load the Bengali font only on Bangla pages"`

### Task 11: Caching headers

**Files:**
- Modify: `vercel.json`, `deploy/nginx/locations.conf`

- [ ] **Step 1: Inspect** `out/pagefind/` names: fragment/index/wasm files are content-hashed; `pagefind.js`, `pagefind-entry.json`, `pagefind-ui.*` are not.
- [ ] **Step 2: Add rules** (same in both files): `/pagefind/fragment/*`, `/pagefind/index/*`, `/pagefind/*.pf_meta`, `/pagefind/wasm.*` → `public, max-age=31536000, immutable`; other `/pagefind/*` → `public, max-age=0, must-revalidate`; `/sitemap.xml`, `/robots.txt`, `/llms.txt` → `public, max-age=3600`. `/_next/static/*` is already immutable on Vercel and in Nginx: leave it.
- [ ] **Step 3: Verify** Nginx syntax with `docker run --rm -v $PWD/deploy/nginx:/n nginx:1.30-alpine nginx -t -c /n/…` (or skip with a note if Docker is unavailable); `vercel.json` validates against its `$schema` (JSON parses, keys match).
- [ ] **Step 4: Commit** `git commit -m "perf: long-lived caching for hashed Pagefind assets"`

### Task 12: Final measurement and docs

**Files:**
- Modify: `docs/superpowers/specs/perf-baseline.md`, `README.md` (Deploy → Vercel; new "Submit to Google" section), `SETUP.bn.md` (same, in Bangla, if it covers deploy), `CLAUDE.md` (env var, `npm test`, `verify:seo`, `measure:perf`)

- [ ] **Step 1:** `npm run build && npm run measure:perf -- --label final`. Write a before/after summary at the top of `perf-baseline.md` (JS gz per page, LCP/TBT medians), list kept and reverted fixes, and say whether the playground is the dominant slowness (if so, propose a follow-up; do not implement it).
- [ ] **Step 2:** Run `bash ~/.claude/skills/web-quality-audit/scripts/analyze.sh out` on this branch and on a `main` build; no new issues.
- [ ] **Step 3: README "Submit to Google".** Set `NEXT_PUBLIC_SITE_URL` in Vercel → Project → Settings → Environment Variables (Production), redeploy; Search Console → Add property → Domain → verify with DNS TXT; Sitemaps → submit `/sitemap.xml`; URL Inspection → request indexing for `/en/` and `/bn/`. Note that preview deploys and builds without the variable (Docker/Jenkins) are `noindex` by design.
- [ ] **Step 4: Full check:** `make check && npm run build && npm run verify:seo`; manual pass in `npm start` over theme toggle, search, mobile nav, TOC, language switch, playground, schema designer.
- [ ] **Step 5: Commit** `git commit -m "docs: SEO setup guide and performance results"`
