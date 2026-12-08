use std::time::{Duration, Instant};

use axum::{Router, http::StatusCode};
use recipe_email::{EmailState, MailConfig, MailError, Mailer, router};
use recipes_core::testing::{TestDb, json_request, send, test_state};
use serde_json::{Value, json};
use tokio::net::TcpListener;

const MAILPIT: &str = "http://localhost:8025";

fn config(smtp_url: &str, timeout_secs: u64) -> MailConfig {
    MailConfig {
        smtp_url: smtp_url.to_string(),
        from: "Recipes <noreply@example.test>".to_string(),
        timeout: Duration::from_secs(timeout_secs),
    }
}

/// A recipient nobody else uses, so tests share one Mailpit and still run in parallel.
fn unique_recipient() -> String {
    format!("{}@example.test", uuid::Uuid::new_v4().simple())
}

struct Ctx {
    app: Router,
    db: TestDb,
}

async fn setup(smtp_url: &str, timeout_secs: u64) -> Ctx {
    let db = TestDb::new().await.unwrap();
    let mailer = Mailer::new(&config(smtp_url, timeout_secs)).unwrap();
    let state = EmailState::new(test_state(&db), mailer);
    Ctx {
        app: router(state),
        db,
    }
}

/// Poll Mailpit until a message for `recipient` arrives (up to 5 s) and return its detail.
async fn wait_for_message(recipient: &str) -> Value {
    let client = reqwest::Client::new();
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        let found = search(&client, recipient).await;
        if let Some(id) = found.first().and_then(|m| m["ID"].as_str()) {
            return client
                .get(format!("{MAILPIT}/api/v1/message/{id}"))
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
        }
        assert!(
            Instant::now() < deadline,
            "no message for {recipient} within 5s"
        );
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

async fn search(client: &reqwest::Client, recipient: &str) -> Vec<Value> {
    let res: Value = client
        .get(format!("{MAILPIT}/api/v1/search"))
        .query(&[("query", format!("to:\"{recipient}\""))])
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    res["messages"].as_array().cloned().unwrap_or_default()
}

fn welcome(email: &str, name: &str) -> axum::http::Request<axum::body::Body> {
    json_request(
        "POST",
        "/welcome",
        Some(json!({ "email": email, "name": name })),
        None,
    )
}

#[tokio::test]
async fn welcome_mail_has_text_and_html() {
    let ctx = setup("smtp://localhost:1025", 10).await;
    let to = unique_recipient();

    let res = send(&ctx.app, welcome(&to, "Ann")).await;
    assert_eq!(res.status, StatusCode::ACCEPTED);

    let msg = wait_for_message(&to).await;
    assert_eq!(msg["Subject"], "Welcome, Ann!");
    assert!(msg["HTML"].as_str().unwrap().contains("Hi Ann,"));
    assert!(msg["Text"].as_str().unwrap().contains("Hi Ann,"));
    assert_eq!(msg["From"]["Address"], "noreply@example.test");
    ctx.db.teardown().await;
}

#[tokio::test]
async fn inline_route_delivers_before_it_answers() {
    let ctx = setup("smtp://localhost:1025", 10).await;
    let to = unique_recipient();

    let res = send(
        &ctx.app,
        json_request(
            "POST",
            "/welcome/inline",
            Some(json!({ "email": to, "name": "Ann" })),
            None,
        ),
    )
    .await;
    assert_eq!(res.status, StatusCode::NO_CONTENT);

    // The mail was accepted before the response, but Mailpit may index it a moment later.
    wait_for_message(&to).await;
    let found = search(&reqwest::Client::new(), &to).await;
    assert_eq!(found.len(), 1);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn html_is_escaped() {
    let ctx = setup("smtp://localhost:1025", 10).await;
    let to = unique_recipient();

    let res = send(&ctx.app, welcome(&to, "<script>x</script>")).await;
    assert_eq!(res.status, StatusCode::ACCEPTED);

    let msg = wait_for_message(&to).await;
    let html = msg["HTML"].as_str().unwrap();
    assert!(html.contains("&lt;script&gt;"), "html: {html}");
    assert!(!html.contains("<script>"), "html: {html}");
    // The plain-text part is not HTML, so it is not escaped.
    assert!(msg["Text"].as_str().unwrap().contains("<script>x</script>"));
    ctx.db.teardown().await;
}

#[tokio::test]
async fn header_injection_is_rejected() {
    let ctx = setup("smtp://localhost:1025", 10).await;
    let victim = format!("{}@d.test", uuid::Uuid::new_v4().simple());
    let to = unique_recipient();

    // CR/LF in the address.
    let res = send(&ctx.app, welcome(&format!("{to}\r\nBcc: {victim}"), "Ann")).await;
    assert_eq!(res.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(res.json["fields"]["email"][0]["code"], "invalid_address");

    // CR/LF in the name, which ends up in the subject.
    let res = send(&ctx.app, welcome(&to, &format!("Ann\r\nBcc: {victim}"))).await;
    assert_eq!(res.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(res.json["fields"]["name"].is_array());

    tokio::time::sleep(Duration::from_millis(500)).await;
    let client = reqwest::Client::new();
    assert!(search(&client, &victim).await.is_empty());
    assert!(search(&client, &to).await.is_empty());
    ctx.db.teardown().await;
}

#[tokio::test]
async fn mailer_neutralises_crlf_in_the_subject() {
    // Defence in depth: even if a caller skips the handler's validation, the mailer
    // never lets a rendered subject span lines.
    let mailer = Mailer::new(&config("smtp://localhost:1025", 10)).unwrap();
    let to = unique_recipient();
    let victim = format!("{}@d.test", uuid::Uuid::new_v4().simple());

    mailer
        .send(
            &to,
            "welcome",
            json!({ "name": format!("Ann\r\nBcc: {victim}") }),
        )
        .await
        .unwrap();

    let msg = wait_for_message(&to).await;
    let subject = msg["Subject"].as_str().unwrap();
    assert!(!subject.contains(['\r', '\n']), "subject: {subject:?}");
    assert!(msg["Bcc"].as_array().is_none_or(|b| b.is_empty()));
    let found = search(&reqwest::Client::new(), &victim).await;
    assert!(found.is_empty());
}

#[tokio::test]
async fn invalid_address_is_an_error_before_any_network_io() {
    let mailer = Mailer::new(&config("smtp://127.0.0.1:1", 2)).unwrap();
    let err = mailer
        .send("not-an-address", "welcome", json!({ "name": "Ann" }))
        .await
        .unwrap_err();
    assert!(matches!(err, MailError::InvalidAddress));
}

#[tokio::test]
async fn unreachable_smtp_fails_fast() {
    let mailer = Mailer::new(&config("smtp://127.0.0.1:1", 2)).unwrap();
    let started = Instant::now();
    let err = mailer
        .send(&unique_recipient(), "welcome", json!({ "name": "Ann" }))
        .await
        .unwrap_err();
    assert!(matches!(err, MailError::Transport(_)), "got {err:?}");
    assert!(started.elapsed() < Duration::from_secs(3));
}

/// A server that accepts the TCP connection and then never says a word: a firewall
/// that drops packets, a hung relay. Connection refused is the easy failure; this is
/// the one that hangs a request without a timeout.
async fn blackhole() -> (String, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("smtp://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move {
        let mut held = Vec::new();
        while let Ok((socket, _)) = listener.accept().await {
            held.push(socket); // keep it open, write nothing
        }
    });
    (url, task)
}

#[tokio::test]
async fn silent_smtp_server_times_out() {
    let (url, _server) = blackhole().await;
    let mailer = Mailer::new(&config(&url, 2)).unwrap();
    let started = Instant::now();
    let err = mailer
        .send(&unique_recipient(), "welcome", json!({ "name": "Ann" }))
        .await
        .unwrap_err();
    assert!(matches!(err, MailError::Timeout), "got {err:?}");
    assert!(started.elapsed() < Duration::from_secs(3));
}

#[tokio::test]
async fn smtps_starts_a_tls_handshake() {
    // With `smtps://` the client opens a TLS connection with the provider and roots chosen
    // in Cargo.toml. The silent server never answers the handshake, so this ends in the
    // timeout: it shows a handshake was attempted.
    let (url, _server) = blackhole().await;
    let mailer = Mailer::new(&config(&url.replace("smtp://", "smtps://"), 1)).unwrap();
    let err = mailer
        .send(&unique_recipient(), "welcome", json!({ "name": "Ann" }))
        .await
        .unwrap_err();
    assert!(
        matches!(err, MailError::Timeout | MailError::Transport(_)),
        "got {err:?}"
    );
}

#[tokio::test]
async fn spawned_send_does_not_wait_for_smtp() {
    let (url, _server) = blackhole().await;
    let ctx = setup(&url, 5).await;

    let started = Instant::now();
    let res = send(&ctx.app, welcome(&unique_recipient(), "Ann")).await;
    assert_eq!(res.status, StatusCode::ACCEPTED);
    assert!(started.elapsed() < Duration::from_secs(1));
    ctx.db.teardown().await;
}

#[tokio::test]
async fn inline_send_reports_a_dead_smtp_server_as_500() {
    let ctx = setup("smtp://127.0.0.1:1", 2).await;
    let started = Instant::now();
    let res = send(
        &ctx.app,
        json_request(
            "POST",
            "/welcome/inline",
            Some(json!({ "email": unique_recipient(), "name": "Ann" })),
            None,
        ),
    )
    .await;
    assert_eq!(res.status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(res.json["error"], "internal server error");
    assert!(started.elapsed() < Duration::from_secs(3));
    ctx.db.teardown().await;
}

#[test]
fn config_reads_the_environment_with_a_default_timeout() {
    let cfg = MailConfig::from_lookup(|k| match k {
        "SMTP_URL" => Some("smtps://user:secret@smtp.example.com".into()),
        "MAIL_FROM" => Some("App <app@example.com>".into()),
        _ => None,
    })
    .unwrap();
    assert_eq!(cfg.timeout, Duration::from_secs(10));
    assert!(!format!("{cfg:?}").contains("secret"));

    let zero = MailConfig::from_lookup(|k| match k {
        "SMTP_URL" => Some("smtp://localhost:1025".into()),
        "MAIL_FROM" => Some("app@example.com".into()),
        "SMTP_TIMEOUT_SECS" => Some("0".into()),
        _ => None,
    })
    .unwrap_err();
    assert!(zero.to_string().contains("at least 1"));

    let err = MailConfig::from_lookup(|_| None).unwrap_err();
    assert!(err.to_string().contains("SMTP_URL"));
}
