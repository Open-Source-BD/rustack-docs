//! Scheduled tasks with tokio-cron-scheduler: a nightly purge of expired sessions that
//! runs at most once per tick, never twice, even when every replica runs the scheduler.

mod lock;
pub mod migration;
mod purge;
mod scheduler;
mod tick;

use sea_orm::DatabaseConnection;
use sea_orm_migration::MigratorTrait;

pub use lock::run_exclusive;
pub use purge::{BATCH_SIZE, GRACE, purge_expired_sessions};
pub use scheduler::{DEFAULT_CRON, PURGE_JOB, PURGE_LOCK_KEY, build_scheduler, purge_tick};
pub use tick::{
    TickOutcome, claim_tick, claim_tick_in, current_tick, parse_schedule, run_once_per_tick,
};

pub async fn migrate(db: &DatabaseConnection) -> anyhow::Result<()> {
    migration::Migrator::up(db, None).await?;
    Ok(())
}
