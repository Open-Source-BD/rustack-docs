//! `cargo run -p recipe-http-hardening --example serve --features demo`
use recipe_http_hardening::{HttpConfig, HttpState, router};
use recipes_core::{AppState, Config, init_tracing};
use sea_orm::Database;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();
    let config = Config::from_env()?;
    let db = Database::connect(&config.database_url).await?;
    let addr = config.app_addr.clone();
    let state = HttpState {
        app: AppState { db, config },
    };
    let app = router(state, &HttpConfig::from_env()?);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "listening");
    axum::serve(listener, app).await?;
    Ok(())
}
