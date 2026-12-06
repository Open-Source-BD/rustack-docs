# Rustack Docs

[![CI](https://github.com/Open-Source-BD/rustack-docs/actions/workflows/ci.yml/badge.svg)](https://github.com/Open-Source-BD/rustack-docs/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Open-Source-BD/rustack-docs)](https://github.com/Open-Source-BD/rustack-docs/releases)

**Live site:** https://rustack-docs.vercel.app · **Repository:** https://github.com/Open-Source-BD/rustack-docs

Bilingual (English / বাংলা) documentation site for building backends with **Rust, Axum 0.8, SeaORM 2.0 and PostgreSQL**.
27 pages in each language, a tutorial that builds a real blog API, an in-browser PostgreSQL playground and a
visual schema designer. Built with Next.js 16 (static export), the [Expressive](https://github.com/Grenish/expressive) Material 3 design system,
MDX content, Shiki highlighting and Pagefind search. Front-end patterns follow Chrome's Modern Web Guidance
(no-JS dark mode via `color-scheme`, accessible TOC, responsive tables).

## Quick start

Requirements: **Node.js 24** (22.12+ also works; see `.nvmrc`). Docker is optional.

```bash
git clone https://github.com/Open-Source-BD/rustack-docs.git && cd rustack-docs
make help                 # list every task
```

| Goal | Command | Open |
| --- | --- | --- |
| Develop (hot reload) | `make dev` (= `npm ci && npm run dev`) | http://localhost:3000 |
| Production build + preview | `make build && make preview` | http://localhost:4000 |
| Run in Docker (no Node needed) | `make docker-up` (= `docker compose up -d --build`) | http://localhost:8080 |
| Docs + Blog API + PostgreSQL | `make docker-api` (creates `.env` with a random `JWT_SECRET`) | :8080 and :3000/health |
| Verify everything | `make check` | |

Without `make` (Windows): `npm ci`, then `npm run dev` / `npm run build` / `npm start`.
Search (Pagefind) only works on a build (`make build && make preview`), not in `npm run dev`.

## Layout

| Path | What |
| --- | --- |
| `content/en/**/*.mdx`, `content/bn/**/*.mdx` | Pages. Same path in both languages. A missing Bangla page falls back to English with a notice. |
| `lib/nav.ts` | Sidebar, page order (prev/next), level of each page, learning paths |
| `lib/i18n.ts` | UI strings per language |
| `lib/site.ts` | Site name, URLs, versions shown in the footer |
| `components/mdx/index.tsx` | MDX components: `Callout`, `Steps`/`Step`, `CodeGroup`, `Cards`/`LinkCard`, `Compare`, `Kbd`, `LevelBadge` |
| `components/docs/*` | Header, sidebar, TOC, search, theme toggle, language switch |
| `components/expressive/*`, `lib/expressive/*` | Expressive components (owned source, from `npx @grenishrai/expressive add …`) |
| `examples/blog-api` | The tutorial project. Every code block in the docs comes from code that compiles here |
| `examples/snippets/*` | Small crates that compile the Axum, observability and quickstart snippets |

## Writing a page

1. Add the slug, titles (`en`/`bn`) and level to `lib/nav.ts`.
2. Create `content/en/<slug>.mdx` (and `content/bn/<slug>.mdx`):

````mdx
---
title: Page title
description: One sentence shown under the title and in search results.
level: beginner          # beginner | intermediate | advanced
prerequisites:
  - Another page
---

## A section

```rust title="src/main.rs" {2}
fn main() {
    println!("highlighted line");
}
```

<Callout type="tip" title="Tip">note | tip | success | warning | danger</Callout>
````

- Link to other pages as `/docs/<slug>`; the current language is added automatically.
- Translated headings can keep the English anchor: `## পারফরম্যান্স \{#performance}`.
- Code fence meta: `title="file.rs"`, `{1,3-5}` highlights lines, `showLineNumbers`.

## Schema designer

`/en/schema-designer/` is a visual ER editor built with free MIT libraries:
[React Flow](https://reactflow.dev) (`@xyflow/react`) for the canvas and
[dagre](https://github.com/dagrejs/dagre) for auto layout.

On desktop it is a full-screen workbench, like the playground:

- **Tables** panel (left): every table with its column count, Add table, and the templates (Blog, E-commerce, Empty).
- **Canvas** (centre): drag tables, drag from a column's right dot to another table's column to make a foreign key.
  Auto layout, undo/redo (Ctrl+Z / Ctrl+Shift+Z), and JSON import/export in the ⋮ menu.
- **Inspector** (right): the selected table or relation. Columns are compact rows that expand to edit name, type,
  flags, default and references (the keyboard-friendly way to add a foreign key). Checks list problems; click one
  to jump to its table.
- **Code drawer** (bottom): live PostgreSQL DDL, a SeaORM 2 migration, SeaORM 2 entities and JSON, with copy and
  download. Drag it taller, or fold it away. "Run in playground" opens the DDL in an **empty** PGlite database
  (`#empty=1&sql=…`).

Both side panels fold to a thin rail; panel and drawer sizes are remembered. Below 1280px the Inspector starts
folded and opens when you pick a table. On phones the page switches to Diagram / Tables / Code tabs.
The schema autosaves to `localStorage` (key `rustack-schema-designer:v1`).

Code: `lib/schema-designer/*` (model, templates, generators, workbench helpers), `components/schema-designer/*`.

```bash
npm run verify:schema-designer     # validates + runs generated SQL in PGlite for the 3 templates
npm run check:schema-designer-ui   # after a build: drives the page in headless Chrome (layout, panels, keyboard)
```

## Query playground

`/en/playground/` and `/bn/playground/` run **real PostgreSQL 19 in the browser** with
[PGlite](https://pglite.dev) (WebAssembly), seeded with the tutorial's blog data
(users, posts, tags, post_tags). Each example shows the SQL and the equivalent SeaORM 2.0 code.

The page is a full-screen learning workbench: pick an example from the list (or step with `[` and `]`, previous and next),
read what it teaches, and edit the SQL. Examples run on their own once the database is ready, except those that change
data (they carry `mutates: true` and wait for Run, with a note). Reset database restores the sample data; Copy link shares
the current example or SQL in the URL hash. `npm run check:playground-ui` drives the built site in headless Chrome to check the layout and behaviour.

| Path | What |
| --- | --- |
| `lib/playground/examples.ts` | Examples: id, category, EN/BN title and description, SQL, SeaORM code |
| `lib/playground/seed.ts` | Schema + sample data (also in `examples/blog-api/playground-seed.sql`) |
| `components/playground/*` | UI: CodeMirror 6 editor (PostgreSQL dialect, schema autocomplete), results, schema panel |
| `scripts/copy-pglite.mjs` | Copies PGlite's wasm/data into `public/pglite` (runs before dev/build; only the playground loads it) |

Link to it from docs:

````mdx
<PlaygroundLink example="posts-with-tags" />

```sql playground
SELECT * FROM posts WHERE published;
```
````

Share links keep the query in the URL hash (`#example=<id>` or `#sql=<base64url>`), so nothing is sent to a server.

Verify after editing examples:

```bash
npm run verify:playground                       # every SQL example on a fresh PGlite database
cd examples/blog-api && psql … -f playground-seed.sql && cargo run --example playground   # every SeaORM snippet
```

When you add an example, add its SeaORM code as a function in `examples/blog-api/examples/playground.rs` too.

## Theme

The palette is generated from one seed color. To change it:

```bash
npx @grenishrai/expressive theme --seed "#C2410C" --variant tonal-spot
node scripts/build-scheme-css.mjs   # also runs automatically before dev/build
```

## Deploy

`npm run build` produces `out/`: plain static files, no Node server in production.
The site must be served from the **root of a domain or subdomain** (e.g. `docs.example.com`), not a sub-path.
`/` picks English or Bangla from the browser language (falls back to `/en/`).

### A. Ubuntu 24.04 server with Nginx (recommended)

```bash
# 1. On the server, once (DNS for the domain must point to it for HTTPS):
sudo bash deploy/ubuntu/setup-server.sh docs.example.com you@example.com

# 2. On your machine or CI, every release:
make env                      # then set DEPLOY_HOST=deploy@your-server in .env
make deploy                   # build, rsync to a new release dir, switch atomically
make rollback                 # back to the previous release if needed
```

Releases live in `/var/www/rustack-docs/releases/<timestamp>`; `out` is a symlink to the live one (5 are kept,
unchanged files are hard-linked so each deploy only uploads what changed).

### B. Docker

```bash
docker build -t rustack-docs .
docker run -d -p 8080:80 --restart unless-stopped rustack-docs
```

The image is Nginx serving the static build (`deploy/nginx/default.conf`), with `/healthz` for health checks.
Put it behind your existing reverse proxy / load balancer for TLS.

### C. Any static host

`make zip` creates `rustack-docs-static.zip` from `out/`. Upload it to Netlify (drag and drop), Cloudflare Pages,
S3 + CloudFront, or cPanel `public_html`. Required: `.wasm` served as `application/wasm`, and
`/path/` resolving to `/path/index.html` (all of these do it by default).

### D. Vercel

Static export works on Vercel with no server functions; `vercel.json` sets the install/build commands and headers,
and `engines.node` pins Node 24.x.

- Dashboard: push to GitHub/GitLab, then *Add New → Project → Import*. Framework preset **Next.js**; leave the
  build/output settings on their defaults (from `vercel.json`).
- CLI: `npx vercel` (preview) / `npx vercel --prod` (production) from the project root.

Search, playground (PGlite) and schema designer all run in the browser. The Blog API (Rust) is not a Vercel
workload: run it with `docker compose --profile api` or on your own server.

### Site URL and indexing

Canonical URLs, the sitemap, hreflang and Open Graph all need the public site URL:

- `NEXT_PUBLIC_SITE_URL` (e.g. `https://docs.example.com`) wins when set.
- On Vercel, `VERCEL_PROJECT_PRODUCTION_URL` is used automatically, so the production domain works with no setup.
- Otherwise it falls back to `http://localhost:3000`.

The site is **indexable only** when the URL is known and `VERCEL_ENV` is unset or `production`. In every other
case (Vercel preview deploys, or a Docker/Jenkins build without the variable) `robots.txt` disallows everything,
every page gets `noindex, nofollow`, and the build prints `[seo] Site is not indexable...`. That is by design.
For Docker pass `--build-arg NEXT_PUBLIC_SITE_URL=https://docs.example.com`; for Jenkins set it as an env var in
the `Jenkinsfile`.

Generated at build time: `/sitemap.xml` (en, bn and x-default alternates; `lastmod` only with full git history, so
Vercel's shallow clone has none), `/robots.txt`, `/llms.txt`, Open Graph images at `/<lang>/og/<slug>.png` and
`/<lang>/og/site.png` (Bangla cards use English text because the image renderer breaks Bengali conjuncts), and
JSON-LD (TechArticle, BreadcrumbList, WebSite).

### Submit to Google

1. Vercel: Project, Settings, Environment Variables. Add `NEXT_PUBLIC_SITE_URL` for **Production** with your
   domain, then redeploy.
2. [Search Console](https://search.google.com/search-console): Add property, **Domain**, and verify with the DNS
   TXT record at your DNS provider.
3. Sitemaps: submit `https://<your-domain>/sitemap.xml`.
4. URL Inspection: inspect `/en/` and `/bn/`, then Request indexing.

Docker Compose passes `NEXT_PUBLIC_SITE_URL` from `.env` to the image build; set it there before `docker compose up -d --build`, or the site ships noindexed.

Check a build locally with `make verify-seo`, or after any build with
`npm run verify:seo` (it reads the same `NEXT_PUBLIC_SITE_URL` / `.env`; `EXPECT_SITE_URL` and `EXPECT_INDEXABLE=1|0` override).

### CI/CD

- `Jenkinsfile`: install, lint, typecheck, verify generators, (cargo build if Rust is on the agent), build, then
  `deploy/deploy.sh` on `main` using the SSH credential `rustack-deploy`.
- `.github/workflows/ci.yml`: the same checks on GitHub Actions; the built site is uploaded as an artifact.

| File | Purpose |
| --- | --- |
| `Dockerfile`, `.dockerignore` | Node 24 build stage, Nginx 1.30 runtime |
| `docker-compose.yml`, `.env.example` | Docs; `--profile api` adds PostgreSQL 18 + the Blog API |
| `deploy/nginx/*.conf` | Container config, server config, shared `locations.conf` (caching, `/healthz`, 404) |
| `deploy/ubuntu/setup-server.sh` | One-time server setup: nginx, site, web root, Let's Encrypt |
| `deploy/deploy.sh` | Build + atomic upload + rollback |

## Verify the code samples

```bash
cd examples/blog-api && docker compose up -d && cargo test -- --test-threads=1 && cargo build --examples
cd ../snippets/axum && cargo build
```

## Contributing

Issues and pull requests are welcome at https://github.com/Open-Source-BD/rustack-docs.

1. Fork, create a branch, make your change.
2. Run `make check` and `npm test`. For UI changes also run `npm run build`, then `npm run check:playground-ui`
   and `npm run check:schema-designer-ui`.
3. Keep both languages in step: a new page or UI string needs English and Bangla (`content/bn`, `lib/i18n.ts`).
4. Code in the docs must compile in `examples/` (see above).

## Releases

Versions follow [Semantic Versioning](https://semver.org). Changes are listed in [CHANGELOG.md](CHANGELOG.md),
and each version is published on the [Releases](https://github.com/Open-Source-BD/rustack-docs/releases) page.
