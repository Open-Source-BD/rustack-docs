# SEO & performance: design

Date: 2026-12-06 · Branch: `feat/seo-performance` · Approach: **A** (SEO foundations + measured performance fixes)

## Intent

Rustack Docs (bilingual en/bn, Next.js 16.5 static export) has not been submitted to Google yet and feels slow.
It will be deployed on Vercel first; a custom domain comes later. Make the site ready to submit to Google Search
Console the day it goes live, and make docs pages measurably faster, without changing the design.

## Goals

1. Every indexable page has correct canonical URL, `hreflang` alternates (en, bn, `x-default`), title,
   description, Open Graph + Twitter card with a preview image.
2. `sitemap.xml` (with language alternates) and `robots.txt` are generated at build time.
3. Doc pages carry JSON-LD: `TechArticle` + `BreadcrumbList`. Home carries `WebSite` (+ `Organization` is not
   needed; publisher is the site).
4. The site URL works with no domain yet: derived from Vercel at build time, overridable later by one env var.
5. Docs pages ship measurably less JavaScript and load faster, verified by before/after Lighthouse on a production
   build (`npm run build && npm start`), mobile profile, on 3 representative pages: `/en/`, `/en/docs/axum/routing/`,
   `/bn/docs/tutorial/crud/`.
6. AI-search readiness: `/llms.txt` listing every doc page (title, description, URL) per language.
7. A short how-to for submitting to Google Search Console after the domain is set.

## Non-goals

- Content rewriting, keyword research, link building.
- Redesign or replacing the Expressive design system (that was approach C).
- Optimizing the playground / schema designer pages beyond what falls out of shared fixes (they are app-like and
  legitimately heavy; they must not regress).
- Analytics / RUM setup.

## Anti-goals (failure even if it "works")

- Any visual or interaction regression on docs pages (theme toggle, search, mobile nav, TOC, language switch).
- Shipping canonical URLs or a sitemap that point to a placeholder domain (`docs.rustack.dev`) or to a
  per-deployment preview URL on production.
- Preview deployments getting indexed.
- A performance "fix" that does not show up in the before/after measurement: revert it rather than keep it.
- Breaking the static export (no request-time APIs; `out/` must stay plain static files).

## Constraints

- `output: "export"`, `trailingSlash: true`: metadata routes (`sitemap.ts`, `robots.ts`, `opengraph-image.tsx`,
  `llms.txt` route handler) must prerender as Static (`○` in the build output); route handlers need
  `export const dynamic = "force-static"` (see `node_modules/next/dist/docs/app/guides/static-exports.md`).
- Two root layouts (`app/(root)`, `app/[lang]`), so site-wide metadata routes live at `app/` top level.
- Read the version-matched Next docs in `node_modules/next/dist/docs/` before writing Next code (AGENTS.md).
- `make check` (lint, typecheck, verify:playground, verify:schema-designer) and `npm run build` must pass.

## Approaches considered

- **A. SEO foundations + measured performance fixes (chosen).** Complete technical SEO now; performance changes
  driven by a baseline measurement, each kept only if it measurably helps. Keeps the current UI.
- **B. SEO only, performance later.** Fastest to "submittable" but ignores the stated slowness.
- **C. Deep performance rework.** Replace client-side Expressive components on docs pages with CSS/no-JS
  equivalents. Largest JS reduction but big UI code churn and risk of look/feel changes.

Chosen: A, by the user.

## Design

### 1. Site URL resolution (`lib/site.ts`)

`site.url` becomes computed at build time, first match wins:

1. `NEXT_PUBLIC_SITE_URL` (set once the custom domain exists),
2. `https://${VERCEL_PROJECT_PRODUCTION_URL}` (Vercel system env, available at build time, stable across deploys),
3. `http://localhost:3000` (local).

*Builder's call (reviewed):* the site is **indexable only when a real URL is known** (rule 1 or 2). The Nginx,
Docker and Jenkins builds have no Vercel env, so without `NEXT_PUBLIC_SITE_URL` they get `robots.txt`
`Disallow: /` and a `noindex` robots meta, and the build prints a warning. They are never indexed by accident
with localhost canonicals. To index them, pass `NEXT_PUBLIC_SITE_URL` (Docker build arg, Jenkins env and
`deploy.sh` get the plumbing for it). Rule: indexable = URL known AND (`VERCEL_ENV` unset or `production`).

No trailing slash in the stored value. `metadataBase` uses it. Document the variable in `.env.example`, README
"Deploy → Vercel", and CLAUDE.md. `site.repo` / `editBase` placeholders stay as is (out of scope, flagged to user).

### 2. Indexing controls

- `app/robots.ts`: allow all, point to `${site.url}/sitemap.xml`. When `VERCEL_ENV` is set and is not
  `production`, emit `Disallow: /` instead (preview deploys must not be indexed).
- `app/sitemap.ts`: every doc page in both locales + `/en/`, `/bn/`, playground, schema-designer; each entry has
  `alternates.languages` for en/bn. Exclude `/` (language picker, already noindex) and 404.
- `lastModified` (*builder's call, reviewed*): from git (`git log -1 --format=%cI -- <file>`) only when the
  history is trustworthy (not shallow, file has a commit). Otherwise **omit** it: no mtime fallback, since on
  Vercel/Docker mtime is the checkout time and would stamp every page with the build date. Same date feeds JSON-LD
  `dateModified` (omitted likewise). A Bangla page that falls back to English uses the English file's date. No
  visible "last updated" date is added to pages (that would be a design change).

### 3. Per-page metadata

Shared helper (e.g. `lib/seo.ts`) that builds `alternates` (canonical + `languages` incl. `x-default` → the `en`
URL) so every page type uses it: home, docs, playground, schema-designer. Pages missing canonicals today
(home, playground, schema-designer) get them. Bangla pages that fall back to English content still canonicalize
to themselves (they have a Bangla UI shell); acceptable, revisit only if Search Console reports duplicates.

Open Graph: `siteName`, `locale` (`en_US` / `bn_BD`), `alternateLocale`, `url`, `type` (`article` for docs,
`website` otherwise). Twitter: `summary_large_image`.

### 4. Preview images

Generated at build time with `ImageResponse` (`next/og`) via `opengraph-image.tsx` in `app/[lang]/` (site card)
and `app/[lang]/docs/[[...slug]]/` (per page: page title, section, level, site name). 1200×630 PNG, brand
colors from the Expressive tokens. Bangla titles need a Bengali font passed to `ImageResponse` (Satori does not
accept woff2; load a `.ttf`/`.woff` from a fontsource package or vendor one under `assets/`). Fallback if Bengali
shaping is unacceptable: Bangla pages use the English page title on the card.

### 5. Structured data

A small `<JsonLd>` server component (`<script type="application/ld+json">`, `<` escaped). Doc pages:
`TechArticle` (headline, description, inLanguage, dateModified, proficiencyLevel from `level`, url, isPartOf
WebSite) + `BreadcrumbList` matching the visible breadcrumb. Locale home: `WebSite`. No FAQ markup (no rich
result value). Validate with the `schema` skill's checks / Rich Results Test after deploy.

### 6. `llms.txt`

`app/llms.txt/route.ts`, `force-static`: title, one-line description, then per language a section listing each
doc page as `- [Title](absolute URL): description`, in nav order.

### 7. Performance

Step 0, **baseline**: production build, Lighthouse (mobile) on the 3 pages in Goal 5, plus JS bytes per page
(raw/gzip, from `out/`). The user does not know where the slowness was felt, so the baseline also records the
playground's first load (Lighthouse + bytes, incl. PGlite) and a note on `next dev` first-compile times. The fixes
below target docs pages. If the playground is the dominant problem, report it and propose a separate follow-up;
do not widen this scope. Save numbers in `docs/superpowers/specs/perf-baseline.md`. Current rough number:
~820 KB raw / ~260 KB gzip JS on a docs page; 184 KB HTML.

*Yardstick (builder's call, reviewed):* the deterministic gate is JS bytes (gzip) per page from `out/`;
Lighthouse (mobile, median of 3 runs) is a guard: a fix is kept if it cuts bytes without worsening LCP/TBT, or
improves LCP/TBT medians without adding bytes.

Candidate fixes, each measured after applying, kept only if it helps:

- **Server-render the static parts of the docs chrome.** Audit `"use client"` components used on docs pages
  (`components/docs/*`, Expressive `breadcrumb`, `button`, `ripple`, `tooltip`, `menu`, `dialog`, …); push
  `"use client"` down to the smallest interactive leaf; use `@phosphor-icons/react/ssr` icons wherever the
  component is server-rendered.
- **Load-on-interaction** for search dialog (and its Base UI dialog), mobile nav drawer, language menu: render a
  lightweight trigger, load the heavy part on first open/hover/focus (`next/dynamic` with `ssr: false` or a
  dynamic `import()`).
- **Fonts:** load Noto Sans Bengali only in the `bn` layout (import its CSS from a bn-only place, or via a
  `lang`-scoped stylesheet), preload the primary Latin Inter subset; keep `font-display: swap`. Check Latin
  subsets of JetBrains Mono are only requested when code is present (unicode-range already limits downloads).
- **HTML weight:** check whether the 184 KB is duplicated Shiki markup in the RSC payload; reduce if cheap
  (e.g. emit highlighted code once).
- **Caching:** Vercel already serves `/_next/static/*` immutable; add long-lived cache headers for `/pagefind/*`
  fragments only if safe (pagefind filenames are content-hashed except the entry), and confirm fonts in
  `_next/static/media` are immutable.
- Nginx (`deploy/nginx/locations.conf`): mirror the same caching rules so non-Vercel deploys benefit.

Final: repeat the measurement, append the after numbers to `perf-baseline.md`.

### 8. Search Console guide

Add a short section to README (and Bangla SETUP if it covers deploy): set `NEXT_PUBLIC_SITE_URL`, redeploy, add
a Domain property in Search Console, verify by DNS TXT, submit `/sitemap.xml`, request indexing for `/en/` and
`/bn/`.

## Verification

- `make check` and `npm run build` pass; build table shows sitemap, robots, OG images, llms.txt as Static.
- Inspect `out/`: `sitemap.xml`, `robots.txt`, `llms.txt`, OG PNGs exist; sample pages contain canonical,
  hreflang (incl. x-default), OG/Twitter tags, valid JSON-LD (parse it).
- Run the `web-quality-audit` skill's `analyze.sh` on `out/` before and after; no new issues.
- Before/after Lighthouse numbers recorded; manual check of theme toggle, search, mobile nav, TOC, language
  switch, playground, schema designer in the production preview.

## Left to the builder

Exact component split for client/server boundaries, file names of helpers, OG card layout details, which
candidate performance fixes survive measurement, commit granularity.
