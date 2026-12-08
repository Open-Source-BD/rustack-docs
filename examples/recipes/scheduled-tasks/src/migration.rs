//! The `sessions` table the job cleans up, and `scheduled_runs`, one row per job.

use sea_orm_migration::prelude::*;

pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![Box::new(CreateSessions), Box::new(CreateScheduledRuns)]
    }
}

struct CreateSessions;

impl MigrationName for CreateSessions {
    fn name(&self) -> &str {
        "m20261208_000002_create_sessions"
    }
}

#[async_trait::async_trait]
impl MigrationTrait for CreateSessions {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        db.execute_unprepared(
            "CREATE TABLE sessions (
                id uuid PRIMARY KEY,
                user_id integer NOT NULL,
                expires_at timestamptz NOT NULL
            )",
        )
        .await?;
        // The purge looks rows up by `expires_at`; without this it scans the whole table.
        db.execute_unprepared("CREATE INDEX sessions_expires_at_idx ON sessions (expires_at)")
            .await?;
        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        db.execute_unprepared("DROP TABLE sessions").await?;
        Ok(())
    }
}

struct CreateScheduledRuns;

impl MigrationName for CreateScheduledRuns {
    fn name(&self) -> &str {
        "m20261208_000003_create_scheduled_runs"
    }
}

#[async_trait::async_trait]
impl MigrationTrait for CreateScheduledRuns {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        db.execute_unprepared(
            "CREATE TABLE scheduled_runs (
                job text PRIMARY KEY,
                last_tick timestamptz NOT NULL
            )",
        )
        .await?;
        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        db.execute_unprepared("DROP TABLE scheduled_runs").await?;
        Ok(())
    }
}
