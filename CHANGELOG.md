# Changelog

All notable changes to this project are listed here. Versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Project

- Licensed under MIT OR Apache-2.0.
- README rewritten: screenshots, audience, features, tech stack, contents, help and license.
- Added CONTRIBUTING.md (with a Bangla translation guide), CODE_OF_CONDUCT.md (Contributor Covenant 2.1),
  SECURITY.md, and issue and pull request templates.

### Query playground

- Results: one tab per query result with its row count, the statement above it, typed column headers,
  single values shown large, and Copy as CSV. Messages counts each statement's own rows.

## [0.1.0] - 2026-12-06

First public release.

### Docs

- 27 pages in English and Bangla: introduction, installation, quickstart, project structure, Rust, Axum,
  SeaORM, PostgreSQL, a step-by-step tutorial, production and reference.
- Every code block comes from code that compiles in `examples/blog-api` and `examples/snippets/*`.
- Pagefind search, dark mode without JavaScript, learning levels, prev/next and breadcrumbs.
- Bangla pages fall back to English with a notice when a page is not translated yet.

### Query playground

- Real PostgreSQL in the browser (PGlite), seeded with the tutorial's blog data.
- 25 examples, each with its SQL and the equivalent SeaORM 2.0 code.
- Full-screen workbench: examples list, editor, results and schema panels that fold to a rail; mobile tabs.
- Examples run on their own once the database is ready, except those that change data.
- Error position underlined in the editor; Reset database; share links that keep the query in the URL.

### Schema designer

- Visual ER editor: tables, columns, foreign keys by dragging or from the Inspector.
- Templates (Blog, E-commerce, Empty), auto layout, undo/redo, JSON import/export, autosave.
- Live output: PostgreSQL DDL, SeaORM 2 migration and entities, JSON; "Run in playground".
- Workbench layout: Tables panel, canvas, Inspector, resizable code drawer; mobile tabs.

### SEO and performance

- Canonical URLs, hreflang, Open Graph images, JSON-LD, sitemap, robots.txt and llms.txt.
- Pages are indexed only on the production URL; previews are `noindex`.
- Search and mobile navigation load on first use; long-lived caching for hashed assets.

### Deployment

- Static export served by Nginx (Ubuntu script with atomic releases and rollback), Docker, Vercel or any static host.
- CI on GitHub Actions and Jenkins.

[Unreleased]: https://github.com/Open-Source-BD/rustack-docs/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Open-Source-BD/rustack-docs/releases/tag/v0.1.0
