//! `cargo run -p recipe-email --example serve`
use recipe_email::{EmailState, MailConfig, Mailer, router};
use recipes_core::{AppState, Config, init_tracing};
use sea_orm::Database;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();
    let config = Config::from_env()?;
    let db = Database::connect(&config.database_url).await?;
    let mailer = Mailer::new(&MailConfig::from_env()?)?;
    let addr = config.app_addr.clone();
    let app = router(EmailState::new(AppState { db, config }, mailer));
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "listening");
    axum::serve(listener, app).await?;
    Ok(())
}
