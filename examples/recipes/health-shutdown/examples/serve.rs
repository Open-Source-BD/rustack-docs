//! `cargo run -p recipe-health-shutdown --example serve --features demo`
use std::time::Duration;

use recipe_health_shutdown::{Health, demo_router, serve, shutdown_signal};
use recipes_core::{Config, init_tracing};
use sea_orm::Database;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();
    let config = Config::from_env()?;
    let db = Database::connect(&config.database_url).await?;
    let health = Health::new(db);
    let app = demo_router(health.clone());
    let listener = tokio::net::TcpListener::bind(&config.app_addr).await?;
    tracing::info!(addr = %config.app_addr, "listening");
    serve(
        listener,
        app,
        health,
        shutdown_signal(),
        Duration::from_secs(20),
    )
    .await
}
