use axum::{Router, routing::get};
use recipe_validation::{ValidatedQuery, router};
use recipes_core::testing::{TestDb, json_request, send, test_state};
use serde::Deserialize;
use serde_json::{Value, json};
use validator::Validate;

async fn app() -> (Router, TestDb) {
    let db = TestDb::new().await.unwrap();
    (router(test_state(&db)), db)
}

fn valid_body() -> Value {
    json!({
        "email": " Ann@X.io ",
        "username": "  Ann_99 ",
        "password": "correct horse battery",
        "age": 30,
        "website": "https://example.com",
        "address": { "city": "Dhaka", "country": "BD" }
    })
}

#[tokio::test]
async fn valid_account_is_201_and_normalized() {
    let (app, db) = app().await;
    let res = send(
        &app,
        json_request("POST", "/accounts", Some(valid_body()), None),
    )
    .await;
    assert_eq!(res.status, 201, "{}", res.json);
    assert_eq!(res.json["email"], "ann@x.io");
    assert_eq!(res.json["username"], "ann_99");
    db.teardown().await;
}

#[tokio::test]
async fn invalid_fields_are_all_reported() {
    let (app, db) = app().await;
    let mut body = valid_body();
    body["email"] = json!("not-an-email");
    body["password"] = json!("short");
    body["address"]["city"] = json!("");
    let res = send(&app, json_request("POST", "/accounts", Some(body), None)).await;
    assert_eq!(res.status, 422);
    assert_eq!(res.json["error"], "validation failed");
    let fields = res.json["fields"].as_object().unwrap();
    for key in ["email", "password", "address.city"] {
        assert!(fields.contains_key(key), "missing {key}: {fields:?}");
    }
    assert_eq!(fields.len(), 3, "only the bad fields: {fields:?}");
    db.teardown().await;
}

#[tokio::test]
async fn reserved_username_has_code() {
    let (app, db) = app().await;
    let mut body = valid_body();
    body["username"] = json!(" Admin ");
    let res = send(&app, json_request("POST", "/accounts", Some(body), None)).await;
    assert_eq!(res.status, 422);
    assert_eq!(res.json["fields"]["username"][0]["code"], "reserved");
    db.teardown().await;
}

#[tokio::test]
async fn unknown_field_is_rejected() {
    let (app, db) = app().await;
    let mut body = valid_body();
    body["is_admin"] = json!(true);
    let res = send(&app, json_request("POST", "/accounts", Some(body), None)).await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[tokio::test]
async fn malformed_json_is_400() {
    let (app, db) = app().await;
    let req = axum::http::Request::builder()
        .method("POST")
        .uri("/accounts")
        .header("content-type", "application/json")
        .body(axum::body::Body::from("{ not json"))
        .unwrap();
    let res = send(&app, req).await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[tokio::test]
async fn missing_content_type_is_415() {
    let (app, db) = app().await;
    let req = axum::http::Request::builder()
        .method("POST")
        .uri("/accounts")
        .body(axum::body::Body::from(valid_body().to_string()))
        .unwrap();
    let res = send(&app, req).await;
    assert_eq!(res.status, 415);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[tokio::test]
async fn oversized_body_is_413() {
    let (app, db) = app().await;
    let mut body = valid_body();
    body["password"] = json!("x".repeat(70 * 1024));
    let res = send(&app, json_request("POST", "/accounts", Some(body), None)).await;
    assert_eq!(res.status, 413);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[derive(Deserialize, Validate)]
struct Search {
    #[validate(length(min = 2))]
    q: String,
}

async fn search(ValidatedQuery(s): ValidatedQuery<Search>) -> String {
    s.q
}

#[tokio::test]
async fn validated_query_uses_the_same_envelope() {
    let app = Router::new().route("/search", get(search));

    let ok = send(&app, json_request("GET", "/search?q=rust", None, None)).await;
    assert_eq!(ok.status, 200);

    let short = send(&app, json_request("GET", "/search?q=r", None, None)).await;
    assert_eq!(short.status, 422);
    assert_eq!(short.json["fields"]["q"][0]["code"], "length");

    let missing = send(&app, json_request("GET", "/search", None, None)).await;
    assert_eq!(missing.status, 400);
    assert!(missing.json["error"].is_string());
}
