//! The job, what it does, and how it gets into the queue.

use std::time::Duration;

use apalis::prelude::TaskBuilder;
use apalis_postgres::{Config, PgConnection, PostgresStorage, queries::push_tasks};
use sea_orm::{ConnectionTrait, DatabaseConnection, Statement};
use serde::{Deserialize, Serialize};

/// The queue name. Producers and workers must agree on it.
pub const QUEUE: &str = "welcome";

/// The job's arguments, stored as JSON in `apalis.jobs`. Keep them small: an id, not a
/// copy of the row, so the job reads fresh data when it runs.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WelcomeJob {
    pub user_id: i32,
}

/// The side effect. In a real app this sends the welcome email; tests swap in fakes.
#[async_trait::async_trait]
pub trait Welcomer: Send + Sync + 'static {
    async fn welcome(&self, user_id: i32) -> anyhow::Result<()>;
}

/// Marks the user as welcomed. Safe to run twice: the second run changes nothing.
pub struct DbWelcomer {
    db: DatabaseConnection,
}

impl DbWelcomer {
    pub fn new(db: DatabaseConnection) -> Self {
        Self { db }
    }
}

#[async_trait::async_trait]
impl Welcomer for DbWelcomer {
    async fn welcome(&self, user_id: i32) -> anyhow::Result<()> {
        self.db
            .execute_raw(Statement::from_sql_and_values(
                self.db.get_database_backend(),
                "UPDATE users SET welcomed_at = now() WHERE id = $1 AND welcomed_at IS NULL",
                [user_id.into()],
            ))
            .await?;
        Ok(())
    }
}

/// Storage settings shared by every worker on this queue.
pub fn storage_config() -> Config {
    Config::default()
        .queue(QUEUE)
        // Jobs locked per fetch. Fetched jobs wait, locked, for a free slot, so keep this
        // near `WorkerConfig::concurrency` or one worker hoards jobs others could run.
        .batch_size(4)
        .heartbeat_interval(Duration::from_secs(15))
        .missed_heartbeats(4)
}

/// The queue, on SeaORM's connection pool (one pool, one `sqlx`).
pub fn storage(db: &DatabaseConnection, config: Config) -> PostgresStorage<WelcomeJob> {
    PostgresStorage::new(db.get_postgres_connection_pool()).with_config(config)
}

/// Insert the job using the caller's connection, so it can be part of their transaction.
pub async fn enqueue(conn: &mut PgConnection, job: &WelcomeJob) -> anyhow::Result<()> {
    let task = TaskBuilder::new(serde_json::to_vec(job)?).build();
    push_tasks(conn, QUEUE, vec![task]).await?;
    Ok(())
}
