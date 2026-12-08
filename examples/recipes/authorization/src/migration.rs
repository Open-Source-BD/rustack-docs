//! The `users` and `posts` tables.

use sea_orm_migration::prelude::*;

pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![Box::new(CreateUsersAndPosts)]
    }
}

struct CreateUsersAndPosts;

impl MigrationName for CreateUsersAndPosts {
    fn name(&self) -> &str {
        "m20261207_000002_create_users_and_posts"
    }
}

#[async_trait::async_trait]
impl MigrationTrait for CreateUsersAndPosts {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        // The CHECK keeps a typo or a bad manual UPDATE from creating a role the code cannot read.
        db.execute_unprepared(
            "CREATE TABLE users (
                id serial PRIMARY KEY,
                email text NOT NULL UNIQUE,
                role text NOT NULL CHECK (role IN ('member', 'editor', 'admin'))
            )",
        )
        .await?;
        db.execute_unprepared(
            "CREATE TABLE posts (
                id serial PRIMARY KEY,
                author_id integer NOT NULL REFERENCES users (id),
                title text NOT NULL,
                published boolean NOT NULL DEFAULT false
            )",
        )
        .await?;
        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        db.execute_unprepared("DROP TABLE posts").await?;
        db.execute_unprepared("DROP TABLE users").await?;
        Ok(())
    }
}
