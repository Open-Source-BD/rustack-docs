//! Once per tick: each replica's scheduler fires; only the first to claim the tick runs it.

use std::future::Future;

use chrono::{DateTime, SubsecRound, Utc};
use croner::{
    Cron,
    parser::{CronParser, Seconds},
};
use recipes_core::AppError;
use sea_orm::{ConnectionTrait, DatabaseConnection, DbErr, Statement};

use crate::lock::run_exclusive;

/// What happened when a replica's scheduler fired.
#[derive(Debug)]
pub enum TickOutcome<T> {
    /// This replica ran the job for the tick.
    Ran(T),
    /// Another run holds the lock: this tick on another replica, or an earlier tick
    /// that is still going.
    Locked,
    /// The tick was already run, by this replica or another one.
    AlreadyRan,
}

/// Parse a cron expression with the settings tokio-cron-scheduler uses (seconds field
/// required; day of month and day of week must both match), so both see the same ticks.
pub fn parse_schedule(cron: &str) -> anyhow::Result<Cron> {
    let schedule = CronParser::builder()
        .seconds(Seconds::Required)
        .dom_and_dow(true)
        .build()
        .parse(cron)?;
    Ok(schedule)
}

/// The tick a run belongs to: the latest occurrence at or before `now`. The scheduler
/// starts a run up to half a second after its tick, so `now` is a little past it.
pub fn current_tick(schedule: &Cron, now: DateTime<Utc>) -> anyhow::Result<DateTime<Utc>> {
    // croner keeps the fraction of a second it was given; drop it, or every replica
    // would get its own "tick" (03:00:00.120, 03:00:00.480) and each would run.
    Ok(schedule.find_previous_occurrence(&now.trunc_subsecs(0), true)?)
}

/// Record `tick` as run for `job`. `false` if this tick (or a later one) is already recorded.
/// One statement, so two replicas claiming at once cannot both win. Pass a transaction to
/// make the claim commit (or roll back) together with other writes, such as an enqueue.
pub async fn claim_tick<C: ConnectionTrait>(
    db: &C,
    job: &str,
    tick: DateTime<Utc>,
) -> Result<bool, DbErr> {
    let claimed = db
        .query_one_raw(Statement::from_sql_and_values(
            db.get_database_backend(),
            "INSERT INTO scheduled_runs (job, last_tick) VALUES ($1, $2)
             ON CONFLICT (job) DO UPDATE SET last_tick = excluded.last_tick
             WHERE scheduled_runs.last_tick < excluded.last_tick
             RETURNING job",
            [job.into(), tick.into()],
        ))
        .await?;
    Ok(claimed.is_some())
}

/// Run `f` for `tick` unless another run holds `lock_key` or the tick was already run.
///
/// The lock stops two runs overlapping; the claim stops a second replica, whose scheduler
/// fires a moment later, from running the same tick again after the first one finished.
pub async fn run_once_per_tick<F, Fut, T>(
    db: &DatabaseConnection,
    job: &str,
    lock_key: i64,
    tick: DateTime<Utc>,
    f: F,
) -> Result<TickOutcome<T>, AppError>
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = Result<T, AppError>>,
{
    let outcome = run_exclusive(db, lock_key, || async {
        if !claim_tick(db, job, tick).await? {
            return Ok(TickOutcome::AlreadyRan);
        }
        f().await.map(TickOutcome::Ran)
    })
    .await?;
    Ok(outcome.unwrap_or(TickOutcome::Locked))
}
