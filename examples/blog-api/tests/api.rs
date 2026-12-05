//! Integration tests: build the real router and call it in-process (no TCP).
//! Requires TEST_DATABASE_URL pointing at a throwaway database.

use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
};
use blog_api::{app, config::Config, state::AppState};
use http_body_util::BodyExt;
use migration::{Migrator, MigratorTrait};
use sea_orm::Database;
use serde_json::{Value, json};
use tower::ServiceExt; // for `oneshot`

async fn test_app() -> Router {
    let url = std::env::var("TEST_DATABASE_URL")
        .unwrap_or_else(|_| "postgres://postgres:postgres@localhost:5432/blog_test".into());
    let db = Database::connect(&url).await.unwrap();
    // Start every test run from a clean schema.
    Migrator::fresh(&db).await.unwrap();

    let config = Config {
        database_url: url,
        jwt_secret: "test-secret".into(),
        app_addr: "127.0.0.1:0".into(),
    };
    app(AppState { db, config })
}

async fn send(app: &Router, req: Request<Body>) -> (StatusCode, Value) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, body)
}

fn json_req(method: &str, uri: &str, body: Value) -> Request<Body> {
    Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

#[tokio::test]
async fn register_login_and_create_post() {
    let app = test_app().await;

    // Register
    let (status, body) = send(
        &app,
        json_req(
            "POST",
            "/api/auth/register",
            json!({ "email": "a@test.dev", "name": "A", "password": "password123" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let token = body["token"].as_str().unwrap().to_string();

    // Duplicate email -> 409
    let (status, _) = send(
        &app,
        json_req(
            "POST",
            "/api/auth/register",
            json!({ "email": "a@test.dev", "name": "A", "password": "password123" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // Create a post without a token -> 401
    let (status, _) = send(
        &app,
        json_req("POST", "/api/posts", json!({ "title": "t", "body": "b" })),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Create with token -> 201
    let mut req = json_req(
        "POST",
        "/api/posts",
        json!({ "title": "Hello", "body": "World", "published": true }),
    );
    req.headers_mut()
        .insert("authorization", format!("Bearer {token}").parse().unwrap());
    let (status, post) = send(&app, req).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(post["title"], "Hello");

    // Public list shows it
    let (status, page) = send(
        &app,
        Request::get("/api/posts").body(Body::empty()).unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page["total"], 1);
}
