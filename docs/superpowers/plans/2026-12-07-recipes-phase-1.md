# Recipes Phase 1 (Foundation + Tier 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Recipes docs section with its tested example workspace and the ten Tier 1 recipes, each in `en` and `bn`.

**Architecture:** A new Cargo workspace `examples/recipes/` with a shared `recipes-core` crate (config, errors, state, telemetry, JWT auth, test harness) and one crate per recipe. Each recipe crate exposes a router and is the only source of the code on its docs page. Integration tests call the router in-process and use real Postgres, SeaweedFS (S3 API) and Mailpit from one `docker-compose.yml`. GitHub CI runs those tests. Docs pages are MDX under `content/<locale>/recipes/` and are registered in `lib/nav.ts`.

**Tech Stack:** Rust 2024, Axum 0.8, SeaORM 2, PostgreSQL 18, tower-http 0.7, validator 0.21, object_store 0.14, lettre 0.11, minijinja 3, apalis 1.x + apalis-postgres, tokio-cron-scheduler 0.15, tower_governor 0.8; Next.js MDX site (existing).

**Spec:** `docs/superpowers/specs/2026-12-07-recipes-section-design.md`

## Global Constraints

- Stack: Axum 0.8, SeaORM 2 (`sqlx-postgres`, `runtime-tokio-rustls`), PostgreSQL 18, tower-http 0.7, edition 2024. Pin every version once in `[workspace.dependencies]`, and commit `Cargo.lock`.
- Recipe crates depend only on `recipes-core`, never on each other.
- No `unwrap()`/`expect()` outside tests and `main`. Every handler returns `Result<_, AppError>`.
- The error body is always JSON `{ "error": string }`, plus `"fields"` for validation errors. SQL and internal details are never sent to clients.
- Tests use real services (Postgres, SeaweedFS S3, Mailpit). Mocks for those services are not allowed.
- Each test gets its own Postgres database (harness), so the suite runs in parallel. No `--test-threads=1`.
- `cargo fmt --check` and `cargo clippy --workspace --all-targets -- -D warnings` pass.
- Page code blocks are copied verbatim from the recipe crate. `title=` shows the reader-facing path (`src/...`).
- Page H2s, in order: When you need this · What you'll build · Add the crates · Steps · Make it production-ready · Test it · Production notes · Alternatives. Anchors: `when-you-need-this`, `what-youll-build`, `add-the-crates`, `steps`, `production-ready`, `test-it`, `production-notes`, `alternatives`. `bn` pages keep these English anchors with `\{#anchor}`.
- Each recipe ships `content/en/recipes/<name>.mdx` and `content/bn/recipes/<name>.mdx` together. Code and identifiers stay in English; prose is translated.
- Frontmatter: `title`, `description`, `level`, `prerequisites` (the same shape as existing pages). `level` matches `lib/nav.ts`.
- Internal links are written as `/docs/<slug>`.
- Nav section title: `{ en: "Recipes", bn: "রেসিপি" }`, placed after "Tutorial: Blog API". It is a flat list in tier order.
- Phase 1 compose services: `postgres:18` on host port **55433** (override `POSTGRES_PORT`), SeaweedFS S3 API on **8333** (credentials `recipes` / `recipes-secret`, bucket `recipes-test`), Mailpit (SMTP **1025**, HTTP **8025**). Redis and mock-oauth2-server are Phase 2. *(Ruling R7/R8, Task 1: the official MinIO image is no longer published, and 5433 collides with common local Postgres installs.)*

## Review Focus

1. **Upload filename and content attacks.** A filename such as `../../etc/passwd.png`, or an `.exe` renamed to `.png`, must never decide the storage key and must never pass the type check. Pinned in Task 9 (`path_traversal_name_is_not_used_as_key`, `disguised_executable_is_rejected`).
2. **Oversized or abusive list queries.** `per_page=100000`, `sort=password_hash` or `q=%` must give a 422 or a literal match, never a slow query or a column leak. Pinned in Task 5 (`per_page_over_max_is_422`, `unknown_sort_is_422`, `like_wildcards_are_literal`).
3. **Rate limit bypass with a spoofed `X-Forwarded-For`.** By default the client IP comes from the socket peer, not the headers. Pinned in Task 13 (`spoofed_forwarded_for_does_not_bypass`).
4. **SMTP server down or slow.** A send must fail within the configured timeout, never hang the request. Pinned in Task 10 (`unreachable_smtp_fails_fast`).
5. **Revoked permissions.** A user demoted after their token was issued must lose access on the next request. Pinned in Task 8 (`demoted_user_loses_access_immediately`).

---

## File Structure

```
examples/recipes/
  Cargo.toml                 workspace + [workspace.dependencies]
  Cargo.lock
  rust-toolchain.toml        channel = "stable"
  docker-compose.yml         postgres, s3 (SeaweedFS), s3-init (creates bucket), mailpit, all with healthchecks
  .env.example
  README.md
  core/                      package recipes-core (lib recipes_core)
    src/lib.rs
    src/config.rs            Config::from_env()
    src/error.rs             AppError + IntoResponse + From impls
    src/state.rs             AppState
    src/telemetry.rs         init_tracing()
    src/auth.rs              jwt issue/validate, AuthUser extractor
    src/testing.rs           (feature "testing") TestDb, test_config, send, json_request, token_for
    tests/harness.rs
  validation/ pagination/ http-hardening/ health-shutdown/ authorization/
  file-uploads/ email/ background-jobs/ scheduled-tasks/ rate-limiting/
    Cargo.toml               package recipe-<name>
    src/lib.rs (+ modules)   pub fn router(...) -> Router
    src/migration.rs         (recipes with tables) SeaORM migrator for this recipe
    tests/<name>.rs
content/{en,bn}/recipes.mdx                 landing page (Task 14)
content/{en,bn}/recipes/<name>.mdx          one per recipe
lib/nav.ts                                  Recipes section
tests/recipes-nav.test.mts                  every recipes/* nav slug has a crate
.github/workflows/ci.yml                    recipes job
Jenkinsfile                                 recipes stage
```

**How recipes add state:** a recipe that needs more than `AppState` defines its own `#[derive(Clone)] pub struct <Name>State { pub app: AppState, ... }` and `impl FromRef<<Name>State> for AppState`. Core extractors are generic over `S` where `AppState: FromRef<S>`, so they work unchanged. The page tells the reader to add those fields to *their* `AppState`.

**How recipes add tables:** `src/migration.rs` contains a `Migrator` implementing `MigratorTrait`. Tests run `Migrator::up(&db, None)` on their fresh `TestDb`.

---

### Task 1: Workspace skeleton, services and dependency spike

**Files:**
- Create: `examples/recipes/Cargo.toml`, `rust-toolchain.toml`, `docker-compose.yml`, `.env.example`, `README.md`, `.gitignore` (`/target`)
- Create: `examples/recipes/spike/` (temporary, deleted in Step 6)

**Interfaces:**
- Produces: workspace members list (grows per task); `[workspace.dependencies]` keys used by every later task; compose service names `postgres`, `s3`, `s3-init`, `mailpit`; S3 endpoint `http://localhost:8333`, bucket `recipes-test`, credentials `recipes`/`recipes-secret`.

- [ ] **Step 1: Write `docker-compose.yml`.** Include postgres:18 (`${POSTGRES_PORT:-55433}:5432`, user/password `postgres`), SeaweedFS (official `chrislusf/seaweedfs`, fixed tag, `server -s3` with an S3 identity config for `recipes`/`recipes-secret`, port 8333), `s3-init` (official `amazon/aws-cli`, fixed tag, creates bucket `recipes-test` idempotently), and Mailpit (fixed tag, `1025`, `8025`). Every long-running service has a healthcheck, so `docker compose up -d --wait` blocks until all are ready.
- [ ] **Step 2: Run** `cd examples/recipes && docker compose up -d --wait && docker compose ps`. Expected: postgres, s3 and mailpit are `healthy`, and s3-init `exited (0)`.
- [ ] **Step 3: Write the workspace `Cargo.toml`** with `resolver = "3"` and `[workspace.dependencies]` pinning: axum 0.8, tokio 1 (full), sea-orm 2, sea-orm-migration 2, serde, serde_json, thiserror 2, anyhow, tracing, tracing-subscriber (env-filter, json), tower 0.5, tower-http 0.7, validator 0.21 (derive), jsonwebtoken 12 (rust_crypto), chrono (serde), uuid (v4, serde), http-body-util 0.1, object_store 0.14 (aws), infer, lettre 0.11 (tokio1-rustls, builder, smtp-transport, pool, no default features), minijinja 3, apalis 1, apalis-postgres 1, tokio-cron-scheduler 0.15, tower_governor 0.8, reqwest (rustls, json, no default features), tempfile, futures-util, base64.
- [ ] **Step 4: Compile spike.** Create `spike/` (a member) that depends on axum, sea-orm, apalis-postgres, tower_governor, object_store and tokio-cron-scheduler, with a `main` that does the following:
  - builds `tower_governor::GovernorLayer` on an `axum::Router` and compiles it;
  - gets SeaORM's pool with `DatabaseConnection::get_postgres_connection_pool()` and passes it to apalis-postgres storage setup.
- [ ] **Step 5: Run** `cargo build -p spike && cargo tree -d -p spike | grep -E "^(sqlx|axum) "`. Expected: the build succeeds and there is no duplicate `sqlx` or `axum` major version.
  - **If apalis-postgres needs a different sqlx than SeaORM:** record this in the README and in Task 11. The jobs recipe then creates its own `PgPool` from `DATABASE_URL`, and the page states that enqueue cannot share SeaORM's transaction.
  - **If tower_governor doesn't support Axum 0.8:** stop and report back. Swapping the crate is a spec change.
- [ ] **Step 6: Delete `spike/`**, remove it from members, and write `README.md` (how to start services and run `cargo test --workspace`, plus the port table) and `.env.example`.
- [ ] **Step 7: Commit** `feat(recipes): workspace skeleton and services`.

### Task 2: `recipes-core`

**Files:**
- Create: `examples/recipes/core/Cargo.toml`, `src/{lib,config,error,state,telemetry,auth,testing}.rs`, `tests/harness.rs`

**Interfaces:**
- Produces (all later tasks use these exact names):
  - `pub struct Config { pub database_url: String, pub jwt_secret: String, pub app_addr: String }`, `Config::from_env() -> anyhow::Result<Config>` (the same variables as blog-api).
  - `#[derive(Clone)] pub struct AppState { pub db: DatabaseConnection, pub config: Config }`.
  - `pub enum AppError { NotFound, Unauthorized, Forbidden, Conflict(String), BadRequest(String), Validation(validator::ValidationErrors), PayloadTooLarge, UnsupportedMediaType(String), TooManyRequests, ServiceUnavailable, Database(DbErr), Internal(anyhow::Error) }`. It implements `IntoResponse`, `From<DbErr>` (a unique violation becomes `Conflict`), `From<anyhow::Error>`, `From<ValidationErrors>`, `From<JsonRejection>` and `From<QueryRejection>` (both become `BadRequest`, with the rejection's body text).
  - Status codes: 404, 401, 403, 409, 400, 422, 413, 415, 429, 503, 500, 500.
  - The validation body is `{"error":"validation failed","fields":{"<path>":[{"code":"…","message":"…"}]}}`. Nested fields are flattened with dots (`address.city`) and list items with `[i]` (`tags[0]`). If a rule has no message, `message` is the code.
  - `pub fn init_tracing()`: JSON output when `LOG_FORMAT=json`, pretty otherwise, filtered by `RUST_LOG` with default `info`.
  - `auth::{Claims { sub: i32, exp: usize }, issue(user_id: i32, secret: &str, ttl: chrono::Duration) -> anyhow::Result<String>, validate(token: &str, secret: &str) -> Option<Claims>}`; `pub struct AuthUser { pub id: i32 }`, `impl<S> FromRequestParts<S> for AuthUser where AppState: FromRef<S>, S: Send + Sync` (rejection `AppError::Unauthorized`).
  - `testing` (feature `testing`): `TestDb::new() -> anyhow::Result<TestDb>` (`.db: DatabaseConnection`, `.url: String`), `TestDb::teardown(self)`, `test_config(url: &str) -> Config`, `test_state(db: &TestDb) -> AppState`, `json_request(method: &str, uri: &str, body: Option<Value>, token: Option<&str>) -> Request<Body>`, `send(app: &Router, req: Request<Body>) -> TestResponse { status: StatusCode, headers: HeaderMap, json: Value, bytes: Bytes }`, `token_for(user_id: i32, cfg: &Config) -> String`.
  - Harness admin URL: env `RECIPES_ADMIN_DATABASE_URL`, default `postgres://postgres:postgres@localhost:55433/postgres`. Database name: `recipes_test_<uuid simple>`. Teardown: `DROP DATABASE … WITH (FORCE)`.

- [ ] **Step 1: Write failing tests in `core/tests/harness.rs`:**
  - `test_dbs_are_isolated`: two `TestDb`s; create a table in one; assert it is absent from the other via `information_schema.tables`.
  - `teardown_drops_database`: after `teardown`, `pg_database` has no row with that name.
  - `validation_error_body_has_field_paths`: a struct with a nested `address.city` (length min 1) and `tags` (each min 2). A handler returns `AppError::from(errs)`. Assert 422, `json["error"] == "validation failed"`, and that the keys `"address.city"` and `"tags[0]"` exist in `json["fields"]`.
  - `malformed_json_is_400_envelope`: a handler taking `Json<T>`, with the rejection mapped through `AppError`, gets body `{` and returns 400 with a string `json["error"]`.
  - `db_error_hides_details`: `AppError::Database(DbErr::Custom("secret sql"))` gives 500 and a body without `"secret sql"`.
  - `auth_user_rejects_missing_expired_and_tampered_tokens`: three requests get 401. A valid `token_for(7)` gets 200 with `id == 7`.
- [ ] **Step 2: Run** `cargo test -p recipes-core --features testing`. Expected: FAIL (it doesn't compile).
- [ ] **Step 3: Implement the modules** to the interfaces above. Copy `config`, `state`, `jwt` and the extractor logic from `examples/blog-api/src/`. Make the extractor generic with `FromRef`. `issue` takes `ttl`.
- [ ] **Step 4: Run** `cargo test -p recipes-core --features testing && cargo clippy -p recipes-core --all-targets --all-features -- -D warnings`. Expected: PASS, with no warnings.
- [ ] **Step 5: Commit** `feat(recipes): core crate with errors, auth and test harness`.

### Task 3: CI, Jenkins and the nav-to-crate check

**Files:**
- Modify: `.github/workflows/ci.yml` (new job `recipes`)
- Modify: `Jenkinsfile` (new stage `Verify recipes` after `Verify Rust samples`)
- Create: `tests/recipes-nav.test.mts`

**Interfaces:**
- Consumes: `nav` from `lib/nav.ts`.
- Produces: the rule that every nav slug `recipes/<name>` has `examples/recipes/<name>/Cargo.toml`, `content/en/recipes/<name>.mdx` and `content/bn/recipes/<name>.mdx`. The landing slug `recipes` is excluded.

- [ ] **Step 1: Write `tests/recipes-nav.test.mts`** with `test("every recipe page has a crate and both translations")`. It walks `nav`, filters slugs starting with `recipes/`, and checks the three files with `fs.existsSync`. The failure message names the missing path.
- [ ] **Step 2: Run** `npm test`. Expected: PASS (no recipe slugs yet).
- [ ] **Step 3: Add the CI job `recipes`** (ubuntu-24.04):
  - checkout, then `dtolnay/rust-toolchain@stable` with `rustfmt` and `clippy`, then `Swatinem/rust-cache@v2` (`workspaces: examples/recipes`);
  - in `examples/recipes`: `docker compose up -d --wait`, `cargo fmt --all --check`, `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings`, then `cargo test --workspace --all-features --locked`;
  - `docker compose logs` runs on failure.
- [ ] **Step 4: Add the Jenkins stage.** It uses the same `when { cargo exists }` guard and runs `cargo fmt --all --check && cargo clippy --workspace --all-targets --all-features --locked -- -D warnings && cargo build --workspace --all-targets --locked` in `examples/recipes`. Add a comment that the integration tests run in GitHub CI because they need Docker.
- [ ] **Step 5: Verify** the workflow YAML parses: `npx --yes yaml-lint .github/workflows/ci.yml`, or `node -e` with the `yaml` package if it's present. Expected: no errors.
- [ ] **Step 6: Commit** `ci(recipes): test the recipes workspace against real services`.

---

### Recipe task template (Tasks 4–13)

Every recipe task has these steps. Only what differs is listed per task:

1. Write the failing integration tests listed in the task, in `examples/recipes/<name>/tests/<name>.rs`, using `recipes_core::testing`.
2. Run `cargo test -p recipe-<name> --all-features`. Expected: FAIL.
3. Implement the listed interfaces in `examples/recipes/<name>/src/`. The first version is the simple one from the page's "Steps" section. Then add the "Make it production-ready" changes.
4. Run `cargo test -p recipe-<name> --all-features && cargo clippy -p recipe-<name> --all-targets --all-features -- -D warnings`. Expected: PASS, with no warnings.
5. Write `content/en/recipes/<name>.mdx` to the page template, with code blocks copied from the crate.
6. Write `content/bn/recipes/<name>.mdx`.
7. Add the nav entry to the Recipes section in `lib/nav.ts`. Task 4 creates the section.
8. Run `npm test && npm run lint && npm run typecheck && npm run build`. Expected: PASS, and `out/en/docs/recipes/<name>/index.html` and the `bn` page exist.
9. Commit `feat(recipes): <name> recipe`.

### Task 4: Validation (`recipes/validation`, beginner)

**Interfaces:**
- Produces:
  - `ValidatedJson<T>(pub T)`: `FromRequest<S>` where `T: DeserializeOwned + Validate`. It maps `JsonRejection` through `AppError`, then calls `validate()`.
  - `ValidatedQuery<T>(pub T)`: the same, for `Query`. Task 5 copies this pattern; it does not depend on this crate.
  - `router(state: AppState) -> Router`.
  - `POST /accounts`, body `CreateAccount`:
    - `email`: email;
    - `username`: 3..=32 chars, regex `^[a-z0-9_]+$`, custom rule `not_reserved` (code `"reserved"`, list `admin`, `root`, `support`);
    - `password`: min 12;
    - `age`: `Option<u8>`, range 13..=120;
    - `website`: `Option<String>`, url;
    - `address`: `Address { city: String (min 1), country: String (len 2) }`, `#[validate(nested)]`.
  - The struct has `#[serde(deny_unknown_fields)]`. Email and username are trimmed and lowercased **before** validation.
  - It returns 201 `{ "email", "username" }`. No DB writes.
- Nav: `{ slug: "recipes/validation", title: { en: "Request Validation", bn: "রিকোয়েস্ট ভ্যালিডেশন" }, level: "beginner" }`. This entry creates the Recipes section.

**Tests:**
- `valid_account_is_201_and_normalized`: email `" Ann@X.io "` returns `"ann@x.io"`.
- `invalid_fields_are_all_reported`: a bad email, a password of 5 chars and an empty city give 422, with `fields` having keys `email`, `password` and `address.city`.
- `reserved_username_has_code`: `fields.username[0].code == "reserved"`.
- `unknown_field_is_rejected`: an extra `"is_admin": true` gives 400 or 422 with a string `error`. Assert it isn't 201.
- `malformed_json_is_400`, `missing_content_type_is_415`: both have a JSON `error`.

**Production-ready section covers:** `deny_unknown_fields` (mass-assignment), normalizing before validating, a body size limit (`DefaultBodyLimit::max(64 * 1024)` on the route), and one error envelope for every rejection.

### Task 5: Pagination, filtering and sorting (`recipes/pagination`, beginner)

**Interfaces:**
- Produces:
  - Migration `posts(id serial pk, title text not null, body text not null, published bool not null default false, author_id int not null, created_at timestamptz not null default now())`, plus index `(created_at desc, id desc)`.
  - `ListParams { page: u64 = 1 (min 1), per_page: u64 = 20 (1..=100), sort: String = "-created_at", q: Option<String> (max 100), published: Option<bool>, author_id: Option<i32> }`.
  - `sort` allowlist: `id`, `title`, `created_at`, each optionally prefixed with `-`. Anything else gives 422 with `fields.sort`. `id` is always appended as the tie-breaker.
  - `q` does a case-insensitive `title ILIKE` with `%`, `_` and `\` escaped.
  - `GET /posts` returns `{ "data": [Post], "meta": { "page", "per_page", "total", "total_pages" } }`.
  - `GET /posts/feed?limit=20&after=<cursor>` returns `{ "data": [Post], "next_cursor": string|null }`. The cursor is base64url (no padding) JSON `{ "created_at", "id" }`. Keyset is `(created_at, id) < (cursor)`, ordered desc. An undecodable cursor gives 400.

**Tests** (each seeds 25 posts, some with the same `created_at`):
- `default_page_has_meta`: `meta == {page:1, per_page:20, total:25, total_pages:2}`, and `data.len() == 20`.
- `per_page_over_max_is_422`: `per_page=101` gives 422.
- `unknown_sort_is_422`: `sort=password_hash` gives 422.
- `sort_desc_title_orders`: titles are in non-increasing order.
- `filters_combine`: `published=true&author_id=2` returns only matching rows.
- `like_wildcards_are_literal`: `q=%` matches only titles containing a literal `%`. Seed one such title.
- `cursor_walk_has_no_gaps_or_duplicates`: walking `/feed?limit=7` until `next_cursor` is null yields all 25 ids exactly once.
- `bad_cursor_is_400`.

**Production-ready section covers:** the cost of `COUNT(*)` and when to switch to cursors, keyset indexes, the allowlist instead of interpolating column names, and LIKE escaping.

### Task 6: HTTP hardening (`recipes/http-hardening`, beginner)

**Interfaces:**
- Produces:
  - `HttpConfig { timeout: Duration (default 10s), body_limit: usize (default 2 MiB), cors_origins: Vec<HeaderValue> }`, with `HttpConfig::from_env()` reading `CORS_ORIGINS` (comma-separated) and `REQUEST_TIMEOUT_SECS`.
  - `pub fn harden(router: Router, cfg: &HttpConfig) -> Router` applies, outermost first:
    - `SetRequestIdLayer` (UUID v4, header `x-request-id`, an incoming id is kept) and `PropagateRequestIdLayer`;
    - `TraceLayer` with a span carrying `request_id`, `method` and `uri`;
    - `CatchPanicLayer`, returning a JSON 500 envelope;
    - `TimeoutLayer::with_status_code(408)`;
    - `CompressionLayer` (gzip, br);
    - `DefaultBodyLimit::max` and `RequestBodyLimitLayer`, where 413 returns the JSON envelope;
    - `CorsLayer` with the allowlisted origins, methods GET/POST/PUT/PATCH/DELETE, headers `authorization` and `content-type`, `max_age` 1h;
    - `SetResponseHeaderLayer::if_not_present` for `x-content-type-options: nosniff`, `x-frame-options: DENY` and `referrer-policy: no-referrer`.
  - `router(state, cfg)` adds demo routes `GET /hello`, `POST /echo`, `GET /slow` (sleeps 2× timeout) and `GET /boom` (panics). The test-only routes are behind `#[cfg(test)]` or a `demo` feature, and the page says so.

**Tests** (with `timeout = 100ms` and `body_limit = 1 KiB`):
- `request_id_is_generated_and_echoed`: there is a response `x-request-id`, and a sent `x-request-id: abc` comes back as `abc`.
- `cors_allows_listed_origin_only`: a preflight from `https://app.example.com` gets the matching ACAO. A preflight from `https://evil.example` gets no ACAO header.
- `oversized_body_is_413_json`.
- `slow_handler_times_out_408`.
- `panic_becomes_json_500`: the body has an `error` field and no panic message.
- `gzip_when_accepted`: with a large `/echo` body and `accept-encoding: gzip`, the response has `content-encoding: gzip`.
- `security_headers_present`.

**Production-ready section covers:** why to never use `CorsLayer::permissive()` with credentials, why layer order matters (with a diagram in text), and putting request ids into logs.

### Task 7: Health checks and graceful shutdown (`recipes/health-shutdown`, beginner)

**Interfaces:**
- Produces:
  - `Health { db: DatabaseConnection, draining: Arc<AtomicBool> }`.
  - `GET /health/live` always returns 200 `{"status":"ok"}`.
  - `GET /health/ready` returns 200 `{"status":"ok","checks":{"database":"up"}}`, or 503 `{"status":"unavailable","checks":{"database":"down"|"draining"}}`. The DB `ping()` has a 2s timeout.
  - `pub async fn shutdown_signal()` resolves on Ctrl-C or SIGTERM (unix).
  - `pub async fn serve(listener: TcpListener, app: Router, health: Health, shutdown: impl Future<Output = ()> + Send + 'static, drain_timeout: Duration) -> anyhow::Result<()>`. When `shutdown` resolves, it sets `draining`, stops accepting connections and waits for in-flight requests up to `drain_timeout`.

**Tests:**
- `live_is_ok`.
- `ready_is_ok_with_db`.
- `ready_is_503_when_db_gone`: `TestDb` is torn down with FORCE, then ready returns 503 `database: "down"` within 3s.
- `in_flight_request_finishes_on_shutdown`: real TCP on `127.0.0.1:0`. Start a 300 ms `/slow` request through reqwest, trigger shutdown after 50 ms, and assert the request gets a 200 and `serve` returns `Ok`.
- `ready_reports_draining`: during the drain, `/health/ready` gives 503 `database: "draining"`.

**Production-ready section covers:** liveness vs readiness for Kubernetes and load balancers, a drain timeout shorter than the orchestrator's grace period, and never checking dependencies in liveness.

### Task 8: Authorization (`recipes/authorization`, intermediate)

**Interfaces:**
- Consumes: `AuthUser` from core.
- Produces:
  - Migration `users(id serial pk, email text unique not null, role text not null check (role in ('member','editor','admin')))` and `posts(id serial pk, author_id int not null references users, title text not null, published bool not null default false)`.
  - `enum Role { Member, Editor, Admin }`.
  - `CurrentUser { id: i32, role: Role }`: an extractor that resolves `AuthUser` and then loads the role from the DB on every request. An unknown user gives 401.
  - `Admin(CurrentUser)`: an extractor that gives 403 for non-admins.
  - `policy::{can_view(user, post) -> bool, can_edit(user, post) -> bool, can_delete(user, post) -> bool}`:
    - view: published, or owner, or editor/admin;
    - edit: owner, or editor/admin;
    - delete: owner, or admin.
  - `fn authorize(allowed: bool) -> Result<(), AppError>` returns `Forbidden` when not allowed.
  - Routes: `GET /posts/{id}` (a post the caller can't view gives **404**, not 403), `PATCH /posts/{id}` `{title}`, `DELETE /posts/{id}` (204), `GET /admin/users` (`Admin`).

**Tests:**
- `no_token_is_401`.
- `member_edits_own_post`: 200.
- `member_cannot_edit_others`: 403.
- `editor_edits_others`: 200.
- `member_cannot_delete_others`: 403.
- `admin_deletes`: 204, and the row is gone.
- `member_cannot_list_users`: 403. `admin_lists_users`: 200.
- `hidden_draft_is_404`: another member's unpublished post gives 404.
- `demoted_user_loses_access_immediately`: an admin token lists users with 200; the role is updated to member in the DB; the same token now gets 403.

**Production-ready section covers:** authorization stays in policy functions (one place to audit), returning 404 for resources the caller can't view, the trade-off of loading roles per request vs caching (with a link to Phase 2 caching as plain text, no link until it exists), and testing every policy.

### Task 9: File uploads (`recipes/file-uploads`, intermediate)

**Interfaces:**
- Consumes: `AuthUser`.
- Produces:
  - `UploadsState { app: AppState, store: Arc<dyn ObjectStore>, max_bytes: u64 }` with `FromRef` for `AppState`.
  - `StorageConfig::from_env()` reads `STORAGE=local|s3`, `LOCAL_STORAGE_DIR`, `S3_BUCKET`, `S3_ENDPOINT` (optional, for self-hosted S3), `S3_REGION`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. `build_store(&StorageConfig) -> anyhow::Result<Arc<dyn ObjectStore>>` uses `LocalFileSystem` or `AmazonS3Builder` (with `with_allow_http(true)` only when the endpoint is `http://`; `S3_ENDPOINT` serves MinIO, SeaweedFS, R2 etc.).
  - Migration `uploads(id uuid pk, owner_id int not null, key text not null, original_name text not null, content_type text not null, size bigint not null, created_at timestamptz default now())`.
  - `POST /uploads` takes multipart field `file`:
    - it is streamed with `put_multipart`, counting bytes; past `max_bytes` it aborts the upload and returns 413;
    - the type comes from the first bytes via `infer`, against the allowlist `image/png`, `image/jpeg`, `image/webp`, `application/pdf`; anything else returns 415 (and aborts);
    - the key is `uploads/{uuid}.{ext}`;
    - `original_name` is the file name's last path segment, with control characters stripped, max 255;
    - it returns 201 `{ id, original_name, content_type, size }`.
  - `GET /uploads/{id}` (owner only; others get 404) streams the object with `content-type` and `content-disposition: attachment; filename="<sanitized>"`.
  - `GET /uploads/{id}/url` (S3 only, owner only) returns `{ url, expires_in: 300 }` via `object_store::signer::Signer`. With local storage it returns 404.
  - The route body limit is `max_bytes + 64 KiB`.

**Tests** run against the S3 service (SeaweedFS), each with a unique key prefix via `PrefixStore` on `recipes-test`, plus one local `TempDir` test:
- `png_upload_roundtrip_s3`: 201, then GET returns identical bytes and `content-type: image/png`.
- `png_upload_roundtrip_local`.
- `oversized_upload_is_413_and_nothing_stored`: `max_bytes` is 1 MiB and the upload is 1.5 MiB. Listing the prefix is empty.
- `disguised_executable_is_rejected`: `MZ`-header bytes named `x.png` give 415.
- `path_traversal_name_is_not_used_as_key`: with name `../../etc/passwd.png`, the stored key matches `^uploads/[0-9a-f-]{36}\.png$` and `original_name == "passwd.png"`.
- `other_user_gets_404`.
- `presigned_url_downloads`: reqwest GET on `url` returns the same bytes.

**Production-ready section covers:** streaming instead of buffering, magic-byte checks, never using client file names as keys, private buckets plus presigned URLs, and virus scanning and image re-encoding as next steps.

### Task 10: Sending email (`recipes/email`, intermediate)

**Interfaces:**
- Produces:
  - `MailConfig::from_env()` reads `SMTP_URL` (e.g. `smtp://localhost:1025`, `smtps://user:pass@host`), `MAIL_FROM` and `SMTP_TIMEOUT_SECS` (default 10).
  - `Mailer::new(&MailConfig) -> anyhow::Result<Mailer>`: `AsyncSmtpTransport<Tokio1Executor>::from_url`, with `.timeout(Some(..))` and a pool. Templates are embedded with `include_str!` into a `minijinja::Environment<'static>` with HTML auto-escaping for `.html`.
  - `Mailer::send(&self, to: &str, template: &str, ctx: impl Serialize) -> Result<(), MailError>` renders `<template>.subject.txt`, `<template>.txt` and `<template>.html` into a `multipart/alternative` message.
  - `enum MailError { InvalidAddress, Template(minijinja::Error), Transport(lettre::transport::smtp::Error) }`, mapped to `AppError` (`InvalidAddress` gives 422 via `BadRequest`, the others give 500 and are logged).
  - `POST /welcome` `{ email, name }` returns 202. The page shows it sending inline first, then sending in a `tokio::spawn` with error logging. The "production-ready" step links to the jobs recipe for durable delivery.
  - Templates: `welcome.subject.txt` = `Welcome, {{ name }}!`; the html and txt bodies greet `{{ name }}`.

**Tests** read Mailpit `GET http://localhost:8025/api/v1/search?query=to:"<unique>@example.test"` and poll for up to 5s:
- `welcome_mail_has_text_and_html`: the subject is `Welcome, Ann!`, and the message has both HTML and Text bodies.
- `html_is_escaped`: with name `<script>x</script>`, the HTML body contains `&lt;script&gt;` and not `<script>`.
- `header_injection_is_rejected`: email `a@b.test\r\nBcc: c@d.test` gives 422, and Mailpit has no message to `c@d.test`.
- `unreachable_smtp_fails_fast`: with `SMTP_URL=smtp://127.0.0.1:1` and timeout 2s, `send` returns `Err(Transport)` within 3s.

**Production-ready section covers:** don't block the request on SMTP, timeouts, SPF/DKIM/DMARC as a checklist, a text part for every HTML mail, and per-environment `SMTP_URL` (Mailpit in dev).

### Task 11: Background jobs (`recipes/background-jobs`, advanced)

**Interfaces:**
- Produces:
  - Migration `users(id serial pk, email text not null, welcomed_at timestamptz null)` plus the apalis-postgres storage setup (`PostgresStorage::setup` or the crate's equivalent).
  - `#[derive(Serialize, Deserialize)] struct WelcomeJob { user_id: i32 }`.
  - `trait Welcomer: Send + Sync + 'static { async fn welcome(&self, user_id: i32) -> anyhow::Result<()> }`. `DbWelcomer` sets `welcomed_at = now()` **only if null** (idempotent).
  - `POST /users` `{email}` inserts the user and enqueues `WelcomeJob`, returning 201 `{id}`.
  - `pub fn worker(storage, welcomer: Arc<dyn Welcomer>, cfg: WorkerConfig) -> impl Future<Output = anyhow::Result<()>>`, with `WorkerConfig { concurrency: usize = 4, max_attempts: u32 = 5, job_timeout: Duration = 30s }`. Retries use exponential backoff. It shuts down gracefully on a provided signal future.
  - Use the apalis 1.x API as documented for that version. If the spike in Task 1 found an sqlx mismatch, use the fallback recorded there.

**Tests:**
- `enqueued_job_runs`: POST a user, run the worker, and `welcomed_at` is set within 10s.
- `job_is_retried_until_success`: a `FlakyWelcomer` fails twice and then succeeds. The attempts counter is 3, and the job is done.
- `job_gives_up_after_max_attempts`: an always-failing welcomer with `max_attempts=2`. After it settles, the job's state in storage is failed/killed, and the attempt count is 2 (not growing).
- `duplicate_delivery_is_harmless`: run `DbWelcomer::welcome` twice, and `welcomed_at` is unchanged after the first.

**Production-ready section covers:** at-least-once delivery means handlers must be idempotent, the enqueue-after-commit gap (with a note that the transactions/outbox recipe comes later), running workers as a separate process or task, and monitoring failed jobs.

### Task 12: Scheduled tasks (`recipes/scheduled-tasks`, intermediate)

**Interfaces:**
- Produces:
  - Migration `sessions(id uuid pk, user_id int not null, expires_at timestamptz not null)`.
  - `pub async fn purge_expired_sessions(db: &DatabaseConnection, now: DateTime<Utc>) -> Result<u64, DbErr>` deletes rows where `expires_at < now - 1 day`.
  - `pub async fn run_exclusive<F, Fut, T>(db: &DatabaseConnection, lock_key: i64, f: F) -> Result<Option<T>, AppError>` uses `pg_try_advisory_lock` on a dedicated connection (inside a transaction, or by explicit unlock in all paths). It returns `None` when another holder has the lock.
  - `pub async fn build_scheduler(db: DatabaseConnection, cron: &str) -> anyhow::Result<JobScheduler>` registers the purge job (default cron `0 0 3 * * *`, UTC), with tracing per run (rows deleted, duration).

**Tests:**
- `purges_only_old_sessions`: seed sessions expiring at now-2d, now-1h and now+1d. Calling it with a fixed `now` deletes exactly 1.
- `only_one_instance_runs`: two concurrent `run_exclusive` calls with the same key, where each body sleeps 200 ms. Exactly one returns `Some`.
- `lock_released_after_panic_or_error`: a body returning `Err`, then a second call, gets `Some`.
- `scheduler_fires`: cron `*/1 * * * * *` with a counter job. The counter is >= 1 within 3s, and then the scheduler shuts down.

**Production-ready section covers:** multiple replicas (the advisory lock), UTC cron, the job taking longer than its interval, and when to move to background jobs.

### Task 13: Rate limiting (`recipes/rate-limiting`, intermediate)

**Interfaces:**
- Consumes: `auth::validate` from core.
- Produces:
  - `ip_limiter(per_second: u64, burst: u32) -> GovernorLayer<...>` uses `PeerIpKeyExtractor`.
  - `UserOrIpKey`: a `KeyExtractor` that uses `user:<sub>` from a valid bearer token and falls back to `ip:<peer>`.
  - `TrustedProxyIpKey { trusted: Vec<IpNet or IpAddr> }`: it uses the right-most `X-Forwarded-For` entry not in `trusted`, and only when the peer itself is trusted.
  - The error handler returns 429 with the JSON envelope (`AppError::TooManyRequests`) and a `retry-after` header in seconds.
  - Routes: `POST /login` (IP limiter, burst 5, 1 per 12s) and `GET /api/me` (user limiter, burst 20, 10/s).
  - `spawn_cleanup(limiter, every: Duration)` calls `retain_recent()`.
  - Tests use `axum::extract::connect_info::MockConnectInfo`, or insert `ConnectInfo<SocketAddr>` into request extensions.

**Tests:**
- `sixth_login_is_429_with_retry_after`: the body has an `error` field, and `retry-after` parses as an integer > 0.
- `other_ip_unaffected`.
- `spoofed_forwarded_for_does_not_bypass`: the same peer, with a different `X-Forwarded-For` on each request, still gets 429 on the 6th.
- `trusted_proxy_uses_forwarded_ip`: with peer `10.0.0.1` trusted, two different XFF clients get separate buckets.
- `users_have_separate_buckets`: two tokens from the same IP each get the full burst.

**Production-ready section covers:** in-memory limits are per instance (when to use Redis, Phase 2), proxy configuration, limiting login and password reset more strictly, and the `retain_recent` cleanup.

### Task 14: Landing page, intro links and project docs

**Files:**
- Create: `content/en/recipes.mdx`, `content/bn/recipes.mdx`
- Modify: `lib/nav.ts` (add `{ slug: "recipes", title: { en: "Overview", bn: "সংক্ষিপ্ত বিবরণ" }, level: "beginner" }` as the first Recipes item; add `recipes/validation`, `recipes/pagination` and `recipes/http-hardening` to the beginner path; add `recipes/authorization`, `recipes/file-uploads` and `recipes/email` to intermediate; add `recipes/background-jobs` and `recipes/rate-limiting` to advanced)
- Modify: `content/{en,bn}/introduction.mdx` (a "Recipes" `LinkCard` under Next steps)
- Modify: `CLAUDE.md` (Commands: the recipes test command; Architecture: the recipes workspace and its rules), `README.md`, `examples/recipes/README.md` (the recipe list)

- [ ] **Step 1: Write the landing page.** Intro: what recipes are, and what every recipe assumes (`AppState`, `AppError`, `AuthUser`, with links to `/docs/axum/state`, `/docs/axum/error-handling` and `/docs/tutorial/auth`). Then `## Tier 1: Essentials \{#essentials}` with a `<Cards>` grid of `LinkCard`s for the ten recipes, in nav order, each with a one-line description. Add a short note that Tier 2 and Tier 3 are coming. Then the `bn` version.
- [ ] **Step 2: Update nav, learning paths and intro**, as listed above.
- [ ] **Step 3: Run** `npm test && npm run lint && npm run typecheck && npm run build && npm run verify:seo`. Expected: PASS, and `out/en/docs/recipes/index.html` exists.
- [ ] **Step 4: Update `CLAUDE.md`, `README.md` and `examples/recipes/README.md`.**
- [ ] **Step 5: Commit** `docs(recipes): landing page and links`.
