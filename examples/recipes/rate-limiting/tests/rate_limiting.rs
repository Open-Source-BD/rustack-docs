use std::{
    net::{IpAddr, SocketAddr},
    time::Duration,
};

use axum::{
    Router,
    body::Body,
    extract::ConnectInfo,
    http::{Request, StatusCode},
};
use recipe_rate_limiting::{
    Limiters, Rate, RateKey, RateLimitConfig, RateLimitState, TrustedProxyIpKey, UserOrIpKey,
    limiter, router,
};
use recipes_core::testing::{TestDb, TestResponse, json_request, send, test_state, token_for};
use serde_json::json;
use tower_governor::key_extractor::KeyExtractor;

struct Ctx {
    app: Router,
    db: TestDb,
    state: RateLimitState,
}

async fn setup(cfg: RateLimitConfig) -> Ctx {
    let db = TestDb::new().await.unwrap();
    let state = RateLimitState {
        app: test_state(&db),
    };
    let limiters = Limiters::new(&cfg, &state.app.config.jwt_secret).unwrap();
    Ctx {
        app: router(state.clone(), &limiters),
        db,
        state,
    }
}

/// What `into_make_service_with_connect_info` does for a real connection.
fn from(peer: &str, mut req: Request<Body>) -> Request<Body> {
    let addr = SocketAddr::new(peer.parse().unwrap(), 50_000);
    req.extensions_mut().insert(ConnectInfo(addr));
    req
}

fn login(peer: &str, forwarded_for: Option<&str>) -> Request<Body> {
    let mut req = json_request(
        "POST",
        "/login",
        Some(json!({ "email": "a@example.com", "password": "wrong" })),
        None,
    );
    if let Some(xff) = forwarded_for {
        req.headers_mut()
            .insert("x-forwarded-for", xff.parse().unwrap());
    }
    from(peer, req)
}

fn me(peer: &str, token: Option<&str>) -> Request<Body> {
    from(peer, json_request("GET", "/api/me", None, token))
}

fn retry_after(res: &TestResponse) -> u64 {
    res.headers["retry-after"]
        .to_str()
        .unwrap()
        .parse()
        .unwrap()
}

fn assert_429(res: &TestResponse) {
    assert_eq!(res.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(res.json, json!({ "error": "too many requests" }));
    assert_eq!(res.headers["content-type"], "application/json");
}

/// A long refill period, so nothing comes back while a test runs.
fn strict(burst: u32) -> Rate {
    Rate {
        every: Duration::from_secs(60),
        burst,
    }
}

#[tokio::test]
async fn sixth_login_is_429_with_retry_after() {
    let ctx = setup(RateLimitConfig::default()).await;
    for _ in 0..5 {
        let res = send(&ctx.app, login("203.0.113.7", None)).await;
        assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    }
    let res = send(&ctx.app, login("203.0.113.7", None)).await;
    assert_429(&res);
    // One request every 12 s: the next one is allowed in just under 12 s, rounded up.
    assert_eq!(retry_after(&res), 12);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn other_ip_unaffected() {
    let ctx = setup(RateLimitConfig::default()).await;
    for _ in 0..6 {
        send(&ctx.app, login("203.0.113.7", None)).await;
    }
    let res = send(&ctx.app, login("203.0.113.8", None)).await;
    assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn spoofed_forwarded_for_does_not_bypass() {
    // No trusted proxies: the header is the client's own claim.
    let ctx = setup(RateLimitConfig::default()).await;
    for i in 0..5 {
        let xff = format!("198.51.100.{i}");
        let res = send(&ctx.app, login("203.0.113.7", Some(&xff))).await;
        assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    }
    let res = send(&ctx.app, login("203.0.113.7", Some("198.51.100.99"))).await;
    assert_429(&res);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn trusted_proxy_uses_forwarded_ip() {
    let ctx = setup(RateLimitConfig {
        trusted_proxies: vec!["10.0.0.1/32".parse().unwrap()],
        ..RateLimitConfig::default()
    })
    .await;
    for _ in 0..5 {
        let res = send(&ctx.app, login("10.0.0.1", Some("198.51.100.1"))).await;
        assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    }
    assert_429(&send(&ctx.app, login("10.0.0.1", Some("198.51.100.1"))).await);
    // A second client behind the same proxy has its own bucket.
    let res = send(&ctx.app, login("10.0.0.1", Some("198.51.100.2"))).await;
    assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    // A client that connects directly and sends the header is keyed by its own address.
    for _ in 0..5 {
        send(&ctx.app, login("203.0.113.9", Some("198.51.100.3"))).await;
    }
    assert_429(&send(&ctx.app, login("203.0.113.9", Some("198.51.100.3"))).await);
    let res = send(&ctx.app, login("10.0.0.1", Some("198.51.100.3"))).await;
    assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    ctx.db.teardown().await;
}

fn request(peer: &str, forwarded_for: &[&str]) -> Request<()> {
    let mut builder = Request::builder();
    for value in forwarded_for {
        builder = builder.header("x-forwarded-for", *value);
    }
    let mut req = builder.body(()).unwrap();
    let addr = SocketAddr::new(peer.parse().unwrap(), 50_000);
    req.extensions_mut().insert(ConnectInfo(addr));
    req
}

fn ip(s: &str) -> IpAddr {
    s.parse().unwrap()
}

#[test]
fn client_ip_walks_forwarded_for_from_the_right() {
    let key = TrustedProxyIpKey {
        trusted: vec!["10.0.0.0/8".parse().unwrap()],
    };
    let cases: &[(&str, &[&str], &str)] = &[
        // Untrusted peer: the header is ignored, whatever it says.
        ("203.0.113.7", &["198.51.100.1"], "203.0.113.7"),
        // Trusted peer, no header (a health check from the proxy): the peer.
        ("10.0.0.1", &[], "10.0.0.1"),
        // One proxy.
        ("10.0.0.1", &["198.51.100.1"], "198.51.100.1"),
        // Two trusted hops; the left-most entry is whatever the client sent.
        (
            "10.0.0.1",
            &["6.6.6.6, 198.51.100.1, 10.0.0.5"],
            "198.51.100.1",
        ),
        // The same chain split over two header lines.
        (
            "10.0.0.1",
            &["6.6.6.6", "198.51.100.1, 10.0.0.5"],
            "198.51.100.1",
        ),
        // Garbage to the left of the first untrusted hop is never read.
        ("10.0.0.1", &["not-an-ip, 198.51.100.1"], "198.51.100.1"),
        // Garbage where a hop should be: fall back to the peer.
        ("10.0.0.1", &["198.51.100.1, not-an-ip"], "10.0.0.1"),
        ("10.0.0.1", &["198.51.100.1:4711"], "10.0.0.1"),
        ("10.0.0.1", &[""], "10.0.0.1"),
        // Every hop trusted: the left-most one.
        ("10.0.0.1", &["10.0.0.9, 10.0.0.5"], "10.0.0.9"),
        // IPv6 and IPv4-mapped IPv6 addresses.
        ("10.0.0.1", &["2001:db8::1"], "2001:db8::1"),
        ("::ffff:10.0.0.1", &["::ffff:198.51.100.1"], "198.51.100.1"),
    ];
    for (peer, xff, want) in cases {
        let got = key.client_ip(&request(peer, xff));
        assert_eq!(got, Some(ip(want)), "peer {peer}, x-forwarded-for {xff:?}");
    }
}

#[test]
fn non_utf8_bytes_left_of_the_client_are_never_read() {
    let key = TrustedProxyIpKey {
        trusted: vec!["10.0.0.0/8".parse().unwrap()],
    };
    let with_raw = |raw: &[u8]| {
        let mut req = request("10.0.0.1", &[]);
        req.headers_mut().insert(
            "x-forwarded-for",
            axum::http::HeaderValue::from_bytes(raw).unwrap(),
        );
        key.client_ip(&req)
    };
    // A client can send obs-text bytes (0x80-0xFF); left of the client they do not matter.
    assert_eq!(
        with_raw(b"\xff\xfe, 198.51.100.1"),
        Some(ip("198.51.100.1"))
    );
    // Where a hop should be, they make the key the proxy.
    assert_eq!(with_raw(b"198.51.100.1, \xff"), Some(ip("10.0.0.1")));
}

#[test]
fn no_trusted_proxies_means_peer_only() {
    let key = TrustedProxyIpKey::default();
    let req = request("10.0.0.1", &["198.51.100.1"]);
    assert_eq!(key.client_ip(&req), Some(ip("10.0.0.1")));
    assert_eq!(key.extract(&req).unwrap(), ip("10.0.0.1"));
}

#[test]
fn user_or_ip_key() {
    let ip_key = TrustedProxyIpKey::default();
    let key = UserOrIpKey::new("test-secret", ip_key);
    let token = recipes_core::auth::issue(7, "test-secret", chrono::Duration::hours(1)).unwrap();
    let forged = recipes_core::auth::issue(7, "other-secret", chrono::Duration::hours(1)).unwrap();

    let with = |auth: Option<String>| {
        let mut req = request("203.0.113.7", &[]);
        if let Some(a) = auth {
            req.headers_mut()
                .insert("authorization", a.parse().unwrap());
        }
        key.extract(&req).unwrap()
    };
    assert_eq!(with(Some(format!("Bearer {token}"))), RateKey::User(7));
    assert_eq!(with(None), RateKey::Ip(ip("203.0.113.7")));
    assert_eq!(
        with(Some(format!("Bearer {forged}"))),
        RateKey::Ip(ip("203.0.113.7"))
    );
    assert_eq!(
        with(Some("Bearer garbage".into())),
        RateKey::Ip(ip("203.0.113.7"))
    );
}

#[tokio::test]
async fn users_have_separate_buckets() {
    let ctx = setup(RateLimitConfig {
        api: strict(3),
        ..RateLimitConfig::default()
    })
    .await;
    let alice = token_for(1, &ctx.state.app.config);
    let bob = token_for(2, &ctx.state.app.config);
    for _ in 0..3 {
        let res = send(&ctx.app, me("203.0.113.7", Some(&alice))).await;
        assert_eq!(res.status, StatusCode::OK);
        assert_eq!(res.json, json!({ "id": 1 }));
    }
    assert_429(&send(&ctx.app, me("203.0.113.7", Some(&alice))).await);
    // Same IP, other user: a full bucket of its own.
    for _ in 0..3 {
        let res = send(&ctx.app, me("203.0.113.7", Some(&bob))).await;
        assert_eq!(res.status, StatusCode::OK);
    }
    // The user's bucket follows the token, not the address.
    assert_429(&send(&ctx.app, me("198.51.100.1", Some(&alice))).await);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn bad_tokens_count_against_the_ip() {
    let ctx = setup(RateLimitConfig {
        api: strict(3),
        ..RateLimitConfig::default()
    })
    .await;
    for _ in 0..3 {
        let res = send(&ctx.app, me("203.0.113.7", Some("garbage"))).await;
        assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    }
    assert_429(&send(&ctx.app, me("203.0.113.7", None)).await);
    // A valid token is not limited by the anonymous traffic from its address.
    let alice = token_for(1, &ctx.state.app.config);
    let res = send(&ctx.app, me("203.0.113.7", Some(&alice))).await;
    assert_eq!(res.status, StatusCode::OK);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn retry_after_is_rounded_up_never_zero() {
    let ctx = setup(RateLimitConfig {
        api: Rate {
            every: Duration::from_millis(1800),
            burst: 1,
        },
        login: Rate {
            every: Duration::from_millis(900),
            burst: 1,
        },
        ..RateLimitConfig::default()
    })
    .await;
    let alice = token_for(1, &ctx.state.app.config);
    send(&ctx.app, me("203.0.113.7", Some(&alice))).await;
    let res = send(&ctx.app, me("203.0.113.7", Some(&alice))).await;
    assert_429(&res);
    assert_eq!(retry_after(&res), 2, "just under 1.8 s rounds up to 2");

    send(&ctx.app, login("203.0.113.7", None)).await;
    let res = send(&ctx.app, login("203.0.113.7", None)).await;
    assert_429(&res);
    assert_eq!(retry_after(&res), 1, "just under 0.9 s rounds up to 1");
    ctx.db.teardown().await;
}

#[tokio::test]
async fn bucket_refills_after_the_period() {
    let ctx = setup(RateLimitConfig {
        login: Rate {
            every: Duration::from_millis(500),
            burst: 2,
        },
        ..RateLimitConfig::default()
    })
    .await;
    for _ in 0..2 {
        let res = send(&ctx.app, login("203.0.113.7", None)).await;
        assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    }
    assert_429(&send(&ctx.app, login("203.0.113.7", None)).await);
    tokio::time::sleep(Duration::from_millis(600)).await;
    // One request came back, not the whole burst.
    let res = send(&ctx.app, login("203.0.113.7", None)).await;
    assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    assert_429(&send(&ctx.app, login("203.0.113.7", None)).await);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn missing_connect_info_is_a_json_500() {
    let ctx = setup(RateLimitConfig::default()).await;
    let req = json_request(
        "POST",
        "/login",
        Some(json!({ "email": "a@example.com", "password": "x" })),
        None,
    );
    let res = send(&ctx.app, req).await;
    assert_eq!(res.status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(res.json, json!({ "error": "internal server error" }));
    ctx.db.teardown().await;
}

#[tokio::test]
async fn cleanup_drops_idle_keys_only() {
    let key = TrustedProxyIpKey::default();
    let idle = limiter::build(
        key.clone(),
        Rate {
            every: Duration::from_millis(50),
            burst: 2,
        },
    )
    .unwrap();
    let busy = limiter::build(key, strict(2)).unwrap();
    let a = ip("203.0.113.7");
    let b = ip("203.0.113.8");

    assert!(idle.limiter.check_key(&a).is_ok());
    assert!(idle.limiter.check_key(&b).is_ok());
    for _ in 0..2 {
        assert!(busy.limiter.check_key(&a).is_ok());
    }
    assert!(busy.limiter.check_key(&a).is_err());
    assert_eq!(idle.limiter.len(), 2);

    let task = limiter::spawn_cleanup(&idle.limiter, Duration::from_millis(20));
    let mut waited = Duration::ZERO;
    while !idle.limiter.is_empty() {
        assert!(
            waited < Duration::from_secs(1),
            "idle keys were not dropped"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
        waited += Duration::from_millis(20);
    }

    // A key that is still limited is kept: dropping it would hand out a new burst.
    busy.limiter.retain_recent();
    assert_eq!(busy.limiter.len(), 1);
    assert!(busy.limiter.check_key(&a).is_err());

    // The task ends once the limiter is gone.
    drop(idle);
    tokio::time::timeout(Duration::from_secs(1), task)
        .await
        .expect("cleanup task stops when the limiter is dropped")
        .unwrap();
}

#[tokio::test]
async fn limited_responses_keep_cors_and_preflights_are_not_counted() {
    use axum::http::{HeaderValue, Method, header};
    use tower_http::cors::{AllowOrigin, CorsLayer};

    // In a real app the limiter sits inside the hardening layers, CORS among them.
    let ctx = setup(RateLimitConfig::default()).await;
    let origin = HeaderValue::from_static("https://app.example.com");
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list([origin.clone()]))
        .allow_methods([Method::POST])
        .allow_headers([header::CONTENT_TYPE])
        .expose_headers([header::RETRY_AFTER]);
    let app = ctx.app.clone().layer(cors);
    let with_origin = |mut req: Request<Body>| {
        req.headers_mut().insert(header::ORIGIN, origin.clone());
        req
    };

    // CorsLayer answers OPTIONS itself, so preflights never reach the limiter.
    for _ in 0..10 {
        let mut req = from("203.0.113.7", Request::new(Body::empty()));
        *req.method_mut() = Method::OPTIONS;
        *req.uri_mut() = "/login".parse().unwrap();
        req.headers_mut().insert(
            header::ACCESS_CONTROL_REQUEST_METHOD,
            HeaderValue::from_static("POST"),
        );
        let res = send(&app, with_origin(req)).await;
        assert_eq!(res.status, StatusCode::OK);
    }
    for _ in 0..5 {
        let res = send(&app, with_origin(login("203.0.113.7", None))).await;
        assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    }
    // The 429 is made inside CORS, so a browser page can read it.
    let res = send(&app, with_origin(login("203.0.113.7", None))).await;
    assert_429(&res);
    assert_eq!(
        res.headers["access-control-allow-origin"],
        "https://app.example.com"
    );
    // Without `expose_headers`, a browser hides `retry-after` from JavaScript.
    assert_eq!(res.headers["access-control-expose-headers"], "retry-after");
    ctx.db.teardown().await;
}
