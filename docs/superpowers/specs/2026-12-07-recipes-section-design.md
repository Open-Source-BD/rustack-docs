# Recipes: task-based guides for every common backend need

Status: draft for approval (builder check done) · 2026-12-07

## Intent and the why

Laravel and NestJS docs are useful mid-project because they cover what almost every backend needs
(validation, authorization, uploads, mail, queues, scheduling, caching, …) and show, per task, how to
add it. rustack-docs is organised by library (Axum, SeaORM, PostgreSQL) plus one tutorial, so a reader
who asks "how do I add file uploads to my app?" has nowhere to land.

**Reader:** a developer with a working Axum + SeaORM app who now needs one more capability. They arrive
from search or the sidebar, read one page, and want working code in their project in about 20 minutes.
They may never have read the tutorial.

**Success:** for every task on the list below, one page that gets that reader from "need it" to "working,
tested, production-safe" without leaving the page except for linked prerequisites; and code that is
proven to work because CI runs its tests against real services.

## Goals

- A new **Recipes** section: one page per task, ~26 pages across three tiers, every page in `en` and `bn`.
- Useful at every level: each recipe starts with the simplest version that works, then hardens it.
- Every code block on a recipe page comes from a Rust crate that compiles and whose integration tests
  pass in CI against real Postgres / S3 / SMTP / Redis.
- Production grade: no `unwrap()`/`expect()` on request paths, errors through `AppError`, tracing on
  every boundary, limits and timeouts set explicitly, secrets from config, security notes per page.

## Non-goals

- Not a crate comparison site. One pick per task (user decision); alternatives get a short note.
- Not replacing the library sections or the Blog API tutorial; recipes link to them.
- No new site features (no new MDX components unless a recipe can't be written without one).
- No GraphQL, gRPC, microservice orchestration, or frontend topics.

## Anti-goals (failure even if it "works")

- Code on the page that differs from the code that is tested.
- Tests that mock the external service so the real integration is never exercised.
- Recipes that only work inside one giant app and can't be lifted into the reader's project.
- Making `examples/blog-api` (the beginner tutorial) harder to read.
- A page that is a wall of code without the "when you need this / what you'll build" framing.

## Constraints (from the project)

- Static Next.js export; a page exists only when its slug is in `lib/nav.ts` and
  `content/en/<slug>.mdx` exists. `bn` falls back to `en` with a notice if missing.
- Docs code blocks must keep compiling in `examples/` (CLAUDE.md).
- Stack is fixed: Axum 0.8, SeaORM 2, PostgreSQL 18, tower-http 0.7, Rust edition 2024.
- The existing conventions readers already learned: `AppState { db, config }`, one `AppError` enum with
  `IntoResponse`, `Config::from_env()`, `routes/` modules, in-process tests via `tower::ServiceExt::oneshot`.

## Approaches considered

- **A. Grow `examples/blog-api` to contain every feature.** Shows features together, but buries the
  beginner tutorial, couples all recipes' tests, and makes "copy just uploads" hard.
- **B. One fully separate mini-app per recipe.** Easy to copy, but `AppState`/`AppError`/config/test
  harness duplicated ~26 times and drifting apart.
- **C. A recipes Cargo workspace: one shared `core` crate + one crate per recipe.** ← **chosen by the user.**
  Each recipe is small and isolated, all share one set of conventions, tests run against real services,
  CI can test each crate alone, and the tutorial stays untouched. Cost: more CI setup, and pages must
  state which `core` pieces they assume.

Crate choice approach: **one opinionated pick per task** with an "Alternatives" note (user decision;
rejected: comparison-table-first pages, which slow the mid-task reader).

## Design

### 1. Site structure

New nav section **Recipes** (`bn`: "রেসিপি") placed after "Tutorial: Blog API" and before the library
sections. It is one flat section (the nav model has no sub-groups); items are listed in tier order
below. *(Builder-check call: no sidebar sub-headings, so no nav or sidebar UI changes; the landing page
is where the tiers are shown.)* Slugs: `recipes/<name>`.
Each page sets `level` (beginner / intermediate / advanced) in nav and frontmatter as today.

A landing page `recipes` (index) lists every recipe as `LinkCard`s grouped by tier, so the reader can
scan "what's available".

The Introduction page and `learningPaths` gain recipe entries where they fit a level.

### 2. Recipe list and picks

Versions are the latest at time of writing; the plan must confirm each compiles with Axum 0.8 / SeaORM 2
before the page is written (see Risks).

**Tier 1: almost every project**

| Slug | Recipe | Pick | Level |
|---|---|---|---|
| `recipes/validation` | Request validation with field errors | `validator` 0.21 + `ValidatedJson<T>` extractor (already used in blog-api) | beginner |
| `recipes/pagination` | Pagination, filtering, sorting | SeaORM `Paginator` + `Query<ListParams>`; offset and cursor variants | beginner |
| `recipes/authorization` | Roles and ownership checks | plain code: `CurrentUser` extractor + policy functions | intermediate |
| `recipes/file-uploads` | Uploads to local disk / S3 | Axum `Multipart` + `object_store` 0.14 | intermediate |
| `recipes/email` | Sending templated email | `lettre` 0.11 + `minijinja` 3 | intermediate |
| `recipes/background-jobs` | Background jobs with retries | `apalis` 1.x + `apalis-postgres` | advanced |
| `recipes/scheduled-tasks` | Cron-style scheduled tasks | `tokio-cron-scheduler` 0.15 | intermediate |
| `recipes/http-hardening` | CORS, timeouts, compression, body limits, request IDs | `tower-http` 0.7 | beginner |
| `recipes/rate-limiting` | Per-IP and per-user rate limits | `tower_governor` 0.8 | intermediate |
| `recipes/health-shutdown` | Health/readiness checks and graceful shutdown | Axum + Tokio built-ins | beginner |

**Tier 2: common, not day one**

| Slug | Recipe | Pick | Level |
|---|---|---|---|
| `recipes/caching` | Caching (in-process, then Redis) | `moka` 0.12, `fred` 10 | intermediate |
| `recipes/openapi` | OpenAPI / Swagger UI | `utoipa` 6 + `utoipa-axum` | intermediate |
| `recipes/email-verification` | Email verification and password reset | builds on email + signed, expiring, single-use tokens | intermediate |
| `recipes/social-login` | Google / GitHub login | `oauth2` 5 | advanced |
| `recipes/soft-deletes` | Soft deletes and automatic timestamps | SeaORM `ActiveModelBehavior` | beginner |
| `recipes/realtime` | WebSockets and Server-Sent Events | Axum built-ins + `tokio::sync::broadcast` | intermediate |
| `recipes/webhooks` | Receiving webhooks with signature checks | `hmac` + `sha2` | intermediate |
| `recipes/idempotency` | Idempotency keys for POST | Postgres table + middleware | advanced |

**Tier 3: specialised**

| Slug | Recipe | Pick | Level |
|---|---|---|---|
| `recipes/full-text-search` | Full-text search | Postgres `tsvector` + GIN index via SeaORM | intermediate |
| `recipes/events` | Domain events and `LISTEN/NOTIFY` | Postgres + `sqlx` listener | advanced |
| `recipes/multi-tenancy` | Multi-tenancy | `tenant_id` scoping, then row-level security | advanced |
| `recipes/audit-log` | Audit log of who changed what | SeaORM hooks + audit table | advanced |
| `recipes/transactions` | Transactions and the outbox pattern | SeaORM transactions + outbox table | advanced |
| `recipes/api-i18n` | Localised API error messages | `Accept-Language` extractor + message catalogue | intermediate |

### 3. Page template

Every recipe page uses these H2s, in this order (with `\{#anchor}` English anchors in `bn`):

1. **When you need this**: one paragraph, plus a "You'll need" list linking prerequisites
   (e.g. "`AppState` with a `DatabaseConnection`" → `/docs/axum/state`).
2. **What you'll build**: the end result in one or two lines (endpoint, behaviour) and, where useful,
   a `curl` showing it.
3. **Add the crates**: the `Cargo.toml` lines with exact versions and features.
4. **Steps**: `<Steps>`; each step names the file it adds or changes (`title="src/…"`). The first
   steps give the simplest working version.
5. **Make it production-ready**: the hardening step(s): limits, retries, timeouts, tracing fields,
   failure modes, security. Beginners can stop before this section.
6. **Test it**: the integration test from the recipe crate, and how to run it.
7. **Production notes**: a short checklist (`<Callout>`s for the sharp edges).
8. **Alternatives**: other crates, one line each on when you'd choose them.

### 4. Example code: `examples/recipes/` workspace

```
examples/recipes/
  Cargo.toml              workspace; shared [workspace.dependencies] pins every version once
  Cargo.lock              committed
  docker-compose.yml      postgres:18, SeaweedFS (S3 API), mailpit, redis (fixed image tags)
  .env.example
  README.md               how to run everything
  core/                   recipes-core crate
    src/state.rs          AppState { db, config } (same shape as blog-api)
    src/error.rs          AppError (same variants as blog-api, extended)
    src/config.rs         Config::from_env()
    src/telemetry.rs      tracing setup
    src/auth.rs           JWT issue/verify + `CurrentUser` extractor (same scheme as the tutorial)
    src/testing.rs        test harness (behind a `testing` feature)
  validation/             one crate per recipe: src/lib.rs (router + code), tests/*.rs
  file-uploads/
  …
```

- Each recipe crate exposes `pub fn router(state: AppState) -> Router` (plus whatever else the recipe
  needs) and is the single source of every code block on its page. Page code blocks are copied from it
  verbatim (with `title=` set to the reader-facing path).
- `core` mirrors the blog-api conventions so code drops into a reader's app unchanged. When a recipe
  needs a new state field or error variant, the page shows that addition explicitly; `core` keeps
  recipe-specific fields out of the shared `AppState` by having recipes define their own state struct
  that wraps or extends it (builder decides the exact mechanism, but pages must show what the reader
  adds to *their* `AppState`).
- Tables a recipe needs come from SeaORM migrations inside that recipe crate.
- **Authentication lives in `core`** *(builder-check call)*: the JWT + `CurrentUser` extractor taught in
  `tutorial/auth`, so recipes that need a signed-in user (authorization, per-user rate limits,
  idempotency, multi-tenancy, audit log, email verification) stay independent of each other. Pages
  list "a `CurrentUser` extractor" as a prerequisite linking to `tutorial/auth`. Recipe crates depend
  only on `core`, never on each other.

### 5. Testing standard

- Integration tests call the real router in-process (`oneshot`, as in blog-api) and talk to **real**
  services from `docker-compose.yml`: Postgres, SeaweedFS (S3 API; the official MinIO image is no longer published), Mailpit (SMTP + HTTP API to read the
  sent mail), Redis. No mocking of those services.
- **Isolation:** the harness creates a fresh, uniquely named Postgres database per test (and drops it
  after), so tests run in parallel. S3 tests use a unique bucket/prefix per test; Mailpit tests match
  on a unique recipient.
- Each recipe's tests cover: the happy path, validation/permission failures, and at least one failure
  mode the "production-ready" step handles (oversized upload, retry after a failing job, rate limit hit,
  expired token, bad signature, …).
- Third-party identity providers *(builder-check call)*: `social-login` tests against a local OIDC
  provider container (`mock-oauth2-server`) added to docker-compose. It speaks the real OAuth 2 /
  OIDC protocol, so the redirect, `state`/PKCE check, code exchange and token validation are all
  exercised; only the provider is local. Any later recipe that talks to a third party follows the same
  rule: a local container that speaks the real protocol, or the recipe is not added.
- Time-dependent recipes (scheduling, token expiry, jobs) make time injectable so tests don't sleep.
- `cargo clippy --all-targets -- -D warnings` and `cargo fmt --check` must pass.

### 6. CI

- New `recipes` job in `.github/workflows/ci.yml`: service containers for Postgres, SeaweedFS, Mailpit,
  Redis and mock-oauth2-server; `cargo fmt --check`, `cargo clippy`,
  `cargo test --workspace --locked` in `examples/recipes`; `rust-cache` keyed on that workspace.
- `Jenkinsfile` *(builder-check call)*: adds `cargo fmt --check`, `cargo clippy` and
  `cargo build --workspace --all-targets` for `examples/recipes`, skipped when `cargo` is missing, as
  today. It does not run the integration tests (agent Docker availability is unknown); GitHub CI is
  the gate for those.
- A site-side check (node script, run in CI) that every recipe page in `nav.ts` has a matching crate
  in `examples/recipes/`. Keeping code blocks in sync with crate source is reviewed by hand in each
  task's review, as today.

### 7. Translation

`en` and `bn` ship together per recipe. Code and identifiers stay English; prose, headings and
callouts are translated; H2 anchors stay English via `\{#anchor}`.

### 8. Delivery order

Three phases, each with its own implementation plan, built in order:

1. **Foundation + Tier 1:** workspace, `core`, docker-compose, CI job, nav section, landing page,
   then the ten Tier 1 recipes.
2. **Tier 2:** eight recipes.
3. **Tier 3:** six recipes.

Each recipe is one task: crate + tests + `en` page + `bn` page + nav entry.

## Risks

- **Crate compatibility:** `apalis-postgres` and `sqlx` listener recipes must use an `sqlx` version
  compatible with SeaORM 2's; `utoipa-axum` and `tower_governor` must support Axum 0.8. The plan verifies
  each with a compile spike before writing the page and swaps the pick (recording why) if one fails.
- **CI time:** service containers and many crates. Shared `target/` via the workspace and `rust-cache`
  keep it bounded; if the job exceeds ~15 minutes, split per tier.
- **Size:** ~26 pages × 2 languages. Phased delivery keeps each plan reviewable.

## Left to the builder

- Exact mechanism for recipe-specific state on top of `AppState`.
- Test-harness API shape, as long as it provides per-test database isolation.
- Migration layout per recipe crate.
- Fixed image tags for SeaweedFS, Mailpit and Redis.
