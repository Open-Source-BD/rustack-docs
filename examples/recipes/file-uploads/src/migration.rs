//! The `uploads` table: one row per stored object.

use sea_orm_migration::prelude::*;

pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![Box::new(CreateUploads)]
    }
}

struct CreateUploads;

impl MigrationName for CreateUploads {
    fn name(&self) -> &str {
        "m20261207_000003_create_uploads"
    }
}

#[async_trait::async_trait]
impl MigrationTrait for CreateUploads {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        db.execute_unprepared(
            "CREATE TABLE uploads (
                id uuid PRIMARY KEY,
                owner_id integer NOT NULL,
                key text NOT NULL,
                original_name text NOT NULL,
                content_type text NOT NULL,
                size bigint NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )",
        )
        .await?;
        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        db.execute_unprepared("DROP TABLE uploads").await?;
        Ok(())
    }
}
