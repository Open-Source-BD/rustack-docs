//! HTTP hardening: request ids, tracing, panic and timeout handling, body limits, gzip/br,
//! a CORS allowlist and security headers, applied to any router with one call.

use std::time::Duration;

use anyhow::Context;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, FromRef},
    http::{HeaderName, HeaderValue, Method, Request, StatusCode, header},
    middleware,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use recipes_core::{AppError, AppJson, AppState};
use serde_json::{Value, json};
use tower_http::{
    catch_panic::CatchPanicLayer,
    compression::CompressionLayer,
    cors::{AllowOrigin, CorsLayer},
    limit::RequestBodyLimitLayer,
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    set_header::SetResponseHeaderLayer,
    timeout::TimeoutLayer,
    trace::TraceLayer,
};

const REQUEST_ID: HeaderName = HeaderName::from_static("x-request-id");

#[derive(Clone)]
pub struct HttpConfig {
    pub timeout: Duration,
    pub body_limit: usize,
    pub cors_origins: Vec<HeaderValue>,
}

impl Default for HttpConfig {
    fn default() -> Self {
        Self {
            timeout: Duration::from_secs(10),
            body_limit: 2 * 1024 * 1024,
            cors_origins: Vec::new(),
        }
    }
}

impl HttpConfig {
    /// `CORS_ORIGINS` is a comma-separated allowlist, `REQUEST_TIMEOUT_SECS` a whole number.
    /// Anything unset keeps its default (no origins are allowed by default).
    pub fn from_env() -> anyhow::Result<Self> {
        let mut cfg = Self::default();
        if let Ok(secs) = std::env::var("REQUEST_TIMEOUT_SECS") {
            let secs: u64 = secs
                .trim()
                .parse()
                .context("REQUEST_TIMEOUT_SECS must be a whole number of seconds")?;
            cfg.timeout = Duration::from_secs(secs);
        }
        if let Ok(list) = std::env::var("CORS_ORIGINS") {
            cfg.cors_origins = list
                .split(',')
                .map(str::trim)
                .filter(|origin| !origin.is_empty())
                .map(|origin| {
                    origin
                        .parse()
                        .with_context(|| format!("invalid CORS origin {origin:?}"))
                })
                .collect::<anyhow::Result<_>>()?;
        }
        Ok(cfg)
    }
}

#[derive(Clone)]
pub struct HttpState {
    pub app: AppState,
}

impl FromRef<HttpState> for AppState {
    fn from_ref(state: &HttpState) -> AppState {
        state.app.clone()
    }
}

/// Wrap a router in the hardening layers.
///
/// `Router::layer` makes the last layer added the outermost one, so the chain is
/// built from the inside out: a request meets the layers in the reverse order of the
/// calls below, and a response travels back through them in the order written.
pub fn harden(router: Router, cfg: &HttpConfig) -> Router {
    router
        // Innermost: closest to the handler.
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        ))
        .layer(cors(cfg))
        .layer(RequestBodyLimitLayer::new(cfg.body_limit))
        .layer(DefaultBodyLimit::max(cfg.body_limit))
        .layer(CompressionLayer::new().gzip(true).br(true))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            cfg.timeout,
        ))
        // The timeout and body-limit layers answer with an empty or plain-text body;
        // this gives their 408 and 413 the same JSON envelope as every other error.
        .layer(middleware::map_response(json_for_bare_errors))
        .layer(CatchPanicLayer::custom(panic_response))
        .layer(
            TraceLayer::new_for_http().make_span_with(|req: &Request<_>| {
                let request_id = req
                    .headers()
                    .get(&REQUEST_ID)
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("-");
                tracing::info_span!(
                    "request",
                    %request_id,
                    method = %req.method(),
                    uri = %req.uri(),
                )
            }),
        )
        .layer(PropagateRequestIdLayer::new(REQUEST_ID))
        // Outermost: runs first, so every other layer can read the id.
        .layer(SetRequestIdLayer::new(REQUEST_ID, MakeRequestUuid))
}

fn cors(cfg: &HttpConfig) -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::list(cfg.cors_origins.clone()))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
        ])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
        .max_age(Duration::from_secs(3600))
}

/// A panic message can name a file, a value or a query. Log it, send none of it.
fn panic_response(err: Box<dyn std::any::Any + Send + 'static>) -> Response {
    let detail = err
        .downcast_ref::<&str>()
        .map(|s| s.to_string())
        .or_else(|| err.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "non-string panic payload".into());
    tracing::error!(panic = %detail, "handler panicked");
    AppError::Internal(anyhow::anyhow!("handler panicked")).into_response()
}

async fn json_for_bare_errors(res: Response) -> Response {
    let is_json = res
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|v| v.as_bytes().starts_with(b"application/json"));
    match res.status() {
        StatusCode::PAYLOAD_TOO_LARGE if !is_json => AppError::PayloadTooLarge.into_response(),
        StatusCode::REQUEST_TIMEOUT if !is_json => (
            StatusCode::REQUEST_TIMEOUT,
            Json(json!({ "error": "request timed out" })),
        )
            .into_response(),
        _ => res,
    }
}

async fn hello() -> Json<Value> {
    Json(json!({ "message": "hello" }))
}

async fn echo(AppJson(body): AppJson<Value>) -> Result<AppJson<Value>, AppError> {
    Ok(AppJson(body))
}

#[cfg(feature = "demo")]
async fn boom() -> &'static str {
    panic!("kaboom: secret detail")
}

/// The demo app: `GET /hello` and `POST /echo`, hardened. The `demo` feature adds
/// `GET /slow` (sleeps twice the timeout) and `GET /boom` (panics).
pub fn router(state: HttpState, cfg: &HttpConfig) -> Router {
    let routes = Router::new()
        .route("/hello", get(hello))
        .route("/echo", post(echo));

    #[cfg(feature = "demo")]
    let routes = {
        let nap = cfg.timeout * 2;
        routes
            .route(
                "/slow",
                get(move || async move {
                    tokio::time::sleep(nap).await;
                    "too late"
                }),
            )
            .route("/boom", get(boom))
    };

    harden(routes.with_state(state), cfg)
}
