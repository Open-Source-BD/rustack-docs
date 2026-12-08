//! The work itself: delete sessions that expired more than a day ago.

use chrono::{DateTime, TimeDelta, Utc};
use sea_orm::{ConnectionTrait, DatabaseConnection, DbErr, Statement};

/// How long an expired session is kept, e.g. so "your session expired" can still be told
/// apart from "unknown session".
pub const GRACE: TimeDelta = TimeDelta::days(1);

/// Rows deleted per statement. Small batches keep each transaction short, so a big
/// backlog does not hold locks or bloat the WAL in one go.
pub const BATCH_SIZE: u64 = 5_000;

/// Delete sessions whose `expires_at` is older than `now - GRACE`; returns how many.
///
/// `now` is a parameter, not `Utc::now()`, so tests (and a catch-up run) can pick it.
/// Running it twice deletes nothing the second time: it is safe to repeat.
pub async fn purge_expired_sessions(
    db: &DatabaseConnection,
    now: DateTime<Utc>,
) -> Result<u64, DbErr> {
    let cutoff = now - GRACE;
    let mut total = 0;
    loop {
        let deleted = db
            .execute_raw(Statement::from_sql_and_values(
                db.get_database_backend(),
                "DELETE FROM sessions WHERE id IN (
                    SELECT id FROM sessions WHERE expires_at < $1 LIMIT $2
                )",
                [cutoff.into(), (BATCH_SIZE as i64).into()],
            ))
            .await?
            .rows_affected();
        total += deleted;
        if deleted < BATCH_SIZE {
            return Ok(total);
        }
    }
}
