//! The API process: `cargo run -p recipe-background-jobs --example serve`
use recipe_background_jobs::{migrate, router};
use recipes_core::{AppState, Config, init_tracing};
use sea_orm::Database;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();
    let config = Config::from_env()?;
    let db = Database::connect(&config.database_url).await?;
    migrate(&db).await?;
    let addr = config.app_addr.clone();
    let app = router(AppState { db, config });
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "listening");
    axum::serve(listener, app).await?;
    Ok(())
}
