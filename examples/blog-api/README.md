# Blog API — the Rustack tutorial project

The complete, tested code from the Rustack Docs tutorial: Axum 0.8, SeaORM 2.0, PostgreSQL, Argon2 + JWT auth.

```bash
docker compose up -d                 # PostgreSQL 18 on :5432
cp .env.example .env                 # then set JWT_SECRET
cargo run                            # applies migrations, serves on :3000
curl localhost:3000/health
```

Tests (need a `blog_test` database):

```bash
docker compose exec db psql -U postgres -c 'CREATE DATABASE blog_test;'
cargo test -- --test-threads=1
```

`examples/` and `migration/examples/` compile the SeaORM snippets used in the docs
(`cargo build --examples`, `cargo build -p migration --examples`), so the docs can't drift from the APIs.
