use std::{
    sync::atomic::Ordering,
    time::{Duration, Instant},
};

use axum::{Router, body::Body, http::Request};
use recipe_health_shutdown::{Health, ShutdownTimings, demo_router, serve};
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
    timings: ShutdownTimings,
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
        timings,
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

fn timings(grace_ms: u64, drain_ms: u64) -> ShutdownTimings {
    ShutdownTimings {
        readiness_grace: Duration::from_millis(grace_ms),
        drain_timeout: Duration::from_millis(drain_ms),
    }
}

/// A client that opens a new connection for every request.
fn fresh_client() -> reqwest::Client {
    reqwest::Client::builder()
        .pool_max_idle_per_host(0)
        .build()
        .unwrap()
}

#[tokio::test]
async fn in_flight_request_finishes_on_shutdown() {
    let (db, health, app) = setup().await;
    let (base, shutdown, server) = start(app, health, timings(0, 5_000)).await;
    let client = fresh_client();

    let url = format!("{base}/slow?ms=1000");
    let request = tokio::spawn(async move { client.get(url).send().await.unwrap() });
    tokio::time::sleep(Duration::from_millis(200)).await;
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
    let (base, shutdown, server) = start(app, health.clone(), timings(1_000, 5_000)).await;
    let (slow_client, ready, live, work, late) = (
        fresh_client(),
        fresh_client(),
        fresh_client(),
        fresh_client(),
        fresh_client(),
    );
    assert!(!health.draining.load(Ordering::Acquire));

    let url = format!("{base}/slow?ms=2000");
    let slow = tokio::spawn(async move { slow_client.get(url).send().await.unwrap() });
    tokio::time::sleep(Duration::from_millis(200)).await;
    shutdown.send(()).unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;

    // Inside the grace window: new connections still work, readiness already says draining.
    let res = ready
        .get(format!("{base}/health/ready"))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 503);
    let body: serde_json::Value = res.json().await.unwrap();
    assert_eq!(
        body,
        json!({ "status": "unavailable", "checks": { "database": "draining" } })
    );
    let res = live
        .get(format!("{base}/health/live"))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
    let res = work.get(format!("{base}/slow?ms=10")).send().await.unwrap();
    assert_eq!(res.status(), 200);

    // After the grace the listener is closed, while the slow request is still running.
    tokio::time::sleep(Duration::from_millis(1_000)).await;
    assert!(!slow.is_finished());
    let refused = late.get(format!("{base}/health/live")).send().await;
    assert!(
        refused.is_err(),
        "the listener no longer accepts connections"
    );

    assert_eq!(slow.await.unwrap().status(), 200);
    server.await.unwrap().unwrap();
    db.teardown().await;
}

#[tokio::test]
async fn serve_returns_after_the_drain_timeout() {
    let (db, health, app) = setup().await;
    let (base, shutdown, server) = start(app, health, timings(0, 100)).await;
    let client = fresh_client();

    let url = format!("{base}/slow?ms=3000");
    let request = tokio::spawn(async move { client.get(url).send().await });
    tokio::time::sleep(Duration::from_millis(200)).await;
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
        "serve returned before the request completed"
    );
    request.abort();
    db.teardown().await;
}

#[tokio::test]
async fn serve_records_the_peer_address() {
    use axum::{extract::ConnectInfo, routing::get as route_get};
    use std::net::SocketAddr;

    let (db, health, _app) = setup().await;
    let app = Router::new().route(
        "/peer",
        route_get(
            |ConnectInfo(peer): ConnectInfo<SocketAddr>| async move { peer.ip().to_string() },
        ),
    );
    let (base, shutdown, server) = start(app, health, timings(0, 1_000)).await;

    let res = fresh_client()
        .get(format!("{base}/peer"))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
    assert_eq!(res.text().await.unwrap(), "127.0.0.1");

    shutdown.send(()).unwrap();
    server.await.unwrap().unwrap();
    db.teardown().await;
}
