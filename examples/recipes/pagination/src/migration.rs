//! The `posts` table and the indexes behind its sort orders.

use sea_orm_migration::prelude::*;

pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![Box::new(CreatePosts)]
    }
}

struct CreatePosts;

impl MigrationName for CreatePosts {
    fn name(&self) -> &str {
        "m20261207_000001_create_posts"
    }
}

#[async_trait::async_trait]
impl MigrationTrait for CreatePosts {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        db.execute_unprepared(
            "CREATE TABLE posts (
                id serial PRIMARY KEY,
                title text NOT NULL,
                body text NOT NULL,
                published boolean NOT NULL DEFAULT false,
                author_id integer NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )",
        )
        .await?;
        // Matches the feed's `ORDER BY created_at DESC, id DESC`, so Postgres can
        // walk the index instead of sorting the table.
        db.execute_unprepared(
            "CREATE INDEX posts_created_at_id_idx ON posts (created_at DESC, id DESC)",
        )
        .await?;
        // For `sort=title` and `sort=-title`; Postgres reads a B-tree backward too.
        db.execute_unprepared("CREATE INDEX posts_title_id_idx ON posts (title, id)")
            .await?;
        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .get_connection()
            .execute_unprepared("DROP TABLE posts")
            .await?;
        Ok(())
    }
}
