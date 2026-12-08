//! Run a piece of work on at most one instance at a time, using a Postgres advisory lock.

use std::future::Future;

use recipes_core::AppError;
use sea_orm::{ConnectionTrait, DatabaseConnection, Statement, TransactionTrait};

/// Run `f` only if no other holder of `lock_key` is running; `Ok(None)` means it was skipped.
///
/// The lock is `pg_try_advisory_xact_lock`, taken in a transaction on one pooled
/// connection that stays open while `f` runs. Ending the transaction releases it, on
/// every path: success, error, panic or cancellation (the dropped transaction is rolled
/// back), and a crashed process (Postgres ends the session when the connection drops).
/// `f` runs its queries on the pool, so this needs two connections while it runs.
pub async fn run_exclusive<F, Fut, T>(
    db: &DatabaseConnection,
    lock_key: i64,
    f: F,
) -> Result<Option<T>, AppError>
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = Result<T, AppError>>,
{
    let txn = db.begin().await?;
    let locked: bool = txn
        .query_one_raw(Statement::from_sql_and_values(
            txn.get_database_backend(),
            "SELECT pg_try_advisory_xact_lock($1) AS locked",
            [lock_key.into()],
        ))
        .await?
        .ok_or_else(|| anyhow::anyhow!("pg_try_advisory_xact_lock returned no row"))?
        .try_get("", "locked")?;
    if !locked {
        txn.rollback().await?;
        return Ok(None);
    }

    let result = f().await;

    // The transaction wrote nothing; ending it only releases the lock. If the rollback
    // fails the connection is broken, and Postgres releases the lock when it closes.
    if let Err(error) = txn.rollback().await {
        tracing::warn!(%error, lock_key, "could not release the advisory lock cleanly");
    }
    result.map(Some)
}
