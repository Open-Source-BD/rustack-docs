//! The scheduler: one cron job that purges expired sessions, at most once per tick
//! across replicas, never twice.

use std::time::Instant;

use chrono::Utc;
use croner::Cron;
use recipes_core::AppError;
use sea_orm::DatabaseConnection;
use tokio_cron_scheduler::{Job, JobScheduler};

use crate::{
    purge::purge_expired_sessions,
    tick::{TickOutcome, current_tick, parse_schedule, run_once_per_tick},
};

/// Every day at 03:00:00 UTC. Six fields: second, minute, hour, day of month, month,
/// day of week.
pub const DEFAULT_CRON: &str = "0 0 3 * * *";

/// The job's name in `scheduled_runs`.
pub const PURGE_JOB: &str = "purge_expired_sessions";

/// The advisory lock key for this job. Every job needs its own key, the same in
/// every replica.
pub const PURGE_LOCK_KEY: i64 = 7_001;

/// Build a scheduler with the purge job registered. Call `start()` on it to begin ticking.
pub async fn build_scheduler(db: DatabaseConnection, cron: &str) -> anyhow::Result<JobScheduler> {
    let schedule = parse_schedule(cron)?;
    let scheduler = JobScheduler::new().await?;
    let job = Job::new_async_tz(cron, Utc, move |_id, _scheduler| {
        let (db, schedule) = (db.clone(), schedule.clone());
        Box::pin(async move {
            // The outcome is already logged; the scheduler has no one to return it to.
            let _ = purge_tick(&db, &schedule).await;
        })
    })?;
    scheduler.add(job).await?;
    Ok(scheduler)
}

/// One tick: claim the latest tick, purge, log the outcome. Called by the scheduler, and
/// once at startup to catch up a tick that was missed while every replica was down.
#[tracing::instrument(name = "purge_expired_sessions", skip_all, fields(tick))]
pub async fn purge_tick(
    db: &DatabaseConnection,
    schedule: &Cron,
) -> Result<TickOutcome<u64>, AppError> {
    let started = Instant::now();
    let now = Utc::now();
    let tick = current_tick(schedule, now)?;
    tracing::Span::current().record("tick", tracing::field::display(tick));

    let outcome = run_once_per_tick(db, PURGE_JOB, PURGE_LOCK_KEY, tick, || async {
        Ok::<_, AppError>(purge_expired_sessions(db, now).await?)
    })
    .await;
    let elapsed_ms = started.elapsed().as_millis() as u64;
    match &outcome {
        Ok(TickOutcome::Ran(deleted)) => tracing::info!(deleted, elapsed_ms, "purge finished"),
        Ok(TickOutcome::Locked) => tracing::info!("skipped: another run holds the lock"),
        Ok(TickOutcome::AlreadyRan) => tracing::info!("skipped: this tick already ran"),
        Err(error) => tracing::error!(%error, elapsed_ms, "purge failed"),
    }
    outcome
}
