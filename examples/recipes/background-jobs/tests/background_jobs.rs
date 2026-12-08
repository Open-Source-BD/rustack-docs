use std::{
    future::Future,
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
    },
    time::Duration,
};

use axum::http::StatusCode;
use recipe_background_jobs::{
    DbWelcomer, Welcomer, WorkerConfig, migrate, router, storage, storage_config, worker,
};
use recipes_core::testing::{TestDb, json_request, send, test_state};
use sea_orm::{ConnectionTrait, DatabaseConnection, Statement};
use serde_json::json;
use tokio::{sync::oneshot, task::JoinHandle};

/// Fast heartbeats, so a crashed worker is noticed within a second and an idle worker
/// polls often enough that a job that should not run again would.
fn fast_storage(
    db: &DatabaseConnection,
) -> apalis_postgres::PostgresStorage<recipe_background_jobs::WelcomeJob> {
    storage(
        db,
        storage_config()
            .heartbeat_interval(Duration::from_millis(250))
            .missed_heartbeats(4),
    )
}

fn fast_config() -> WorkerConfig {
    WorkerConfig {
        backoff: Duration::from_millis(20),
        ..WorkerConfig::default()
    }
}

async fn setup() -> TestDb {
    let db = TestDb::new().await.unwrap();
    migrate(&db.db).await.unwrap();
    db
}

/// Start a worker in the background; send on the returned channel to shut it down.
fn spawn_worker(
    db: &DatabaseConnection,
    welcomer: Arc<dyn Welcomer>,
    cfg: WorkerConfig,
) -> (oneshot::Sender<()>, JoinHandle<anyhow::Result<()>>) {
    let (tx, rx) = oneshot::channel::<()>();
    let fut = worker(fast_storage(db), welcomer, cfg, async move {
        rx.await.ok();
    });
    (tx, tokio::spawn(fut))
}

async fn stop(tx: oneshot::Sender<()>, handle: JoinHandle<anyhow::Result<()>>) {
    tx.send(()).ok();
    tokio::time::timeout(Duration::from_secs(10), handle)
        .await
        .expect("worker stops within 10s")
        .expect("worker task did not panic")
        .expect("worker returned Ok");
}

/// Poll `check` every 20 ms until it returns `Some`, for at most 10 s.
async fn eventually<T, F, Fut>(what: &str, mut check: F) -> T
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Option<T>>,
{
    let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(v) = check().await {
            return v;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "timed out waiting for {what}"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

async fn insert_user(db: &DatabaseConnection, email: &str) -> i32 {
    let row = db
        .query_one_raw(Statement::from_sql_and_values(
            db.get_database_backend(),
            "INSERT INTO users (email) VALUES ($1) RETURNING id",
            [email.into()],
        ))
        .await
        .unwrap()
        .unwrap();
    row.try_get("", "id").unwrap()
}

async fn welcomed_at(db: &DatabaseConnection, id: i32) -> Option<String> {
    let row = db
        .query_one_raw(Statement::from_sql_and_values(
            db.get_database_backend(),
            "SELECT welcomed_at::text AS welcomed_at FROM users WHERE id = $1",
            [id.into()],
        ))
        .await
        .unwrap()
        .unwrap();
    row.try_get("", "welcomed_at").unwrap()
}

/// `(status, attempts)` of the only job in the queue.
async fn job(db: &DatabaseConnection) -> Option<(String, i32)> {
    let row = db
        .query_one_raw(Statement::from_string(
            db.get_database_backend(),
            "SELECT status, attempts FROM apalis.jobs",
        ))
        .await
        .unwrap()?;
    Some((
        row.try_get("", "status").unwrap(),
        row.try_get("", "attempts").unwrap(),
    ))
}

async fn count(db: &DatabaseConnection, table: &str) -> i64 {
    let row = db
        .query_one_raw(Statement::from_string(
            db.get_database_backend(),
            format!("SELECT count(*) AS n FROM {table}"),
        ))
        .await
        .unwrap()
        .unwrap();
    row.try_get("", "n").unwrap()
}

async fn wait_for_status(db: &DatabaseConnection, status: &str) -> i32 {
    eventually(&format!("job status {status}"), || async {
        match job(db).await {
            Some((s, attempts)) if s == status => Some(attempts),
            _ => None,
        }
    })
    .await
}

/// Fails `failures` times, then succeeds. Counts every call.
struct Flaky {
    failures: u32,
    calls: AtomicU32,
}

#[async_trait::async_trait]
impl Welcomer for Flaky {
    async fn welcome(&self, _user_id: i32) -> anyhow::Result<()> {
        let call = self.calls.fetch_add(1, Ordering::SeqCst) + 1;
        if call <= self.failures {
            anyhow::bail!("smtp unavailable (call {call})");
        }
        Ok(())
    }
}

/// Signals when it starts, then hangs (to be killed) or finishes after `delay`.
struct Slow {
    started: tokio::sync::mpsc::UnboundedSender<()>,
    delay: Option<Duration>,
    inner: DbWelcomer,
}

#[async_trait::async_trait]
impl Welcomer for Slow {
    async fn welcome(&self, user_id: i32) -> anyhow::Result<()> {
        self.started.send(()).ok();
        match self.delay {
            Some(d) => tokio::time::sleep(d).await,
            None => std::future::pending::<()>().await,
        }
        self.inner.welcome(user_id).await
    }
}

#[tokio::test]
async fn enqueued_job_runs() {
    let db = setup().await;
    let app = router(test_state(&db));

    let res = send(
        &app,
        json_request(
            "POST",
            "/users",
            Some(json!({ "email": "ada@example.com" })),
            None,
        ),
    )
    .await;
    assert_eq!(res.status, StatusCode::CREATED);
    let id = res.json["id"].as_i64().unwrap() as i32;
    assert_eq!(job(&db.db).await.unwrap().0, "Pending");

    let welcomer = Arc::new(DbWelcomer::new(db.db.clone()));
    let (tx, handle) = spawn_worker(&db.db, welcomer, fast_config());
    eventually("welcomed_at to be set", || async {
        welcomed_at(&db.db, id).await
    })
    .await;
    assert_eq!(wait_for_status(&db.db, "Done").await, 1);
    stop(tx, handle).await;
    db.teardown().await;
}

#[tokio::test]
async fn invalid_email_is_rejected_without_a_job() {
    let db = setup().await;
    let app = router(test_state(&db));

    let res = send(
        &app,
        json_request(
            "POST",
            "/users",
            Some(json!({ "email": "not-an-email" })),
            None,
        ),
    )
    .await;
    assert_eq!(res.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(res.json["fields"]["email"].is_array());
    assert_eq!(count(&db.db, "users").await, 0);
    assert_eq!(count(&db.db, "apalis.jobs").await, 0);
    db.teardown().await;
}

#[tokio::test]
async fn user_and_job_commit_together() {
    let db = setup().await;
    let app = router(test_state(&db));
    // Make the job insert fail: the user insert must roll back with it.
    db.db
        .execute_unprepared("ALTER TABLE apalis.jobs RENAME TO jobs_gone")
        .await
        .unwrap();

    let res = send(
        &app,
        json_request(
            "POST",
            "/users",
            Some(json!({ "email": "ada@example.com" })),
            None,
        ),
    )
    .await;
    assert_eq!(res.status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(res.json, json!({ "error": "internal server error" }));
    assert_eq!(count(&db.db, "users").await, 0);
    db.teardown().await;
}

#[tokio::test]
async fn job_is_retried_until_success() {
    let db = setup().await;
    let app = router(test_state(&db));
    send(
        &app,
        json_request(
            "POST",
            "/users",
            Some(json!({ "email": "ada@example.com" })),
            None,
        ),
    )
    .await;

    let flaky = Arc::new(Flaky {
        failures: 2,
        calls: AtomicU32::new(0),
    });
    let (tx, handle) = spawn_worker(&db.db, flaky.clone(), fast_config());
    assert_eq!(wait_for_status(&db.db, "Done").await, 3);
    assert_eq!(flaky.calls.load(Ordering::SeqCst), 3);
    stop(tx, handle).await;
    db.teardown().await;
}

#[tokio::test]
async fn job_gives_up_after_max_attempts() {
    let db = setup().await;
    let app = router(test_state(&db));
    send(
        &app,
        json_request(
            "POST",
            "/users",
            Some(json!({ "email": "ada@example.com" })),
            None,
        ),
    )
    .await;

    let broken = Arc::new(Flaky {
        failures: u32::MAX,
        calls: AtomicU32::new(0),
    });
    let cfg = WorkerConfig {
        max_attempts: 2,
        ..fast_config()
    };
    let (tx, handle) = spawn_worker(&db.db, broken.clone(), cfg);
    assert_eq!(wait_for_status(&db.db, "Killed").await, 2);
    // Several heartbeats (and fetches) later, nothing has picked it up again.
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(job(&db.db).await.unwrap(), ("Killed".to_string(), 2));
    assert_eq!(broken.calls.load(Ordering::SeqCst), 2);

    // The dead job keeps its last error, which is what a dashboard or alert reads.
    let row = db
        .db
        .query_one_raw(Statement::from_string(
            db.db.get_database_backend(),
            "SELECT last_result->>'Err' AS error FROM apalis.jobs WHERE status = 'Killed'",
        ))
        .await
        .unwrap()
        .unwrap();
    let error: String = row.try_get("", "error").unwrap();
    assert!(error.contains("smtp unavailable (call 2)"), "{error}");

    // After a fix, putting it back to Pending gives it a fresh set of attempts.
    db.db.execute_unprepared(REQUEUE_KILLED).await.unwrap();
    assert_eq!(wait_for_status(&db.db, "Killed").await, 2);
    eventually("the requeued job to run twice more", || async {
        (broken.calls.load(Ordering::SeqCst) == 4).then_some(())
    })
    .await;
    stop(tx, handle).await;
    db.teardown().await;
}

/// The statement from the page's "Make it production-ready" section.
const REQUEUE_KILLED: &str = "UPDATE apalis.jobs
SET status = 'Pending', attempts = 0, run_at = now(),
    lock_by = NULL, lock_at = NULL, done_at = NULL
WHERE job_type = 'welcome' AND status = 'Killed'";

#[tokio::test]
async fn slow_job_times_out_and_is_retried() {
    let db = setup().await;
    let app = router(test_state(&db));
    let res = send(
        &app,
        json_request(
            "POST",
            "/users",
            Some(json!({ "email": "ada@example.com" })),
            None,
        ),
    )
    .await;
    let id = res.json["id"].as_i64().unwrap() as i32;

    // Every attempt hangs; the timeout ends each one, and the last one kills the job.
    let (started, _rx) = tokio::sync::mpsc::unbounded_channel();
    let hanging = Arc::new(Slow {
        started,
        delay: None,
        inner: DbWelcomer::new(db.db.clone()),
    });
    let cfg = WorkerConfig {
        max_attempts: 2,
        job_timeout: Duration::from_millis(100),
        ..fast_config()
    };
    let (tx, handle) = spawn_worker(&db.db, hanging, cfg);
    assert_eq!(wait_for_status(&db.db, "Killed").await, 2);
    assert_eq!(welcomed_at(&db.db, id).await, None);
    stop(tx, handle).await;
    db.teardown().await;
}

#[tokio::test]
async fn duplicate_delivery_is_harmless() {
    let db = setup().await;
    let id = insert_user(&db.db, "ada@example.com").await;
    let welcomer = DbWelcomer::new(db.db.clone());

    welcomer.welcome(id).await.unwrap();
    let first = welcomed_at(&db.db, id).await.expect("set by the first run");
    tokio::time::sleep(Duration::from_millis(20)).await;
    welcomer.welcome(id).await.unwrap();
    assert_eq!(welcomed_at(&db.db, id).await, Some(first));
    db.teardown().await;
}

#[tokio::test]
async fn shutdown_waits_for_the_running_job() {
    let db = setup().await;
    let app = router(test_state(&db));
    let res = send(
        &app,
        json_request(
            "POST",
            "/users",
            Some(json!({ "email": "ada@example.com" })),
            None,
        ),
    )
    .await;
    let id = res.json["id"].as_i64().unwrap() as i32;

    let (started, mut started_rx) = tokio::sync::mpsc::unbounded_channel();
    let slow = Arc::new(Slow {
        started,
        delay: Some(Duration::from_millis(300)),
        inner: DbWelcomer::new(db.db.clone()),
    });
    let (tx, handle) = spawn_worker(&db.db, slow, fast_config());
    tokio::time::timeout(Duration::from_secs(10), started_rx.recv())
        .await
        .expect("job starts within 10s");

    // Shut down mid-job: `worker` returns only after the job finished and was recorded.
    stop(tx, handle).await;
    assert!(welcomed_at(&db.db, id).await.is_some());
    assert_eq!(job(&db.db).await.unwrap(), ("Done".to_string(), 1));
    db.teardown().await;
}

#[tokio::test]
async fn crashed_workers_job_is_picked_up_again() {
    let db = setup().await;
    let app = router(test_state(&db));
    let res = send(
        &app,
        json_request(
            "POST",
            "/users",
            Some(json!({ "email": "ada@example.com" })),
            None,
        ),
    )
    .await;
    let id = res.json["id"].as_i64().unwrap() as i32;

    // Worker A takes the job and hangs; then it "crashes": no ack, no more heartbeats.
    let (started, mut started_rx) = tokio::sync::mpsc::unbounded_channel();
    let hanging = Arc::new(Slow {
        started,
        delay: None,
        inner: DbWelcomer::new(db.db.clone()),
    });
    let (_tx_a, handle_a) = spawn_worker(&db.db, hanging, fast_config());
    tokio::time::timeout(Duration::from_secs(10), started_rx.recv())
        .await
        .expect("worker A starts the job");
    handle_a.abort();
    assert!(handle_a.await.unwrap_err().is_cancelled());
    assert_eq!(welcomed_at(&db.db, id).await, None);

    // Worker B re-enqueues it once A has missed its heartbeats, then runs it.
    let welcomer = Arc::new(DbWelcomer::new(db.db.clone()));
    let (tx_b, handle_b) = spawn_worker(&db.db, welcomer, fast_config());
    eventually("welcomed_at to be set", || async {
        welcomed_at(&db.db, id).await
    })
    .await;
    // The crashed run counts as an attempt.
    assert_eq!(wait_for_status(&db.db, "Done").await, 2);
    stop(tx_b, handle_b).await;
    db.teardown().await;
}

/// Panics for one user, works for everyone else.
struct PanicsFor {
    user_id: i32,
    inner: DbWelcomer,
}

#[async_trait::async_trait]
impl Welcomer for PanicsFor {
    async fn welcome(&self, user_id: i32) -> anyhow::Result<()> {
        if user_id == self.user_id {
            panic!("bug in the welcome job");
        }
        self.inner.welcome(user_id).await
    }
}

#[tokio::test]
async fn panicking_job_is_killed_and_the_worker_keeps_going() {
    let db = setup().await;
    let app = router(test_state(&db));
    let mut ids = Vec::new();
    for email in ["bad@example.com", "good@example.com"] {
        let res = send(
            &app,
            json_request("POST", "/users", Some(json!({ "email": email })), None),
        )
        .await;
        ids.push(res.json["id"].as_i64().unwrap() as i32);
    }

    let welcomer = Arc::new(PanicsFor {
        user_id: ids[0],
        inner: DbWelcomer::new(db.db.clone()),
    });
    let (tx, handle) = spawn_worker(&db.db, welcomer, fast_config());
    eventually("the second user to be welcomed", || async {
        welcomed_at(&db.db, ids[1]).await
    })
    .await;
    let statuses = eventually("both jobs to settle", || async {
        let rows = db
            .db
            .query_all_raw(Statement::from_string(
                db.db.get_database_backend(),
                "SELECT status, attempts FROM apalis.jobs ORDER BY status",
            ))
            .await
            .unwrap();
        let rows: Vec<(String, i32)> = rows
            .iter()
            .map(|r| {
                (
                    r.try_get("", "status").unwrap(),
                    r.try_get("", "attempts").unwrap(),
                )
            })
            .collect();
        (rows.len() == 2 && rows.iter().all(|(s, _)| s == "Done" || s == "Killed")).then_some(rows)
    })
    .await;
    // A panic is a bug, not a blip: no retries.
    assert_eq!(
        statuses,
        vec![("Done".to_string(), 1), ("Killed".to_string(), 1)]
    );
    stop(tx, handle).await;
    db.teardown().await;
}
