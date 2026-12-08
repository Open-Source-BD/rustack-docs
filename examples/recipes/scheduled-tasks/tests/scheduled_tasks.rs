use std::{
    collections::HashSet,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU32, Ordering},
    },
    time::Duration,
};

use chrono::{DateTime, TimeDelta, TimeZone, Utc};
use recipe_scheduled_tasks::{
    TickOutcome, build_scheduler, claim_tick, claim_tick_in, current_tick, migrate, parse_schedule,
    purge_expired_sessions, purge_tick, run_exclusive, run_once_per_tick,
};
use recipes_core::{AppError, testing::TestDb};
use sea_orm::{ConnectionTrait, Database, DatabaseConnection, Statement, TransactionTrait};
use tokio_cron_scheduler::Job;

const KEY: i64 = 42;

async fn setup() -> TestDb {
    let db = TestDb::new().await.unwrap();
    migrate(&db.db).await.unwrap();
    db
}

async fn insert_session(db: &DatabaseConnection, expires_at: DateTime<Utc>) {
    db.execute_raw(Statement::from_sql_and_values(
        db.get_database_backend(),
        "INSERT INTO sessions (id, user_id, expires_at) VALUES (gen_random_uuid(), 1, $1)",
        [expires_at.into()],
    ))
    .await
    .unwrap();
}

async fn count_sessions(db: &DatabaseConnection) -> i64 {
    let row = db
        .query_one_raw(Statement::from_string(
            db.get_database_backend(),
            "SELECT count(*) AS n FROM sessions",
        ))
        .await
        .unwrap()
        .unwrap();
    row.try_get("", "n").unwrap()
}

#[tokio::test]
async fn purges_only_old_sessions() {
    let db = setup().await;
    let now = Utc::now();
    insert_session(&db.db, now - TimeDelta::days(2)).await;
    insert_session(&db.db, now - TimeDelta::hours(1)).await;
    insert_session(&db.db, now + TimeDelta::days(1)).await;

    let deleted = purge_expired_sessions(&db.db, now).await.unwrap();

    assert_eq!(deleted, 1);
    assert_eq!(count_sessions(&db.db).await, 2);
    db.teardown().await;
}

#[tokio::test]
async fn purges_more_rows_than_one_batch() {
    let db = setup().await;
    let now = Utc::now();
    db.db
        .execute_raw(Statement::from_sql_and_values(
            db.db.get_database_backend(),
            "INSERT INTO sessions (id, user_id, expires_at)
             SELECT gen_random_uuid(), 1, $1 FROM generate_series(1, 12345)",
            [(now - TimeDelta::days(3)).into()],
        ))
        .await
        .unwrap();
    insert_session(&db.db, now + TimeDelta::days(1)).await;

    let deleted = purge_expired_sessions(&db.db, now).await.unwrap();

    assert_eq!(deleted, 12345);
    assert_eq!(count_sessions(&db.db).await, 1);
    db.teardown().await;
}

#[tokio::test]
async fn only_one_instance_runs() {
    let db = setup().await;
    // Two "instances": two separate connection pools on the same database.
    let other = Database::connect(&db.url).await.unwrap();
    let body = || async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        Ok::<_, AppError>(())
    };

    let (a, b) = tokio::join!(
        run_exclusive(&db.db, KEY, body),
        run_exclusive(&other, KEY, body)
    );

    let ran = [a.unwrap(), b.unwrap()];
    assert_eq!(ran.iter().filter(|r| r.is_some()).count(), 1);
    // A different key is a different lock.
    assert!(
        run_exclusive(&other, KEY + 1, || async { Ok::<_, AppError>(()) })
            .await
            .unwrap()
            .is_some()
    );
    other.close().await.ok();
    db.teardown().await;
}

#[tokio::test]
async fn lock_released_after_panic_or_error() {
    let db = setup().await;
    // The next tick may run on another instance, so check from another pool: a session
    // lock left on a pooled connection would still let that same connection back in.
    let other = Database::connect(&db.url).await.unwrap();

    let failed = run_exclusive(&db.db, KEY, || async {
        Err::<(), _>(AppError::Internal(anyhow::anyhow!("boom")))
    })
    .await;
    assert!(failed.is_err());
    let next = run_exclusive(&other, KEY, || async { Ok::<_, AppError>(1) }).await;
    assert_eq!(next.unwrap(), Some(1));

    // A panic unwinds through `run_exclusive` and drops its transaction.
    let pool = db.db.clone();
    let panicked = tokio::spawn(async move {
        run_exclusive(&pool, KEY, || async {
            if true {
                panic!("job panicked");
            }
            Ok::<_, AppError>(())
        })
        .await
    })
    .await;
    assert!(panicked.is_err());
    // The rollback is queued on drop and sent when the connection goes back to the pool.
    let mut got = None;
    for _ in 0..50 {
        got = run_exclusive(&other, KEY, || async { Ok::<_, AppError>(2) })
            .await
            .unwrap();
        if got.is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(got, Some(2));
    other.close().await.ok();
    db.teardown().await;
}

#[tokio::test]
async fn crashed_holder_does_not_block_the_next_tick() {
    let db = setup().await;
    // Another instance takes the lock and then dies without releasing it.
    let crashed = Database::connect(&db.url).await.unwrap();
    let txn = crashed.begin().await.unwrap();
    let row = txn
        .query_one_raw(Statement::from_sql_and_values(
            txn.get_database_backend(),
            "SELECT pg_backend_pid() AS pid, pg_try_advisory_xact_lock($1) AS locked",
            [KEY.into()],
        ))
        .await
        .unwrap()
        .unwrap();
    let pid: i32 = row.try_get("", "pid").unwrap();
    assert!(row.try_get::<bool>("", "locked").unwrap());

    let blocked = run_exclusive(&db.db, KEY, || async { Ok::<_, AppError>(()) }).await;
    assert_eq!(blocked.unwrap(), None);

    // Kill its backend, as Postgres does when the client's connection drops,
    // and wait (up to 5 s) until it has exited.
    let killed = db
        .db
        .query_one_raw(Statement::from_sql_and_values(
            db.db.get_database_backend(),
            "SELECT pg_terminate_backend($1, 5000) AS killed",
            [pid.into()],
        ))
        .await
        .unwrap()
        .unwrap();
    assert!(killed.try_get::<bool>("", "killed").unwrap());

    let next = run_exclusive(&db.db, KEY, || async { Ok::<_, AppError>(()) }).await;
    assert_eq!(next.unwrap(), Some(()));
    drop(txn);
    crashed.close().await.ok();
    db.teardown().await;
}

#[tokio::test]
async fn scheduler_fires() {
    let db = setup().await;
    insert_session(&db.db, Utc::now() - TimeDelta::days(2)).await;

    let mut scheduler = build_scheduler(db.db.clone(), "*/1 * * * * *")
        .await
        .unwrap();
    let counter = Arc::new(AtomicU32::new(0));
    let c = counter.clone();
    scheduler
        .add(
            Job::new_async("*/1 * * * * *", move |_id, _scheduler| {
                let c = c.clone();
                Box::pin(async move {
                    c.fetch_add(1, Ordering::SeqCst);
                })
            })
            .unwrap(),
        )
        .await
        .unwrap();
    scheduler.start().await.unwrap();

    let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
    while (counter.load(Ordering::SeqCst) == 0 || count_sessions(&db.db).await > 0)
        && tokio::time::Instant::now() < deadline
    {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(counter.load(Ordering::SeqCst) >= 1);
    assert_eq!(count_sessions(&db.db).await, 0, "the purge job ran");

    scheduler.shutdown().await.unwrap();
    // The ticker checks the flag every 500 ms, so one more tick can still fire.
    tokio::time::sleep(Duration::from_millis(700)).await;
    let after_shutdown = counter.load(Ordering::SeqCst);
    tokio::time::sleep(Duration::from_millis(1500)).await;
    assert_eq!(counter.load(Ordering::SeqCst), after_shutdown);
    db.teardown().await;
}

#[tokio::test]
async fn invalid_cron_is_rejected() {
    let db = setup().await;
    // Five fields: classic crontab syntax has no seconds field, this crate requires one.
    assert!(build_scheduler(db.db.clone(), "0 3 * * *").await.is_err());
    db.teardown().await;
}

#[test]
fn current_tick_is_the_latest_occurrence_at_or_before_now() {
    let daily = parse_schedule("0 0 3 * * *").unwrap();
    let at = |h, m, s| Utc.with_ymd_and_hms(2026, 12, 8, h, m, s).unwrap();
    let three = at(3, 0, 0);
    assert_eq!(current_tick(&daily, three).unwrap(), three);
    // A run starts a little after its tick: it still belongs to that tick.
    let late = three + TimeDelta::milliseconds(450);
    assert_eq!(current_tick(&daily, late).unwrap(), three);
    assert_eq!(
        current_tick(&daily, at(2, 59, 59)).unwrap(),
        three - TimeDelta::days(1)
    );
}

#[test]
fn day_of_month_and_day_of_week_must_both_match() {
    // Classic crontab would run on every 1st and every Monday; this runs on a Monday the 1st.
    let schedule = parse_schedule("0 0 3 1 * MON").unwrap();
    let from = Utc.with_ymd_and_hms(2026, 12, 8, 0, 0, 0).unwrap();
    let next = schedule.find_next_occurrence(&from, false).unwrap();
    assert_eq!(next, Utc.with_ymd_and_hms(2027, 2, 1, 3, 0, 0).unwrap());
}

#[tokio::test]
async fn each_tick_runs_once_across_instances() {
    let db = setup().await;
    let other = Database::connect(&db.url).await.unwrap();
    let tick = Utc.with_ymd_and_hms(2026, 12, 8, 3, 0, 0).unwrap();
    let work = || async { Ok::<_, AppError>(()) };

    // Instance A runs the tick and finishes before instance B's scheduler fires.
    let a = run_once_per_tick(&db.db, "test", KEY, tick, work)
        .await
        .unwrap();
    let b = run_once_per_tick(&other, "test", KEY, tick, work)
        .await
        .unwrap();
    assert!(matches!(a, TickOutcome::Ran(())));
    assert!(matches!(b, TickOutcome::AlreadyRan));

    // The next tick runs again, on whichever instance gets there first.
    let next = tick + TimeDelta::days(1);
    let b = run_once_per_tick(&other, "test", KEY, next, work)
        .await
        .unwrap();
    assert!(matches!(b, TickOutcome::Ran(())));
    // Another job name has its own record.
    let c = run_once_per_tick(&db.db, "other", KEY + 1, tick, work)
        .await
        .unwrap();
    assert!(matches!(c, TickOutcome::Ran(())));
    other.close().await.ok();
    db.teardown().await;
}

#[tokio::test]
async fn a_run_still_going_makes_the_next_tick_skip() {
    let db = setup().await;
    let tick = Utc.with_ymd_and_hms(2026, 12, 8, 3, 0, 0).unwrap();
    let slow = || async {
        tokio::time::sleep(Duration::from_millis(300)).await;
        Ok::<_, AppError>(())
    };
    let fast = || async { Ok::<_, AppError>(()) };
    let (first, second) = tokio::join!(run_once_per_tick(&db.db, "test", KEY, tick, slow), async {
        tokio::time::sleep(Duration::from_millis(100)).await;
        run_once_per_tick(&db.db, "test", KEY, tick + TimeDelta::seconds(1), fast).await
    });
    assert!(matches!(first.unwrap(), TickOutcome::Ran(())));
    assert!(matches!(second.unwrap(), TickOutcome::Locked));
    db.teardown().await;
}

#[tokio::test]
async fn two_schedulers_run_each_tick_once() {
    let db = setup().await;
    let schedule = parse_schedule("*/1 * * * * *").unwrap();
    let runs = Arc::new(Mutex::new(Vec::new()));
    // A panic inside a scheduled job is lost in its task, so collect errors instead.
    let errors = Arc::new(Mutex::new(Vec::new()));
    let mut schedulers = Vec::new();
    for _ in 0..2 {
        // Each instance has its own pool, as separate processes would.
        let pool = Database::connect(&db.url).await.unwrap();
        let scheduler = build_scheduler(pool.clone(), "*/1 * * * * *")
            .await
            .unwrap();
        let (runs, errors, schedule) = (runs.clone(), errors.clone(), schedule.clone());
        let job = Job::new_async("*/1 * * * * *", move |_id, _scheduler| {
            let (pool, runs, schedule) = (pool.clone(), runs.clone(), schedule.clone());
            let errors = errors.clone();
            Box::pin(async move {
                let tick = match current_tick(&schedule, Utc::now()) {
                    Ok(tick) => tick,
                    Err(error) => return errors.lock().unwrap().push(error.to_string()),
                };
                let outcome = run_once_per_tick(&pool, "counter", KEY, tick, || async {
                    // Whole seconds, so two runs of one tick count as the same tick.
                    runs.lock().unwrap().push(tick.timestamp());
                    Ok::<_, AppError>(())
                })
                .await;
                if let Err(error) = outcome {
                    errors.lock().unwrap().push(error.to_string());
                }
            })
        })
        .unwrap();
        scheduler.add(job).await.unwrap();
        scheduler.start().await.unwrap();
        schedulers.push(scheduler);
    }

    tokio::time::sleep(Duration::from_millis(3200)).await;
    for scheduler in &mut schedulers {
        scheduler.shutdown().await.unwrap();
    }
    tokio::time::sleep(Duration::from_millis(700)).await;

    assert!(
        errors.lock().unwrap().is_empty(),
        "{:?}",
        errors.lock().unwrap()
    );
    let runs = runs.lock().unwrap().clone();
    let distinct: HashSet<_> = runs.iter().collect();
    assert!(runs.len() >= 2, "ticks ran: {runs:?}");
    assert_eq!(runs.len(), distinct.len(), "a tick ran twice: {runs:?}");
    db.teardown().await;
}

#[tokio::test]
async fn startup_run_catches_up_a_missed_tick() {
    let db = setup().await;
    let daily = parse_schedule("0 0 3 * * *").unwrap();
    insert_session(&db.db, Utc::now() - TimeDelta::days(5)).await;

    // Nothing recorded yet: the latest 03:00 tick was missed, so it runs now.
    let first = purge_tick(&db.db, &daily).await.unwrap();
    assert!(matches!(first, TickOutcome::Ran(1)));
    // A restart (or a second replica starting) later the same day skips it.
    insert_session(&db.db, Utc::now() - TimeDelta::days(5)).await;
    let again = purge_tick(&db.db, &daily).await.unwrap();
    assert!(matches!(again, TickOutcome::AlreadyRan));
    assert_eq!(count_sessions(&db.db).await, 1);

    // Down for two nights: the record is older than the latest tick, so it runs.
    db.db
        .execute_unprepared("UPDATE scheduled_runs SET last_tick = last_tick - interval '2 days'")
        .await
        .unwrap();
    let caught_up = purge_tick(&db.db, &daily).await.unwrap();
    assert!(matches!(caught_up, TickOutcome::Ran(1)));
    db.teardown().await;
}

#[tokio::test]
async fn claim_commits_or_rolls_back_with_the_enqueue() {
    let db = setup().await;
    // A stand-in for `apalis.jobs`: any write that must commit together with the claim.
    db.db
        .execute_unprepared("CREATE TABLE queued (tick timestamptz NOT NULL)")
        .await
        .unwrap();
    let pool = db.db.get_postgres_connection_pool();
    let tick = Utc.with_ymd_and_hms(2026, 12, 8, 3, 0, 0).unwrap();
    let queued = || async {
        let row: (i64,) = sqlx::query_as("SELECT count(*) FROM queued")
            .fetch_one(pool)
            .await
            .unwrap();
        row.0
    };

    // Crash before the commit: the claim and the job roll back together.
    let mut tx = pool.begin().await.unwrap();
    assert!(claim_tick_in(&mut tx, "digest", tick).await.unwrap());
    sqlx::query("INSERT INTO queued (tick) VALUES ($1)")
        .bind(tick)
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.rollback().await.unwrap();
    assert_eq!(queued().await, 0);

    // So the tick can be claimed again, and this time both commit.
    let mut tx = pool.begin().await.unwrap();
    assert!(claim_tick_in(&mut tx, "digest", tick).await.unwrap());
    sqlx::query("INSERT INTO queued (tick) VALUES ($1)")
        .bind(tick)
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(queued().await, 1);

    // Committed: no replica can claim it again, through either flavour.
    let mut tx = pool.begin().await.unwrap();
    assert!(!claim_tick_in(&mut tx, "digest", tick).await.unwrap());
    tx.rollback().await.unwrap();
    assert!(!claim_tick(&db.db, "digest", tick).await.unwrap());
    db.teardown().await;
}
