//! The worker: fetches welcome jobs, runs them with a timeout, retries with backoff.

use std::{any::Any, future::Future, panic::AssertUnwindSafe, sync::Arc, time::Duration};

use apalis::{
    layers::retry::{
        HasherRng,
        backoff::{ExponentialBackoffMaker, MakeBackoff},
    },
    prelude::*,
};
use apalis_postgres::PostgresStorage;
use futures_util::FutureExt;

use crate::jobs::{WelcomeJob, Welcomer};

#[derive(Clone, Debug)]
pub struct WorkerConfig {
    /// Jobs this worker runs at the same time.
    pub concurrency: usize,
    /// Runs in total, the first one included. The last failure marks the job `Killed`.
    pub max_attempts: u32,
    /// Longest a single run may take; a run that takes longer counts as a failure.
    pub job_timeout: Duration,
    /// Wait before the first retry. It doubles each time (plus jitter), up to 64x.
    pub backoff: Duration,
}

impl Default for WorkerConfig {
    fn default() -> Self {
        Self {
            concurrency: 4,
            max_attempts: 5,
            job_timeout: Duration::from_secs(30),
            backoff: Duration::from_secs(1),
        }
    }
}

/// A named type for the shared welcomer (apalis looks data up by type).
#[derive(Clone)]
struct WelcomerData(Arc<dyn Welcomer>);

/// Run one job. On the last allowed attempt, a failure becomes an `AbortError`:
/// apalis then stores the job as `Killed` and never fetches it again.
async fn welcome(
    job: WelcomeJob,
    Data(WelcomerData(welcomer)): Data<WelcomerData>,
    cfg: Data<WorkerConfig>,
    attempt: Attempt,
) -> Result<(), BoxDynError> {
    let run = AssertUnwindSafe(welcomer.welcome(job.user_id)).catch_unwind();
    let result = match tokio::time::timeout(cfg.job_timeout, run).await {
        Ok(Ok(result)) => result,
        // A panic is a bug, not a blip: kill the job now instead of retrying it.
        Ok(Err(panic)) => {
            let message = panic_message(&panic);
            tracing::error!(user_id = job.user_id, %message, "welcome job panicked");
            return Err(AbortError::new(anyhow::anyhow!("panicked: {message}")).into());
        }
        Err(_) => Err(anyhow::anyhow!("timed out after {:?}", cfg.job_timeout)),
    };
    let Err(error) = result else {
        return Ok(());
    };

    let attempt = attempt.current();
    if attempt >= cfg.max_attempts as usize {
        tracing::error!(user_id = job.user_id, attempt, %error, "welcome job failed for good");
        return Err(AbortError::new(error).into());
    }
    tracing::warn!(user_id = job.user_id, attempt, %error, "welcome job failed, will retry");
    Err(error.into())
}

fn panic_message(panic: &Box<dyn Any + Send>) -> String {
    if let Some(s) = panic.downcast_ref::<&str>() {
        s.to_string()
    } else if let Some(s) = panic.downcast_ref::<String>() {
        s.clone()
    } else {
        "unknown panic".to_string()
    }
}

/// Run a worker until `shutdown` resolves, then stop fetching, let running jobs
/// finish and record their results, and return.
pub async fn worker(
    storage: PostgresStorage<WelcomeJob>,
    welcomer: Arc<dyn Welcomer>,
    cfg: WorkerConfig,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> anyhow::Result<()> {
    anyhow::ensure!(cfg.concurrency > 0, "concurrency must be at least 1");
    let backoff =
        ExponentialBackoffMaker::new(cfg.backoff, cfg.backoff * 64, 1.0, HasherRng::default())
            .map_err(|e| anyhow::anyhow!("invalid backoff: {e:?}"))?
            .make_backoff();
    let retries = cfg.max_attempts.saturating_sub(1) as usize;

    // Unique per process: apalis tracks liveness (and crashed workers) by this name.
    let name = format!("welcome-{}", uuid::Uuid::new_v4());
    WorkerBuilder::new(name)
        .backend(storage.with_pubsub())
        .data(WelcomerData(welcomer))
        .data(cfg.clone())
        .concurrency(cfg.concurrency)
        .retry(RetryPolicy::retries(retries).with_backoff(backoff))
        .build(welcome)
        .run_until(async move {
            shutdown.await;
            Ok::<(), WorkerError>(())
        })
        .await?;
    Ok(())
}
