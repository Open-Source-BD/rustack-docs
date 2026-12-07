//! Test helpers (feature `testing`): a database per test plus request helpers.

use anyhow::Context;
use axum::{
    Router,
    body::{Body, Bytes},
    http::{HeaderMap, Request, StatusCode, header},
};
use chrono::Duration;
use http_body_util::BodyExt;
use sea_orm::{ConnectionTrait, Database, DatabaseConnection};
use serde_json::Value;
use tower::ServiceExt;

use crate::{auth, config::Config, state::AppState};

const DEFAULT_ADMIN_URL: &str = "postgres://postgres:postgres@localhost:55433/postgres";

fn admin_url() -> String {
    std::env::var("RECIPES_ADMIN_DATABASE_URL").unwrap_or_else(|_| DEFAULT_ADMIN_URL.to_string())
}

/// Replace the database name in a Postgres URL, keeping any query string.
fn with_database(url: &str, name: &str) -> String {
    let (base, query) = match url.split_once('?') {
        Some((b, q)) => (b, Some(q)),
        None => (url, None),
    };
    let root = base.rsplit_once('/').map_or(base, |(r, _)| r);
    match query {
        Some(q) => format!("{root}/{name}?{q}"),
        None => format!("{root}/{name}"),
    }
}

/// A throwaway database, unique to one test.
///
/// Call `teardown` at the end of the test. If the test panics first, the
/// `recipes_test_*` database is leaked (`new` never drops other tests' databases,
/// as they run in parallel); `docker compose down -v` wipes them.
pub struct TestDb {
    pub db: DatabaseConnection,
    pub url: String,
    name: String,
    admin_url: String,
}

impl TestDb {
    pub async fn new() -> anyhow::Result<Self> {
        let admin_url = admin_url();
        let name = format!("recipes_test_{}", uuid::Uuid::new_v4().simple());
        let admin = Database::connect(&admin_url)
            .await
            .context("connect to admin database")?;
        admin
            .execute_unprepared(&format!("CREATE DATABASE \"{name}\""))
            .await
            .context("create test database")?;
        admin.close().await.ok();

        let url = with_database(&admin_url, &name);
        let db = Database::connect(&url)
            .await
            .context("connect to test database")?;
        Ok(Self {
            db,
            url,
            name,
            admin_url,
        })
    }

    pub async fn teardown(self) {
        let Self {
            db,
            name,
            admin_url,
            ..
        } = self;
        db.close().await.ok();
        if let Ok(admin) = Database::connect(&admin_url).await {
            admin
                .execute_unprepared(&format!("DROP DATABASE IF EXISTS \"{name}\" WITH (FORCE)"))
                .await
                .ok();
            admin.close().await.ok();
        }
    }
}

pub fn test_config(url: &str) -> Config {
    Config {
        database_url: url.to_string(),
        jwt_secret: "test-secret".to_string(),
        app_addr: "127.0.0.1:0".to_string(),
    }
}

pub fn test_state(db: &TestDb) -> AppState {
    AppState {
        db: db.db.clone(),
        config: test_config(&db.url),
    }
}

pub fn json_request(
    method: &str,
    uri: &str,
    body: Option<Value>,
    token: Option<&str>,
) -> Request<Body> {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(t) = token {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {t}"));
    }
    let body = match body {
        Some(v) => {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
            Body::from(v.to_string())
        }
        None => Body::empty(),
    };
    builder.body(body).expect("valid test request")
}

pub struct TestResponse {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub json: Value,
    pub bytes: Bytes,
}

pub async fn send(app: &Router, req: Request<Body>) -> TestResponse {
    let res = app
        .clone()
        .oneshot(req)
        .await
        .expect("router is infallible");
    let status = res.status();
    let headers = res.headers().clone();
    let bytes = res
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes();
    let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    TestResponse {
        status,
        headers,
        json,
        bytes,
    }
}

pub fn token_for(user_id: i32, cfg: &Config) -> String {
    auth::issue(user_id, &cfg.jwt_secret, Duration::hours(1)).expect("issue test token")
}
