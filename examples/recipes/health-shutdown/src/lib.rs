//! Liveness and readiness endpoints, plus a `serve` that drains in-flight requests on shutdown.

use std::{
    future::{Future, IntoFuture},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use axum::{Json, Router, extract::State, http::StatusCode, routing::get};
use recipes_core::AppError;
use sea_orm::DatabaseConnection;
use serde_json::{Value, json};
use tokio::{net::TcpListener, signal, sync::oneshot};

/// How long the database check may take before the service counts as not ready.
const DB_PING_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Clone)]
pub struct Health {
    pub db: DatabaseConnection,
    /// Set once shutdown starts; readiness then answers 503 so traffic moves away.
    pub draining: Arc<AtomicBool>,
}

impl Health {
    pub fn new(db: DatabaseConnection) -> Self {
        Self {
            db,
            draining: Arc::new(AtomicBool::new(false)),
        }
    }
}

/// `GET /health/live` and `GET /health/ready`. Merge them into your router.
pub fn routes(health: Health) -> Router {
    Router::new()
        .route("/health/live", get(live))
        .route("/health/ready", get(ready))
        .with_state(health)
}

/// Liveness: the process is running and can answer. It never touches a dependency,
/// because a restart would not fix a database outage.
async fn live() -> Result<Json<Value>, AppError> {
    Ok(Json(json!({ "status": "ok" })))
}

/// Readiness: this instance can take traffic right now.
async fn ready(State(health): State<Health>) -> Result<(StatusCode, Json<Value>), AppError> {
    let database = if health.draining.load(Ordering::Acquire) {
        "draining"
    } else {
        match tokio::time::timeout(DB_PING_TIMEOUT, health.db.ping()).await {
            Ok(Ok(())) => "up",
            Ok(Err(err)) => {
                tracing::warn!(error = %err, "readiness: database ping failed");
                "down"
            }
            Err(_) => {
                tracing::warn!("readiness: database ping timed out");
                "down"
            }
        }
    };
    if database == "up" {
        Ok((
            StatusCode::OK,
            Json(json!({ "status": "ok", "checks": { "database": database } })),
        ))
    } else {
        Ok((
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "status": "unavailable", "checks": { "database": database } })),
        ))
    }
}

/// Resolves on Ctrl-C, or on SIGTERM (the signal Kubernetes and `docker stop` send).
pub async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(err) = signal::ctrl_c().await {
            tracing::error!(error = %err, "cannot listen for Ctrl-C");
            std::future::pending::<()>().await;
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match signal::unix::signal(signal::unix::SignalKind::terminate()) {
            Ok(mut sigterm) => {
                sigterm.recv().await;
            }
            Err(err) => {
                tracing::error!(error = %err, "cannot listen for SIGTERM");
                std::future::pending::<()>().await;
            }
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
}

/// How long `serve` waits at each stage of a shutdown.
#[derive(Clone, Copy, Debug)]
pub struct ShutdownTimings {
    /// After `draining` is set, keep accepting connections this long, so probes and load
    /// balancers see readiness fail while the listener is still open. Use zero if a
    /// `preStop` sleep already covers it.
    pub readiness_grace: Duration,
    /// After the grace, how long in-flight requests get to finish.
    pub drain_timeout: Duration,
}

/// Serve `app` until `shutdown` resolves, then drain.
///
/// In order: `shutdown` resolves; `health.draining` is set (readiness answers 503
/// `draining`); `readiness_grace` passes with the listener still open; the listener
/// stops accepting connections; in-flight requests get up to `drain_timeout` to finish.
/// If they do not, `serve` returns `Ok` anyway. It does not cancel them: axum runs each
/// connection in its own task, so those handlers keep running (and may still answer)
/// until the Tokio runtime shuts down, normally when `main` returns.
///
/// Each connection's peer address is recorded (`ConnectInfo<SocketAddr>`), so handlers
/// and per-IP rate limiting can read it.
pub async fn serve(
    listener: TcpListener,
    app: Router,
    health: Health,
    shutdown: impl Future<Output = ()> + Send + 'static,
    timings: ShutdownTimings,
) -> anyhow::Result<()> {
    let (draining_tx, draining_rx) = oneshot::channel::<()>();
    let app = app.into_make_service_with_connect_info::<std::net::SocketAddr>();
    let server = axum::serve(listener, app).with_graceful_shutdown(async move {
        shutdown.await;
        // Flag first, then wait: readiness says "draining" while the listener is still open.
        health.draining.store(true, Ordering::Release);
        tracing::info!(grace = ?timings.readiness_grace, "shutdown requested: draining");
        tokio::time::sleep(timings.readiness_grace).await;
        // Returning from this future is what makes axum stop accepting connections.
        draining_tx.send(()).ok();
    });
    let server = std::pin::pin!(server.into_future());

    tokio::select! {
        result = server => result?,
        () = async {
            if draining_rx.await.is_ok() {
                tokio::time::sleep(timings.drain_timeout).await;
            } else {
                std::future::pending::<()>().await;
            }
        } => {
            tracing::warn!(drain_timeout = ?timings.drain_timeout, "drain timeout reached: not waiting for in-flight requests any longer");
        }
    }
    Ok(())
}

#[cfg(feature = "demo")]
#[derive(serde::Deserialize)]
struct SlowParams {
    #[serde(default = "default_slow_ms")]
    ms: u64,
}

#[cfg(feature = "demo")]
fn default_slow_ms() -> u64 {
    300
}

#[cfg(feature = "demo")]
async fn slow(
    recipes_core::AppQuery(params): recipes_core::AppQuery<SlowParams>,
) -> Result<&'static str, AppError> {
    // Capped, so a typo cannot park a request for an hour.
    tokio::time::sleep(Duration::from_millis(params.ms.min(5_000))).await;
    Ok("done")
}

/// The health routes plus `GET /slow?ms=300`, a request that takes a while.
#[cfg(feature = "demo")]
pub fn demo_router(health: Health) -> Router {
    Router::new()
        .route("/slow", get(slow))
        .merge(routes(health))
}
