//! `cargo run -p recipe-file-uploads --example serve` (set `STORAGE` and friends in `.env`)
use recipe_file_uploads::{StorageConfig, UploadsState, build_store, migration::Migrator, router};
use recipes_core::{AppState, Config, init_tracing};
use sea_orm::Database;
use sea_orm_migration::MigratorTrait;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();
    let config = Config::from_env()?;
    let storage = build_store(&StorageConfig::from_env()?)?;
    let db = Database::connect(&config.database_url).await?;
    Migrator::up(&db, None).await?;
    let addr = config.app_addr.clone();
    let state = UploadsState {
        app: AppState { db, config },
        store: storage.store,
        signer: storage.signer,
        max_bytes: 10 * 1024 * 1024,
    };
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "listening");
    axum::serve(listener, router(state)).await?;
    Ok(())
}
