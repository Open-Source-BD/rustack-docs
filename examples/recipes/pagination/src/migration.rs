//! The `posts` table and the index that keeps the feed fast.

use sea_orm_migration::prelude::*;

pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![Box::new(CreatePosts)]
    }
}

#[derive(DeriveMigrationName)]
struct CreatePosts;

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
