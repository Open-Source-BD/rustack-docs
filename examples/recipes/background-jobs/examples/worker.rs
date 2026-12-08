//! The worker process: `cargo run -p recipe-background-jobs --example worker`
use std::sync::Arc;

use recipe_background_jobs::{DbWelcomer, WorkerConfig, storage, storage_config, worker};
use recipes_core::{Config, init_tracing};
use sea_orm::Database;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();
    let config = Config::from_env()?;
    // No migrations here: the API process runs them (see examples/serve.rs).
    let db = Database::connect(&config.database_url).await?;

    let welcomer = Arc::new(DbWelcomer::new(db.clone()));
    let shutdown = async {
        // Ctrl-C here; in production also SIGTERM (see the health checks recipe).
        tokio::signal::ctrl_c().await.ok();
        tracing::info!("shutting down: finishing running jobs");
    };
    worker(
        storage(&db, storage_config()),
        welcomer,
        WorkerConfig::default(),
        shutdown,
    )
    .await
}
