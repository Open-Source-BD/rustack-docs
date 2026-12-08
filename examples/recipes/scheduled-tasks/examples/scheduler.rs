//! Run the scheduler on its own: `cargo run -p recipe-scheduled-tasks --example scheduler`
//! It migrates at startup to be self-contained. In your app, run migrations where they
//! already run (once per deploy), and start the scheduler in the API process: every
//! replica can run it.
use recipe_scheduled_tasks::{DEFAULT_CRON, build_scheduler, migrate, parse_schedule, purge_tick};
use recipes_core::{Config, init_tracing};
use sea_orm::Database;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();
    let config = Config::from_env()?;
    let db = Database::connect(&config.database_url).await?;
    migrate(&db).await?;

    let cron = std::env::var("PURGE_CRON").unwrap_or_else(|_| DEFAULT_CRON.to_string());
    // Build first: the job's first tick is the next one after this moment, so a tick
    // that falls during the catch-up below still fires (late) once `start()` runs.
    let mut scheduler = build_scheduler(db.clone(), &cron).await?;
    // Catch up: run the latest tick now if no replica ran it (say, all were down at 03:00).
    // If it already ran, this only logs "skipped". A failure is logged too; keep starting.
    purge_tick(&db, &parse_schedule(&cron)?).await.ok();
    scheduler.start().await?;

    tokio::signal::ctrl_c().await?;
    // Stops new ticks. It does not wait for a run in progress.
    scheduler.shutdown().await?;
    Ok(())
}
