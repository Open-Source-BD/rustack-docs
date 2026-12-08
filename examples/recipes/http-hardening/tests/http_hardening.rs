use std::{io::Read, time::Duration};

use axum::{
    Router,
    body::Body,
    http::{Request, header},
};
use recipe_http_hardening::{HttpConfig, HttpState, router};
use recipes_core::testing::{TestDb, TestResponse, send, test_state};
use serde_json::json;

const ORIGIN: &str = "https://app.example.com";

/// 100 ms timeout and a 1 KiB body limit keep the tests fast and small.
async fn app() -> (Router, TestDb) {
    let db = TestDb::new().await.unwrap();
    let cfg = HttpConfig {
        timeout: Duration::from_millis(100),
        body_limit: 1024,
        cors_origins: vec![ORIGIN.parse().unwrap()],
    };
    let state = HttpState {
        app: test_state(&db),
    };
    (router(state, &cfg), db)
}

fn get(uri: &str) -> Request<Body> {
    Request::builder().uri(uri).body(Body::empty()).unwrap()
}

fn post_echo(body: String, extra: &[(&str, String)]) -> Request<Body> {
    let mut b = Request::builder()
        .method("POST")
        .uri("/echo")
        .header(header::CONTENT_TYPE, "application/json");
    for (k, v) in extra {
        b = b.header(*k, v);
    }
    b.body(Body::from(body)).unwrap()
}

fn preflight(origin: &str) -> Request<Body> {
    Request::builder()
        .method("OPTIONS")
        .uri("/hello")
        .header(header::ORIGIN, origin)
        .header(header::ACCESS_CONTROL_REQUEST_METHOD, "POST")
        .header(header::ACCESS_CONTROL_REQUEST_HEADERS, "content-type")
        .body(Body::empty())
        .unwrap()
}

fn header_str<'a>(res: &'a TestResponse, name: &str) -> Option<&'a str> {
    res.headers.get(name).and_then(|v| v.to_str().ok())
}

#[tokio::test]
async fn request_id_is_generated_and_echoed() {
    let (app, db) = app().await;

    let res = send(&app, get("/hello")).await;
    assert_eq!(res.status, 200);
    let generated = header_str(&res, "x-request-id").expect("generated id");
    assert_eq!(generated.len(), 36, "a UUID: {generated}");

    let req = Request::builder()
        .uri("/hello")
        .header("x-request-id", "abc")
        .body(Body::empty())
        .unwrap();
    let res = send(&app, req).await;
    assert_eq!(header_str(&res, "x-request-id"), Some("abc"));
    db.teardown().await;
}

#[tokio::test]
async fn cors_allows_listed_origin_only() {
    let (app, db) = app().await;

    let res = send(&app, preflight(ORIGIN)).await;
    assert_eq!(
        header_str(&res, "access-control-allow-origin"),
        Some(ORIGIN)
    );
    assert_eq!(header_str(&res, "access-control-max-age"), Some("3600"));
    let methods = header_str(&res, "access-control-allow-methods").unwrap();
    assert!(methods.contains("PATCH") && methods.contains("DELETE"));
    let headers = header_str(&res, "access-control-allow-headers").unwrap();
    assert!(headers.contains("authorization") && headers.contains("content-type"));

    let res = send(&app, preflight("https://evil.example")).await;
    assert!(res.headers.get("access-control-allow-origin").is_none());

    // A simple request from a listed origin gets the header; from another, none.
    let req = Request::builder()
        .uri("/hello")
        .header(header::ORIGIN, ORIGIN)
        .body(Body::empty())
        .unwrap();
    let res = send(&app, req).await;
    assert_eq!(
        header_str(&res, "access-control-allow-origin"),
        Some(ORIGIN)
    );
    let exposed = header_str(&res, "access-control-expose-headers").unwrap();
    assert!(exposed.contains("x-request-id") && exposed.contains("retry-after"));
    db.teardown().await;
}

#[tokio::test]
async fn oversized_body_is_413_json() {
    let (app, db) = app().await;
    let big = json!({ "text": "x".repeat(2048) }).to_string();

    // Chunked or streamed upload: no Content-Length, the limit trips while reading.
    let res = send(&app, post_echo(big.clone(), &[])).await;
    assert_eq!(res.status, 413);
    assert_eq!(res.json["error"], "payload too large");

    // Honest Content-Length: the limit layer rejects before reading any body.
    let res = send(
        &app,
        post_echo(big.clone(), &[("content-length", big.len().to_string())]),
    )
    .await;
    assert_eq!(res.status, 413);
    assert_eq!(res.json["error"], "payload too large");
    assert_eq!(
        header_str(&res, "content-type"),
        Some("application/json"),
        "not the limit layer's text/plain"
    );
    db.teardown().await;
}

#[tokio::test]
async fn body_under_the_limit_is_echoed() {
    let (app, db) = app().await;
    let req = post_echo(json!({ "ok": true }).to_string(), &[]);
    let res = send(&app, req).await;
    assert_eq!(res.status, 200);
    assert_eq!(res.json, json!({ "ok": true }));
    db.teardown().await;
}

#[tokio::test]
async fn slow_handler_times_out_408() {
    let (app, db) = app().await;
    let res = send(&app, get("/slow")).await;
    assert_eq!(res.status, 408);
    assert_eq!(res.json["error"], "request timed out");
    db.teardown().await;
}

#[tokio::test]
async fn unknown_path_is_404_json() {
    let (app, db) = app().await;
    let res = send(&app, get("/nope")).await;
    assert_eq!(res.status, 404);
    assert_eq!(header_str(&res, "content-type"), Some("application/json"));
    assert_eq!(res.json, json!({ "error": "resource not found" }));
    db.teardown().await;
}

#[tokio::test]
async fn wrong_method_is_405_json_with_allow() {
    let (app, db) = app().await;
    let req = Request::builder()
        .method("POST")
        .uri("/hello")
        .body(Body::empty())
        .unwrap();
    let res = send(&app, req).await;
    assert_eq!(res.status, 405);
    assert_eq!(header_str(&res, "content-type"), Some("application/json"));
    assert_eq!(res.json, json!({ "error": "method not allowed" }));
    let allow = header_str(&res, "allow").expect("allow header kept");
    assert!(allow.contains("GET"), "{allow}");
    db.teardown().await;
}

#[tokio::test]
async fn panic_becomes_json_500() {
    let (app, db) = app().await;
    let res = send(&app, get("/boom")).await;
    assert_eq!(res.status, 500);
    assert_eq!(res.json["error"], "internal server error");
    let text = String::from_utf8_lossy(&res.bytes);
    assert!(!text.contains("kaboom"), "panic message leaked: {text}");
    // The id is still attached, so the panic can be found in the logs.
    assert!(res.headers.get("x-request-id").is_some());
    db.teardown().await;
}

#[tokio::test]
async fn gzip_when_accepted() {
    let (app, db) = app().await;
    let body = json!({ "text": "a".repeat(900) }).to_string();

    let res = send(
        &app,
        post_echo(body.clone(), &[("accept-encoding", "gzip".into())]),
    )
    .await;
    assert_eq!(res.status, 200);
    assert_eq!(header_str(&res, "content-encoding"), Some("gzip"));
    let mut plain = String::new();
    flate2::read::GzDecoder::new(&res.bytes[..])
        .read_to_string(&mut plain)
        .unwrap();
    assert_eq!(plain, body);

    let res = send(&app, post_echo(body, &[])).await;
    assert!(res.headers.get("content-encoding").is_none());
    db.teardown().await;
}

#[tokio::test]
async fn security_headers_present() {
    let (app, db) = app().await;
    let res = send(&app, get("/hello")).await;
    assert_eq!(header_str(&res, "x-content-type-options"), Some("nosniff"));
    assert_eq!(header_str(&res, "x-frame-options"), Some("DENY"));
    assert_eq!(header_str(&res, "referrer-policy"), Some("no-referrer"));
    db.teardown().await;
}

#[tokio::test]
async fn error_responses_carry_cors_and_security_headers() {
    let (app, db) = app().await;
    let big = json!({ "text": "x".repeat(2048) }).to_string();
    let with_origin = |mut req: Request<Body>| {
        req.headers_mut()
            .insert(header::ORIGIN, ORIGIN.parse().unwrap());
        req
    };

    let cases = [
        (
            413,
            with_origin(post_echo(
                big.clone(),
                &[("content-length", big.len().to_string())],
            )),
        ),
        (408, with_origin(get("/slow"))),
        (500, with_origin(get("/boom"))),
    ];
    for (status, req) in cases {
        let res = send(&app, req).await;
        assert_eq!(res.status, status);
        assert_eq!(
            header_str(&res, "access-control-allow-origin"),
            Some(ORIGIN),
            "{status} lacks ACAO"
        );
        assert_eq!(
            header_str(&res, "x-content-type-options"),
            Some("nosniff"),
            "{status} lacks nosniff"
        );
        assert!(res.headers.get("x-request-id").is_some());
    }
    db.teardown().await;
}
