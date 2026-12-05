#![allow(dead_code, unused)]
use std::{sync::Arc, time::Duration};

use axum::{
    Json, Router,
    body::Body,
    extract::{FromRef, MatchedPath, Path, Query, Request, State, DefaultBodyLimit},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response, Html, Redirect},
    routing::{get, post, delete},
    debug_handler,
};
use serde::{Deserialize, Serialize};
use tower::ServiceBuilder;
use tower_http::{
    catch_panic::CatchPanicLayer,
    compression::CompressionLayer,
    cors::CorsLayer,
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    services::ServeDir,
    timeout::TimeoutLayer,
    trace::TraceLayer,
};

// ---------- routing ----------
async fn list_users() -> &'static str { "users" }
async fn create_user() -> StatusCode { StatusCode::CREATED }
async fn get_user(Path(id): Path<u64>) -> String { format!("user {id}") }
async fn delete_user(Path(id): Path<u64>) -> StatusCode { StatusCode::NO_CONTENT }
async fn get_comment(Path((post_id, comment_id)): Path<(u64, u64)>) -> String { format!("{post_id}/{comment_id}") }
async fn serve_file(Path(path): Path<String>) -> String { path }
async fn not_found() -> (StatusCode, &'static str) { (StatusCode::NOT_FOUND, "nothing here") }

fn routing() -> Router {
    let users = Router::new()
        .route("/", get(list_users).post(create_user))
        .route("/{id}", get(get_user).delete(delete_user));

    let api_v1 = Router::new()
        .nest("/users", users)
        .route("/posts/{post_id}/comments/{comment_id}", get(get_comment));

    Router::new()
        .nest("/api/v1", api_v1)
        .route("/files/{*path}", get(serve_file))
        .nest_service("/static", ServeDir::new("public"))
        .route("/old", get(|| async { Redirect::permanent("/new") }))
        .fallback(not_found)
}

// ---------- extractors ----------
#[derive(Deserialize)]
struct Pagination { page: Option<u64>, per_page: Option<u64> }

#[derive(Deserialize, Serialize)]
struct CreateUser { email: String, name: String }

async fn search(Query(p): Query<Pagination>) -> String {
    format!("page {}", p.page.unwrap_or(1))
}

#[debug_handler]
async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org_id): Path<u64>,
    Json(input): Json<CreateUser>, // body extractor: must be last
) -> (StatusCode, Json<CreateUser>) {
    let agent = headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("unknown");
    (StatusCode::CREATED, Json(input))
}

async fn maybe(id: Option<Path<u64>>) -> String {
    match id { Some(Path(id)) => id.to_string(), None => "none".into() }
}

async fn raw_body(body: String) -> String { body }
async fn bytes_body(body: axum::body::Bytes) -> String { format!("{} bytes", body.len()) }

async fn json_or_error(payload: Result<Json<CreateUser>, axum::extract::rejection::JsonRejection>) -> Response {
    match payload {
        Ok(Json(u)) => Json(u).into_response(),
        Err(rej) => (StatusCode::BAD_REQUEST, Json(serde_json::json!({"error": rej.body_text()}))).into_response(),
    }
}

// responses
async fn html() -> Html<&'static str> { Html("<h1>Hi</h1>") }
async fn with_headers() -> impl IntoResponse {
    (StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(serde_json::json!({"ok": true})))
}

// ---------- state ----------
#[derive(Clone)]
struct AppState {
    db: sea_orm::DatabaseConnection,
    config: Arc<Config>,
    mailer: Mailer,
}
struct Config { jwt_secret: String }
#[derive(Clone)]
struct Mailer;

impl FromRef<AppState> for Mailer {
    fn from_ref(state: &AppState) -> Self { state.mailer.clone() }
}

async fn send_mail(State(mailer): State<Mailer>) -> &'static str { "sent" }

#[derive(Clone, Default)]
struct Counter { hits: Arc<std::sync::atomic::AtomicU64> }
async fn hit(State(c): State<Counter>) -> String {
    let n = c.hits.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
    n.to_string()
}

#[derive(Clone, Default)]
struct Cache { inner: Arc<tokio::sync::RwLock<std::collections::HashMap<String, String>>> }
async fn cache_get(State(cache): State<Cache>, Path(key): Path<String>) -> Result<String, StatusCode> {
    cache.inner.read().await.get(&key).cloned().ok_or(StatusCode::NOT_FOUND)
}
async fn cache_put(State(cache): State<Cache>, Path(key): Path<String>, body: String) -> StatusCode {
    cache.inner.write().await.insert(key, body);
    StatusCode::NO_CONTENT
}

// ---------- middleware ----------
async fn log_latency(req: Request, next: Next) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_owned();
    let start = std::time::Instant::now();
    let res = next.run(req).await;
    tracing::info!(%method, %path, status = res.status().as_u16(), ms = start.elapsed().as_millis() as u64, "request");
    res
}

async fn require_api_key(State(state): State<AppState>, req: Request, next: Next) -> Result<Response, StatusCode> {
    let ok = req.headers().get("x-api-key").and_then(|v| v.to_str().ok()) == Some(state.config.jwt_secret.as_str());
    if !ok { return Err(StatusCode::UNAUTHORIZED); }
    Ok(next.run(req).await)
}

fn middleware_app(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(["https://app.example.com".parse::<HeaderValue>().unwrap()])
        .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
        .max_age(Duration::from_secs(3600));

    let admin = Router::new()
        .route("/stats", get(|| async { "stats" }))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_api_key));

    Router::new()
        .route("/", get(|| async { "hi" }))
        .nest("/admin", admin)
        .layer(
            ServiceBuilder::new()
                .layer(SetRequestIdLayer::x_request_id(MakeRequestUuid))
                .layer(TraceLayer::new_for_http())
                .layer(PropagateRequestIdLayer::x_request_id())
                .layer(CatchPanicLayer::new())
                .layer(TimeoutLayer::with_status_code(StatusCode::REQUEST_TIMEOUT, Duration::from_secs(10)))
                .layer(CompressionLayer::new())
                .layer(DefaultBodyLimit::max(1024 * 1024))
                .layer(cors)
                .layer(middleware::from_fn(log_latency)),
        )
        .with_state(state)
}

fn main() {
    let _ = routing();
    let _ = Router::<AppState>::new().route("/orgs/{org_id}/users", post(create)).route("/mail", post(send_mail));
    let _: Router = Router::new().route("/hits", get(hit)).with_state(Counter::default());
    let _: Router = Router::new().route("/c/{key}", get(cache_get).put(cache_put)).with_state(Cache::default());
    let _: Router = Router::new().route("/m/{id}", get(maybe)).route("/raw", post(raw_body)).route("/b", post(bytes_body)).route("/j", post(json_or_error)).route("/h", get(html)).route("/hh", get(with_headers)).route("/s", get(search));
}
