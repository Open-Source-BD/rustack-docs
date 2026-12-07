# Recipes workspace

Tested Rust examples for the Recipes section of the docs. Each recipe is a crate in this Cargo workspace. Axum 0.8, SeaORM 2, PostgreSQL 18.

## Run

```bash
cd examples/recipes
cp .env.example .env
docker compose up -d --wait   # postgres, minio, mailpit; blocks until healthy
cargo test --workspace
docker compose down -v        # stop and wipe data
```

## Services

| Service    | Host port   | Notes                                              |
| ---------- | ----------- | -------------------------------------------------- |
| PostgreSQL | 5433        | user/password `postgres`, database `recipes`       |
| MinIO S3   | 9000        | `minioadmin` / `minioadmin`, bucket `recipes-test` |
| MinIO UI   | 9001        | web console                                        |
| Mailpit    | 1025 / 8025 | SMTP / web UI and HTTP API                         |

`minio-init` is a one-shot container that creates the `recipes-test` bucket, then exits with code 0.

If 5433 is already taken on your machine (check with `lsof -nP -iTCP:5433`), run `POSTGRES_PORT=5434 docker compose up -d --wait` and update `DATABASE_URL` to match.

MinIO images: the official `minio/minio` and `minio/mc` images are no longer pullable, so compose uses `alpine/minio` (a source build of the same release) and `rancher/mirrored-minio-mc`.

## Dependency spike (Task 1)

A throwaway crate compiled and ran against the services, then was deleted.

- `sea-orm` 2.0.4, `apalis-postgres` 1.2.0 and `sqlx` 0.9.1 resolve to one `sqlx`. `cargo tree -d` shows no duplicate `sqlx` or `axum`. So the jobs recipe can use SeaORM's pool: `db.get_postgres_connection_pool().clone()` gives the `PgPool` (`apalis_postgres::PgPool` is the same type), then `PostgresStorage::setup(&pool).await?` and `PostgresStorage::<Args>::new(&pool)`.
- `tower_governor` 0.8.0 works with axum 0.8.9: `GovernorLayer::new(Arc<GovernorConfig>)` compiles on a `Router`.
- `apalis-postgres` creates its tables in the `apalis` schema (`apalis.jobs`, `apalis.workers`) via `PostgresStorage::setup`.

No fallback is needed (no separate `PgPool` for the jobs recipe).
