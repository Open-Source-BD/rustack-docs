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
    /// `CORS_ORIGINS` is a comma-separated allowlist, `REQUEST_TIMEOUT_SECS` a whole number
    /// of seconds above zero. Anything unset keeps its default (no origins are allowed).
    pub fn from_env() -> anyhow::Result<Self> {
        let mut cfg = Self::default();
        if let Ok(secs) = std::env::var("REQUEST_TIMEOUT_SECS") {
            cfg.timeout = parse_timeout(&secs)?;
        }
        if let Ok(list) = std::env::var("CORS_ORIGINS") {
            cfg.cors_origins = parse_origins(&list)?;
        }
        Ok(cfg)
    }
}

fn parse_timeout(raw: &str) -> anyhow::Result<Duration> {
    let secs: u64 = raw
        .trim()
        .parse()
        .context("REQUEST_TIMEOUT_SECS must be a whole number of seconds")?;
    anyhow::ensure!(secs > 0, "REQUEST_TIMEOUT_SECS must be at least 1");
    Ok(Duration::from_secs(secs))
}

/// Exact origins only: `scheme://host[:port]`. `*` would make `AllowOrigin::list` panic,
/// and a path or trailing slash never matches the `Origin` header a browser sends.
fn parse_origins(raw: &str) -> anyhow::Result<Vec<HeaderValue>> {
    raw.split(',')
        .map(str::trim)
        .filter(|origin| !origin.is_empty())
        .map(|origin| {
            anyhow::ensure!(
                origin != "*",
                "CORS_ORIGINS: list exact origins; `*` is not allowed"
            );
            let host = origin.split_once("://").map(|(_, rest)| rest);
            anyhow::ensure!(
                host.is_some_and(|h| !h.is_empty() && !h.contains(['/', '?', '#', ' '])),
                "CORS_ORIGINS: {origin:?} must look like https://app.example.com (no path, no trailing slash)"
            );
            origin
                .parse()
                .with_context(|| format!("invalid CORS origin {origin:?}"))
        })
        .collect()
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
        .layer(RequestBodyLimitLayer::new(cfg.body_limit))
        .layer(DefaultBodyLimit::max(cfg.body_limit))
        .layer(CompressionLayer::new().gzip(true).br(true))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            cfg.timeout,
        ))
        // Axum's 404/405, the timeout's 408 and the body limit's 413 have an empty or
        // plain-text body; this gives them the same JSON envelope as every other error.
        .layer(middleware::map_response(json_for_bare_errors))
        .layer(CatchPanicLayer::custom(panic_response))
        // CORS and security headers sit outside the layers that make errors, so
        // 408, 413 and 500 carry them too and a browser can read the JSON.
        .layer(cors(cfg))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(
            TraceLayer::new_for_http().make_span_with(|req: &Request<_>| {
                let request_id = req
                    .headers()
                    .get(&REQUEST_ID)
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("-");
                // Path only: a query string can hold tokens or personal data.
                tracing::info_span!(
                    "request",
                    %request_id,
                    method = %req.method(),
                    path = %req.uri().path(),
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
        // Browser JS can read only a few response headers unless they are listed here:
        // the request id (for bug reports) and how long to wait after a 429.
        .expose_headers([REQUEST_ID, header::RETRY_AFTER])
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
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("application/json") || v.contains("+json"));
    let body = match res.status() {
        StatusCode::NOT_FOUND if !is_json => json!({ "error": "resource not found" }),
        StatusCode::METHOD_NOT_ALLOWED if !is_json => json!({ "error": "method not allowed" }),
        StatusCode::PAYLOAD_TOO_LARGE if !is_json => json!({ "error": "payload too large" }),
        StatusCode::REQUEST_TIMEOUT if !is_json => json!({ "error": "request timed out" }),
        _ => return res,
    };
    // Keep the status and every header (such as x-request-id and a 405's allow); replace
    // only the body.
    let (mut parts, _) = res.into_parts();
    parts.headers.remove(header::CONTENT_LENGTH);
    parts.headers.remove(header::CONTENT_ENCODING);
    let mut res = Response::from_parts(parts, Json(body).into_response().into_body());
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    res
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origins_must_be_exact() {
        let ok = parse_origins("https://a.example, http://localhost:5173").unwrap();
        assert_eq!(ok.len(), 2);
        for bad in [
            "*",
            "https://a.example,*",
            "https://a.example/",
            "a.example",
            "https://a.example/x",
        ] {
            assert!(parse_origins(bad).is_err(), "{bad} should be rejected");
        }
        let msg = parse_origins("*").unwrap_err().to_string();
        assert!(msg.contains("`*` is not allowed"), "{msg}");
    }

    #[test]
    fn timeout_must_be_a_positive_number() {
        assert_eq!(parse_timeout("5").unwrap(), Duration::from_secs(5));
        assert!(parse_timeout("0").is_err());
        assert!(parse_timeout("abc").is_err());
    }
}
