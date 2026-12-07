use std::collections::HashSet;

use axum::Router;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, Duration, FixedOffset, TimeZone, Utc};
use recipe_pagination::{PaginationState, migration::Migrator, post, router};
use recipes_core::testing::{TestDb, json_request, send, test_state};
use sea_orm::{ActiveModelTrait, Set};
use sea_orm_migration::MigratorTrait;
use serde_json::{Value, json};

/// 25 posts. Posts 0-4 share one `created_at`, 5-9 the next, and so on, so every
/// sort and every cursor has to break ties. Authors cycle 1..=3 and every other
/// post is published. Two titles contain `%` and `_` as literal characters.
async fn app() -> (Router, TestDb) {
    let db = TestDb::new().await.unwrap();
    Migrator::up(&db.db, None).await.unwrap();
    let base: DateTime<FixedOffset> = Utc
        .with_ymd_and_hms(2026, 1, 1, 0, 0, 0)
        .unwrap()
        .fixed_offset();
    for i in 0..25_i32 {
        let title = match i {
            7 => "100% real".to_string(),
            12 => "snake_case title".to_string(),
            18 => r"Post 18 back\slash".to_string(),
            _ => format!("Post {i:02}"),
        };
        post::ActiveModel {
            title: Set(title),
            body: Set(format!("Body {i}")),
            published: Set(i % 2 == 0),
            author_id: Set(1 + i % 3),
            created_at: Set(base + Duration::minutes(i64::from(i / 5))),
            ..Default::default()
        }
        .insert(&db.db)
        .await
        .unwrap();
    }
    let state = PaginationState {
        app: test_state(&db),
    };
    (router(state), db)
}

async fn get(app: &Router, uri: &str) -> recipes_core::testing::TestResponse {
    send(app, json_request("GET", uri, None, None)).await
}

fn titles(res: &Value) -> Vec<String> {
    res["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["title"].as_str().unwrap().to_string())
        .collect()
}

fn ids(res: &Value) -> Vec<i64> {
    res["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].as_i64().unwrap())
        .collect()
}

#[tokio::test]
async fn default_page_has_meta() {
    let (app, db) = app().await;
    let res = get(&app, "/posts").await;
    assert_eq!(res.status, 200, "{}", res.json);
    assert_eq!(
        res.json["meta"],
        json!({ "page": 1, "per_page": 20, "total": 25, "total_pages": 2 })
    );
    assert_eq!(res.json["data"].as_array().unwrap().len(), 20);
    db.teardown().await;
}

#[tokio::test]
async fn per_page_over_max_is_422() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?per_page=101").await;
    assert_eq!(res.status, 422);
    assert!(res.json["fields"]["per_page"].is_array());
    db.teardown().await;
}

#[tokio::test]
async fn unknown_sort_is_422() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?sort=password_hash").await;
    assert_eq!(res.status, 422);
    assert!(res.json["fields"]["sort"].is_array());
    db.teardown().await;
}

#[tokio::test]
async fn sort_desc_title_orders() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?sort=-title&per_page=100").await;
    assert_eq!(res.status, 200);
    let desc = titles(&res.json);
    assert_eq!(desc.len(), 25);

    // Postgres orders text by the database collation, which differs from Rust's
    // byte order, so compare the two directions with each other instead.
    let res = get(&app, "/posts?sort=title&per_page=100").await;
    let mut asc = titles(&res.json);
    asc.reverse();
    assert_eq!(asc, desc);
    // Plain ASCII anchors at the ends, whatever the locale.
    assert_eq!(desc.last().unwrap(), "100% real");
    assert_eq!(desc.first().unwrap(), "snake_case title");
    db.teardown().await;
}

#[tokio::test]
async fn ties_are_broken_by_id() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?sort=created_at&per_page=100").await;
    assert_eq!(res.status, 200);
    let seen = ids(&res.json);
    // Equal `created_at` values keep a stable order: the id follows the direction.
    assert_eq!(&seen[..5], &[1, 2, 3, 4, 5]);

    let res = get(&app, "/posts?per_page=100").await;
    let seen = ids(&res.json);
    // The default `-created_at` is newest first, ties by descending id.
    assert_eq!(&seen[..5], &[25, 24, 23, 22, 21]);
    db.teardown().await;
}

#[tokio::test]
async fn filters_combine() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?published=true&author_id=2&per_page=100").await;
    assert_eq!(res.status, 200);
    let rows = res.json["data"].as_array().unwrap();
    assert!(!rows.is_empty());
    for p in rows {
        assert_eq!(p["published"], true);
        assert_eq!(p["author_id"], 2);
    }
    assert_eq!(res.json["meta"]["total"], rows.len());
    db.teardown().await;
}

#[tokio::test]
async fn like_wildcards_are_literal() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?q=%25").await;
    assert_eq!(res.status, 200);
    let rows = res.json["data"].as_array().unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0]["title"], "100% real");

    let res = get(&app, "/posts?q=_").await;
    let rows = res.json["data"].as_array().unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0]["title"], "snake_case title");

    // A literal backslash is escaped too.
    let res = get(&app, "/posts?q=%5C").await;
    let rows = res.json["data"].as_array().unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0]["title"], r"Post 18 back\slash");

    // Case-insensitive substring match.
    let res = get(&app, "/posts?q=SNAKE").await;
    assert_eq!(res.json["data"].as_array().unwrap().len(), 1);
    db.teardown().await;
}

#[tokio::test]
async fn cursor_walk_has_no_gaps_or_duplicates() {
    let (app, db) = app().await;
    let mut seen = Vec::new();
    let mut uri = "/posts/feed?limit=7".to_string();
    loop {
        let res = get(&app, &uri).await;
        assert_eq!(res.status, 200, "{}", res.json);
        seen.extend(ids(&res.json));
        match res.json["next_cursor"].as_str() {
            Some(cursor) => uri = format!("/posts/feed?limit=7&after={cursor}"),
            None => break,
        }
    }
    assert_eq!(seen.len(), 25);
    assert_eq!(seen.iter().collect::<HashSet<_>>().len(), 25);
    db.teardown().await;
}

#[tokio::test]
async fn bad_cursor_is_400() {
    let (app, db) = app().await;
    let res = get(&app, "/posts/feed?after=not-a-cursor").await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string());
    db.teardown().await;
}

#[tokio::test]
async fn malformed_query_is_400() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?page=abc").await;
    assert_eq!(res.status, 400);
    db.teardown().await;
}

#[tokio::test]
async fn huge_page_is_empty_not_an_error() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?page=18446744073709551615").await;
    assert_eq!(res.status, 200, "{}", res.json);
    assert_eq!(res.json["data"].as_array().unwrap().len(), 0);
    assert_eq!(res.json["meta"]["total"], 25);
    db.teardown().await;
}

#[tokio::test]
async fn empty_result_has_zero_pages() {
    let (app, db) = app().await;
    let res = get(&app, "/posts?q=nothing-matches-this").await;
    assert_eq!(res.status, 200);
    assert_eq!(res.json["meta"]["total"], 0);
    assert_eq!(res.json["meta"]["total_pages"], 0);
    db.teardown().await;
}

#[tokio::test]
async fn forged_out_of_range_cursor_is_400() {
    let (app, db) = app().await;
    let forged = URL_SAFE_NO_PAD.encode(r#"{"created_at":"+20000-01-01T00:00:00Z","id":1}"#);
    let res = get(&app, &format!("/posts/feed?after={forged}")).await;
    assert_eq!(res.status, 400, "{}", res.json);
    db.teardown().await;
}
