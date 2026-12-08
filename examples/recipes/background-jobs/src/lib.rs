//! Background jobs with apalis on Postgres: enqueue in the request's transaction,
//! run in a worker with retries, backoff, a timeout and graceful shutdown.

mod backoff;
pub mod handlers;
mod jobs;
pub mod migration;
mod worker;

use apalis_postgres::PostgresStorage;
use axum::{Router, routing::post};
use recipes_core::AppState;
use sea_orm::DatabaseConnection;
use sea_orm_migration::MigratorTrait;

pub use jobs::{DbWelcomer, QUEUE, WelcomeJob, Welcomer, enqueue, storage, storage_config};
pub use worker::{WorkerConfig, worker};

/// Create the app's tables, then apalis's own (`apalis.jobs`, `apalis.workers`).
pub async fn migrate(db: &DatabaseConnection) -> anyhow::Result<()> {
    migration::Migrator::up(db, None).await?;
    PostgresStorage::setup(db.get_postgres_connection_pool()).await?;
    Ok(())
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/users", post(handlers::create_user))
        .with_state(state)
}
