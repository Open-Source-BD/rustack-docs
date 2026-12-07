# Recipes workspace

Tested Rust examples for the Recipes section of the docs. Each recipe is a crate in this Cargo workspace. Axum 0.8, SeaORM 2, PostgreSQL 18.

## Run

```bash
cd examples/recipes
cp .env.example .env
docker compose up -d --wait && docker compose wait s3-init   # services healthy, bucket created
cargo test --workspace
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

## Dependency spike (Task 1)

A throwaway crate compiled and ran against the services, then was deleted.

- `sea-orm` 2.0.4, `apalis-postgres` 1.2.0 and `sqlx` 0.9.1 resolve to one `sqlx`. `cargo tree -d` shows no duplicate `sqlx` or `axum`. So the jobs recipe can use SeaORM's pool: `db.get_postgres_connection_pool().clone()` gives the `PgPool` (`apalis_postgres::PgPool` is the same type), then `PostgresStorage::setup(&pool).await?` and `PostgresStorage::<Args>::new(&pool)`.
- `tower_governor` 0.8.0 works with axum 0.8.9: `GovernorLayer::new(Arc<GovernorConfig>)` compiles on a `Router`.
- `apalis-postgres` creates its tables in the `apalis` schema (`apalis.jobs`, `apalis.workers`) via `PostgresStorage::setup`.

No fallback is needed (no separate `PgPool` for the jobs recipe).
