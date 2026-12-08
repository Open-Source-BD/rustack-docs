# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

Bilingual (English `en` / Bangla `bn`) documentation site for Rust backends (Axum 0.8, SeaORM 2.0, PostgreSQL). Next.js 16.5 + React 19, **fully static export** (`output: "export"`, `trailingSlash: true`) to `out/`; no server runtime in production. Next.js APIs in this version differ from training data: read `node_modules/next/dist/docs/` before writing Next code.

## Commands

Node 24 (`.nvmrc`). Use npm (`package-lock.json` is canonical; `yarn.lock` is incidental).

```bash
npm run dev                     # http://localhost:3000 (predev generates app/scheme.css + copies PGlite to public/pglite)
npm run build                   # next build → out/, then Pagefind index (search only works on a build)
npm start                       # serve out/ on :4000
npm run lint                    # eslint
npm run typecheck               # next typegen && tsc --noEmit  (typegen produces the global PageProps<...> types)
npm run verify:playground       # runs every playground SQL example against a fresh in-process PGlite
npm run verify:schema-designer  # validates generated DDL for the 3 schema templates in PGlite
npm run check:schema-designer-ui # after a build (Chrome, port 4000 free): headless checks of the designer workbench layout and behaviour
npm test                        # node:test unit tests in tests/ (site URL, SEO helpers, git dates)
npm run verify:seo              # after a build: checks out/ (canonical, hreflang, OG, JSON-LD, robots, sitemap, noindex); reads NEXT_PUBLIC_SITE_URL and .env; EXPECT_SITE_URL, EXPECT_INDEXABLE override
make check                      # lint, typecheck, both verify scripts (no build, no npm test)
make verify-seo                 # build + verify:seo
npm run measure:perf -- --label <name> [--with-playground]   # pinned Lighthouse (mobile, median of 3) -> docs/superpowers/specs/perf-baseline.md; port 4000 must be free
```

Unit tests live in `tests/` (`node:test`); the `verify:*` scripts cover generators and built output. Rust code samples are verified separately:

```bash
cd examples/blog-api && docker compose up -d && cargo test -- --test-threads=1 && cargo build --examples
cd examples/snippets/axum && cargo build
cd examples/recipes && docker compose up -d --wait && docker compose wait s3-init && cargo test --workspace --all-features --locked
```

## Architecture

**Routing** (`app/`): two root layouts. `app/(root)/` is the `/` language picker (client-side redirect, since static export has no server redirects). `app/[lang]/` is the real site: `docs/[[...slug]]`, `playground`, `schema-designer`. `app/global-not-found.tsx` (with `experimental.globalNotFound`) serves the shared 404. Docs pages use `dynamicParams = false` + `generateStaticParams`, so every page must be enumerable at build time.

**Content pipeline**: a doc page exists only when its slug is in `lib/nav.ts` (single source of truth for sidebar, prev/next, breadcrumbs, levels) **and** `content/en/<slug>.mdx` exists. `lib/content.ts` reads frontmatter with gray-matter and falls back to English when `content/bn/<slug>.mdx` is missing (page shows a "not translated" notice). `lib/mdx.tsx` compiles MDX at build time via `@mdx-js/mdx` `evaluate` (not `@next/mdx`) with custom remark plugins:
- `lib/remark-code-meta.ts` + `lib/highlight.ts`: fence meta (`title="..."`, `{1,3-5}`, `showLineNumbers`, `playground`) → Shiki-highlighted blocks. A ```` ```sql playground ```` fence adds a "Try it" link encoding the SQL into the playground URL hash.
- `lib/remark-heading-id.ts`: `## Heading \{#anchor}` keeps English anchors in Bangla pages. `lib/toc.ts` extracts the TOC from raw MDX.
- MDX components (`Callout`, `Steps`, `CodeGroup`, `Cards`, `PlaygroundLink`, …) live in `components/mdx/index.tsx` and are locale-aware. Internal links are written as `/docs/<slug>`; the locale prefix is added automatically.

UI strings go in `lib/i18n.ts`; site name/URLs/versions in `lib/site.ts`.

**Playground** (`lib/playground/`, `components/playground/`): real PostgreSQL in the browser via PGlite (WASM). `examples.ts` holds each example's SQL + equivalent SeaORM code; `seed.ts` holds the schema/data (mirrored in `examples/blog-api/playground-seed.sql`). When adding an example, also add its SeaORM code as a function in `examples/blog-api/examples/playground.rs`, then run `verify:playground`. `PlaygroundLink` throws at build time for an unknown example id. `lib/playground/workbench.ts` holds the pure workbench logic (examples order, auto-run rule). An example that changes data sets `mutates: true`, so it does not auto-run (`verify:playground` checks the flag). `npm run check:playground-ui` (needs a build, Chrome, port 4000 free) runs headless UI checks.

**Schema designer** (`lib/schema-designer/` model/templates/generators, `components/schema-designer/`): React Flow + dagre ER editor generating PostgreSQL DDL, SeaORM migrations and entities.

**Design system**: Expressive (Material 3). `components/expressive/*` and `lib/expressive/*` are vendored source from `npx @grenishrai/expressive add …`; use its tokens/utility classes (`text-title-large`, `bg-surface-container-low`, `rounded-shape-large`, …). Tailwind v4 runs through the `@tailwindcss/turbopack` loader configured in `next.config.ts`. Dark mode needs no JS: `scripts/build-scheme-css.mjs` copies the `.dark` block of `app/globals.css` into generated `app/scheme.css` (gitignored, do not edit) under `prefers-color-scheme` and `meta[name=color-scheme]` selectors. Change the palette with `npx @grenishrai/expressive theme --seed ...`, then rerun that script.

**Recipes** (`examples/recipes`, `content/{en,bn}/recipes/*.mdx`): a Cargo workspace with a `core` crate (`AppState`, `AppError`, `AuthUser`) and one crate per recipe; needs Postgres, S3 and Mailpit from its `docker-compose.yml`. Recipe code blocks are whole files or complete verbatim slices of the crate. Every `recipes/<name>` slug in `lib/nav.ts` needs `examples/recipes/<name>/` plus both mdx files (`tests/recipes-nav.test.mts`); the `recipes` overview page has no crate.

**Examples** (`examples/blog-api`, `examples/snippets/*`): Rust projects every docs code block is taken from; doc code should keep compiling there.

## SEO

Site URL (`lib/site-url.ts`): `NEXT_PUBLIC_SITE_URL` wins; on Vercel `VERCEL_PROJECT_PRODUCTION_URL` is used; else `http://localhost:3000`. Indexable only when the URL is known and `VERCEL_ENV` is unset or `production`; otherwise `robots.txt` disallows all, every page is `noindex, nofollow`, and the build prints `[seo] Site is not indexable...`. Docker: build arg `NEXT_PUBLIC_SITE_URL`; Jenkins: env var in `Jenkinsfile`.

- `lib/seo.ts`: per-page metadata (canonical, hreflang, Open Graph). `lib/json-ld.ts`: TechArticle, BreadcrumbList, WebSite. `lib/git-dates.ts`: `lastmod` (needs full git history; Vercel's shallow clone gives none).
- `app/sitemap.ts` (en/bn/x-default alternates), `app/robots.ts`, `app/llms.txt/route.ts`: all `force-static`.
- `lib/og.tsx` + OG routes: `/<lang>/og/<slug>.png` and `/<lang>/og/site.png`. Bangla cards use English text (the renderer breaks Bengali conjuncts).
- Lazy dialogs: search and mobile nav load on first interaction via `components/docs/use-lazy-dialog.ts`. Keep them out of the initial bundle.
- Perf results and decisions: `docs/superpowers/specs/perf-baseline.md`. Search Console steps: README "Submit to Google".

## Deployment

Static `out/` must be served from a domain root (not a sub-path). Targets: Nginx on Ubuntu via `deploy/deploy.sh` (atomic releases, `make deploy` / `make rollback`), Docker (`Dockerfile`, Nginx), Vercel (`vercel.json`), or any static host. CI: `.github/workflows/ci.yml` and `Jenkinsfile` run lint, typecheck, both verify scripts, build, and `cargo build` of the examples.
