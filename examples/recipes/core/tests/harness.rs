use axum::{
    Json, Router,
    extract::DefaultBodyLimit,
    routing::{get, post},
};
use chrono::Duration;
use recipes_core::{
    AppError, AppJson, AppPath, AppQuery, AppState, AuthUser, auth,
    testing::{TestDb, json_request, send, test_state, token_for},
};
use sea_orm::{ConnectionTrait, DbErr, Statement};
use serde::Deserialize;
use serde_json::{Value, json};
use validator::Validate;

async fn table_exists(db: &TestDb, table: &str) -> bool {
    let row = db
        .db
        .query_one_raw(Statement::from_string(
            db.db.get_database_backend(),
            format!("SELECT 1 FROM information_schema.tables WHERE table_name = '{table}'"),
        ))
        .await
        .unwrap();
    row.is_some()
}

#[tokio::test]
async fn test_dbs_are_isolated() {
    let a = TestDb::new().await.unwrap();
    let b = TestDb::new().await.unwrap();
    a.db.execute_unprepared("CREATE TABLE only_in_a (id int)")
        .await
        .unwrap();
    assert!(table_exists(&a, "only_in_a").await);
    assert!(!table_exists(&b, "only_in_a").await);
    a.teardown().await;
    b.teardown().await;
}

#[tokio::test]
async fn teardown_drops_database() {
    let t = TestDb::new().await.unwrap();
    let name = t.url.rsplit('/').next().unwrap().to_string();
    let admin = TestDb::new().await.unwrap();
    let count = |admin: &TestDb, name: &str| {
        let stmt = Statement::from_string(
            admin.db.get_database_backend(),
            format!("SELECT 1 FROM pg_database WHERE datname = '{name}'"),
        );
        let db = admin.db.clone();
        async move { db.query_one_raw(stmt).await.unwrap().is_some() }
    };
    assert!(count(&admin, &name).await);
    t.teardown().await;
    assert!(!count(&admin, &name).await);
    admin.teardown().await;
}

#[derive(Validate)]
struct Address {
    #[validate(length(min = 1))]
    city: String,
}

#[derive(Validate)]
struct Tagged {
    #[validate(nested)]
    address: Address,
    #[validate(nested)]
    items: Vec<Item>,
}

#[derive(Validate)]
struct Item {
    #[validate(length(min = 2))]
    name: String,
}

async fn validate_handler() -> Result<(), AppError> {
    let v = Tagged {
        address: Address {
            city: String::new(),
        },
        items: vec![Item { name: "a".into() }],
    };
    v.validate()?;
    Ok(())
}

async fn json_handler(AppJson(_): AppJson<Value>) -> AppJson<Value> {
    AppJson(json!({ "ok": true }))
}

#[derive(Deserialize)]
struct Page {
    #[allow(dead_code)]
    page: u32,
}

async fn query_handler(AppQuery(_): AppQuery<Page>) {}

async fn path_handler(AppPath(_): AppPath<i32>) {}

async fn db_handler() -> Result<(), AppError> {
    Err(DbErr::Custom("secret sql".into()).into())
}

async fn me(user: AuthUser) -> Json<Value> {
    Json(json!({ "id": user.id }))
}

async fn app() -> (Router, TestDb, AppState) {
    let db = TestDb::new().await.unwrap();
    let state = test_state(&db);
    let router = Router::new()
        .route("/validate", get(validate_handler))
        .route("/json", post(json_handler))
        .route("/db", get(db_handler))
        .route("/query", get(query_handler))
        .route("/x/{id}", get(path_handler))
        .route("/no-params", get(path_handler))
        .layer(DefaultBodyLimit::max(64))
        .route("/me", get(me))
        .with_state(state.clone());
    (router, db, state)
}

#[tokio::test]
async fn validation_error_body_has_field_paths() {
    let (app, db, _) = app().await;
    let res = send(&app, json_request("GET", "/validate", None, None)).await;
    assert_eq!(res.status, 422);
    assert_eq!(res.json["error"], "validation failed");
    let fields = res.json["fields"].as_object().unwrap();
    assert!(fields.contains_key("address.city"), "{fields:?}");
    assert!(fields.contains_key("items[0].name"), "{fields:?}");
    assert_eq!(fields["address.city"][0]["code"], "length");
    assert_eq!(fields["address.city"][0]["message"], "length");
    db.teardown().await;
}

#[tokio::test]
async fn list_of_plain_fields_uses_index_paths() {
    // `tags[0]` style: each element validated with `each`-like nested struct.
    #[derive(Validate)]
    struct W {
        #[validate(nested)]
        tags: Vec<Item>,
    }
    let w = W {
        tags: vec![Item { name: "a".into() }],
    };
    let res =
        axum::response::IntoResponse::into_response(AppError::from(w.validate().unwrap_err()));
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX)
        .await
        .unwrap();
    let v: Value = serde_json::from_slice(&bytes).unwrap();
    assert!(
        v["fields"]
            .as_object()
            .unwrap()
            .contains_key("tags[0].name")
    );
}

#[tokio::test]
async fn malformed_json_is_400_envelope() {
    let (app, db, _) = app().await;
    let mut req = json_request("POST", "/json", None, None);
    *req.body_mut() = axum::body::Body::from("{");
    req.headers_mut()
        .insert("content-type", "application/json".parse().unwrap());
    let res = send(&app, req).await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[tokio::test]
async fn missing_content_type_is_415_envelope() {
    let (app, db, _) = app().await;
    let mut req = json_request("POST", "/json", None, None);
    *req.body_mut() = axum::body::Body::from("{}");
    let res = send(&app, req).await;
    assert_eq!(res.status, 415);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[tokio::test]
async fn db_error_hides_details() {
    let (app, db, _) = app().await;
    let res = send(&app, json_request("GET", "/db", None, None)).await;
    assert_eq!(res.status, 500);
    assert!(!String::from_utf8_lossy(&res.bytes).contains("secret sql"));
    db.teardown().await;
}

#[tokio::test]
async fn auth_user_rejects_missing_expired_and_tampered_tokens() {
    let (app, db, state) = app().await;
    let secret = &state.config.jwt_secret;

    let missing = send(&app, json_request("GET", "/me", None, None)).await;
    assert_eq!(missing.status, 401);

    let expired = auth::issue(7, secret, Duration::seconds(-10)).unwrap();
    let res = send(&app, json_request("GET", "/me", None, Some(&expired))).await;
    assert_eq!(res.status, 401);

    let mut tampered = token_for(7, &state.config);
    tampered.push('x');
    let res = send(&app, json_request("GET", "/me", None, Some(&tampered))).await;
    assert_eq!(res.status, 401);

    let ok = token_for(7, &state.config);
    let res = send(&app, json_request("GET", "/me", None, Some(&ok))).await;
    assert_eq!(res.status, 200);
    assert_eq!(res.json["id"], 7);
    db.teardown().await;
}

#[tokio::test]
async fn bad_query_type_is_400_envelope() {
    let (app, db, _) = app().await;
    let res = send(&app, json_request("GET", "/query?page=abc", None, None)).await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[tokio::test]
async fn oversized_body_is_413_envelope() {
    let (app, db, _) = app().await;
    let big = json!({ "pad": "x".repeat(200) });
    let res = send(&app, json_request("POST", "/json", Some(big), None)).await;
    assert_eq!(res.status, 413);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[tokio::test]
async fn app_json_success_passes_through() {
    let (app, db, _) = app().await;
    let res = send(
        &app,
        json_request("POST", "/json", Some(json!({"a": 1})), None),
    )
    .await;
    assert_eq!(res.status, 200);
    assert_eq!(res.json["ok"], true);
    db.teardown().await;
}

#[tokio::test]
async fn bad_path_param_is_a_json_400() {
    let (app, db, _) = app().await;
    let res = send(&app, json_request("GET", "/x/abc", None, None)).await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string(), "{:?}", res.json);
    let ok = send(&app, json_request("GET", "/x/7", None, None)).await;
    assert_eq!(ok.status, 200);
    db.teardown().await;
}

#[tokio::test]
async fn path_extractor_on_a_route_without_params_is_a_generic_500() {
    let (app, db, _) = app().await;
    let res = send(&app, json_request("GET", "/no-params", None, None)).await;
    assert_eq!(res.status, 500);
    assert_eq!(res.json["error"], "internal server error");
    db.teardown().await;
}
