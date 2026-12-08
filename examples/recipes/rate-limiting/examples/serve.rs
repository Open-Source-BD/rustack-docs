//! `cargo run -p recipe-rate-limiting --example serve`
use std::{net::SocketAddr, time::Duration};

use recipe_rate_limiting::{Limiters, RateLimitConfig, RateLimitState, router};
use recipes_core::{AppState, Config, init_tracing};
use sea_orm::Database;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();
    let config = Config::from_env()?;
    let db = Database::connect(&config.database_url).await?;
    let limiters = Limiters::new(&RateLimitConfig::from_env()?, &config.jwt_secret)?;
    limiters.spawn_cleanup(Duration::from_secs(60));

    let addr = config.app_addr.clone();
    let state = RateLimitState {
        app: AppState { db, config },
    };
    let app = router(state, &limiters);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "listening");
    // Without connect info the limiter has no peer address and every request fails.
    let service = app.into_make_service_with_connect_info::<SocketAddr>();
    axum::serve(listener, service).await?;
    Ok(())
}
