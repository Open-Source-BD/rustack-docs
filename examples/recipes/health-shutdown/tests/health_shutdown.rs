use std::{
    sync::atomic::Ordering,
    time::{Duration, Instant},
};

use axum::{Router, body::Body, http::Request};
use recipe_health_shutdown::{Health, demo_router, serve};
use recipes_core::testing::{TestDb, send};
use sea_orm::Database;
use serde_json::json;
use tokio::{net::TcpListener, sync::oneshot, task::JoinHandle};

fn get(uri: &str) -> Request<Body> {
    Request::builder().uri(uri).body(Body::empty()).unwrap()
}

async fn setup() -> (TestDb, Health, Router) {
    let db = TestDb::new().await.unwrap();
    let health = Health::new(db.db.clone());
    let app = demo_router(health.clone());
    (db, health, app)
}

/// A real server on a free port. Send on the returned channel to start the shutdown.
async fn start(
    app: Router,
    health: Health,
    drain: Duration,
) -> (String, oneshot::Sender<()>, JoinHandle<anyhow::Result<()>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let (tx, rx) = oneshot::channel::<()>();
    let server = tokio::spawn(serve(
        listener,
        app,
        health,
        async move {
            rx.await.ok();
        },
        drain,
    ));
    (base, tx, server)
}

#[tokio::test]
async fn live_is_ok() {
    let (db, _health, app) = setup().await;
    let res = send(&app, get("/health/live")).await;
    assert_eq!(res.status, 200);
    assert_eq!(res.json, json!({ "status": "ok" }));
    db.teardown().await;
}

#[tokio::test]
async fn ready_is_ok_with_db() {
    let (db, _health, app) = setup().await;
    let res = send(&app, get("/health/ready")).await;
    assert_eq!(res.status, 200);
    assert_eq!(
        res.json,
        json!({ "status": "ok", "checks": { "database": "up" } })
    );
    db.teardown().await;
}

#[tokio::test]
async fn ready_is_503_when_db_gone() {
    let db = TestDb::new().await.unwrap();
    // Its own connection, so dropping the database with FORCE cuts it off.
    let conn = Database::connect(&db.url).await.unwrap();
    let health = Health::new(conn);
    let app = demo_router(health);
    assert_eq!(send(&app, get("/health/ready")).await.status, 200);

    db.teardown().await;

    let started = Instant::now();
    let res = tokio::time::timeout(Duration::from_secs(3), send(&app, get("/health/ready")))
        .await
        .expect("readiness answers within 3s");
    assert_eq!(res.status, 503);
    assert_eq!(
        res.json,
        json!({ "status": "unavailable", "checks": { "database": "down" } })
    );
    assert!(started.elapsed() < Duration::from_secs(3));

    // Liveness never touches the database, so it stays 200.
    let live = send(&app, get("/health/live")).await;
    assert_eq!(live.status, 200);
}

#[tokio::test]
async fn in_flight_request_finishes_on_shutdown() {
    let (db, health, app) = setup().await;
    let (base, shutdown, server) = start(app, health, Duration::from_secs(5)).await;

    let url = format!("{base}/slow?ms=300");
    let request = tokio::spawn(async move { reqwest::get(url).await.unwrap() });
    tokio::time::sleep(Duration::from_millis(50)).await;
    shutdown.send(()).unwrap();

    let res = request.await.unwrap();
    assert_eq!(res.status(), 200);
    let served = tokio::time::timeout(Duration::from_secs(3), server)
        .await
        .expect("serve returns once the request is done")
        .unwrap();
    assert!(served.is_ok());
    db.teardown().await;
}

#[tokio::test]
async fn ready_reports_draining() {
    let (db, health, app) = setup().await;
    let (base, shutdown, server) = start(app.clone(), health.clone(), Duration::from_secs(5)).await;
    assert!(!health.draining.load(Ordering::Acquire));

    let url = format!("{base}/slow?ms=400");
    let request = tokio::spawn(async move { reqwest::get(url).await.unwrap() });
    tokio::time::sleep(Duration::from_millis(50)).await;
    shutdown.send(()).unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;

    // The slow request is still running: this is the middle of the drain.
    assert!(!request.is_finished());
    assert!(health.draining.load(Ordering::Acquire));
    let res = send(&app, get("/health/ready")).await;
    assert_eq!(res.status, 503);
    assert_eq!(
        res.json,
        json!({ "status": "unavailable", "checks": { "database": "draining" } })
    );
    // Liveness stays 200 while draining: the process is healthy, just leaving.
    assert_eq!(send(&app, get("/health/live")).await.status, 200);

    assert_eq!(request.await.unwrap().status(), 200);
    server.await.unwrap().unwrap();
    db.teardown().await;
}

#[tokio::test]
async fn new_connections_are_refused_after_shutdown_starts() {
    let (db, health, app) = setup().await;
    let (base, shutdown, server) = start(app, health, Duration::from_secs(5)).await;
    let url = format!("{base}/slow?ms=400");
    let request = tokio::spawn(async move { reqwest::get(url).await.unwrap() });
    tokio::time::sleep(Duration::from_millis(50)).await;
    shutdown.send(()).unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;

    let late = reqwest::Client::new()
        .get(format!("{base}/health/live"))
        .send()
        .await;
    assert!(late.is_err(), "the listener no longer accepts connections");

    assert_eq!(request.await.unwrap().status(), 200);
    server.await.unwrap().unwrap();
    db.teardown().await;
}

#[tokio::test]
async fn serve_gives_up_after_the_drain_timeout() {
    let (db, health, app) = setup().await;
    let (base, shutdown, server) = start(app, health, Duration::from_millis(100)).await;

    let url = format!("{base}/slow?ms=3000");
    let request = tokio::spawn(async move { reqwest::get(url).await });
    tokio::time::sleep(Duration::from_millis(50)).await;
    let started = Instant::now();
    shutdown.send(()).unwrap();

    let served = tokio::time::timeout(Duration::from_secs(2), server)
        .await
        .expect("serve returns without waiting for the slow request")
        .unwrap();
    assert!(served.is_ok());
    assert!(started.elapsed() < Duration::from_secs(2));
    assert!(
        !request.is_finished(),
        "the request was abandoned, not answered"
    );
    request.abort();
    db.teardown().await;
}
