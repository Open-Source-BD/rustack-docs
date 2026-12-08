# Recipes workspace

Tested Rust examples for the Recipes section of the docs. Each recipe is a crate in this Cargo workspace. Axum 0.8, SeaORM 2, PostgreSQL 18.

## Recipes

| Crate | Recipe |
| --- | --- |
| `validation` | A `ValidatedJson` extractor that normalizes, validates and answers every failure with one JSON error envelope. |
| `pagination` | Offset pages with a total, filter and sort allowlists, escaped search and keyset cursors. |
| `http-hardening` | Request ids, tracing, timeouts, body limits, compression, CORS and security headers around any router. |
| `health-shutdown` | Liveness and readiness endpoints and graceful shutdown on SIGTERM. |
| `authorization` | Role-based access control with pure policy functions and a `CurrentUser` extractor. |
| `file-uploads` | Streamed multipart uploads to S3 or disk, typed by magic bytes, served directly or by presigned URL. |
| `email` | Multipart text and HTML email with lettre and minijinja, sent in the background. |
| `scheduled-tasks` | A nightly job that runs once per tick across replicas, with catch-up after downtime. |
| `rate-limiting` | Per-IP login limits and per-user API limits with `tower_governor`. |
| `background-jobs` | Durable jobs on PostgreSQL with apalis: transactional enqueue, retries and crash recovery. |

## Run

```bash
cd examples/recipes
cp .env.example .env
docker compose up -d --wait && docker compose wait s3-init   # services healthy, bucket created
cargo test --workspace --all-features --locked
docker compose down -v        # stop and wipe data
```

## Services

| Service    | Host port   | Notes                                                              |
| ---------- | ----------- | ------------------------------------------------------------------ |
| PostgreSQL | 55433       | user/password `postgres`, database `recipes`                       |
| S3         | 8333        | SeaweedFS, keys `recipes` / `recipes-secret`, bucket `recipes-test` |
| Mailpit    | 1025 / 8025 | SMTP / web UI and HTTP API                                         |

`s3-init` is a one-shot container (`up --wait` does not wait for it, so the start command ends with `docker compose wait s3-init`; official `amazon/aws-cli`) that creates the `recipes-test` bucket if it is missing, then exits with code 0. S3 credentials are enforced; they come from `s3.json`.

Why SeaweedFS and not MinIO: the official MinIO images are no longer published, and third-party mirrors are not a sound base for an example.

The default Postgres port is 55433 so it does not collide with a local Postgres on 5433 or 5432. To change it, run `POSTGRES_PORT=5434 docker compose up -d --wait && docker compose wait s3-init` and update `DATABASE_URL`.

## Notes on dependencies

- `sea-orm`, `apalis-postgres` and the workspace `sqlx` resolve to a single `sqlx` (`cargo tree -d -i sqlx` shows no duplicate). That is why the background-jobs and scheduled-tasks recipes can run sqlx on SeaORM's own pool: `db.get_postgres_connection_pool()`.
- `apalis-postgres` keeps its tables in the `apalis` schema (`apalis.jobs`, `apalis.workers`), created by `PostgresStorage::setup`.
