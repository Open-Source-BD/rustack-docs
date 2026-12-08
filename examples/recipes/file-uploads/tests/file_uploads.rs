use std::{convert::Infallible, sync::Arc};

use axum::{
    Router,
    body::{Body, Bytes},
    http::{Request, header},
};
use futures_util::{TryStreamExt, stream};
use object_store::{ObjectStore, prefix::PrefixStore};
use recipe_file_uploads::{
    S3Config, StorageConfig, UploadsState, build_store, migration::Migrator, router, s3_store,
    upload,
};
use recipes_core::testing::{TestDb, TestResponse, json_request, send, test_state, token_for};
use sea_orm::{ConnectionTrait, EntityTrait, PaginatorTrait};
use sea_orm_migration::MigratorTrait;
use tempfile::TempDir;

const MIB: usize = 1024 * 1024;
const BOUNDARY: &str = "recipes-test-boundary";

/// The SeaweedFS service from `docker-compose.yml`.
fn s3_config() -> S3Config {
    S3Config {
        bucket: "recipes-test".into(),
        endpoint: Some("http://localhost:8333".into()),
        region: "us-east-1".into(),
        access_key_id: Some("recipes".into()),
        secret_access_key: Some("recipes-secret".into()),
    }
}

struct Ctx {
    app: Router,
    db: TestDb,
    state: UploadsState,
    // Keeps the local storage directory alive for the test.
    _dir: Option<TempDir>,
}

/// S3 storage. Each test gets its own key prefix in the shared bucket, so the tests
/// run in parallel and `list` sees only this test's objects.
async fn setup_s3(max_bytes: u64) -> Ctx {
    let db = TestDb::new().await.unwrap();
    Migrator::up(&db.db, None).await.unwrap();
    let prefix = format!("test-{}", uuid::Uuid::new_v4());
    let store = Arc::new(PrefixStore::new(s3_store(&s3_config()).unwrap(), prefix));
    let state = UploadsState {
        app: test_state(&db),
        store: store.clone(),
        signer: Some(store),
        max_bytes,
    };
    Ctx {
        app: router(state.clone()),
        db,
        state,
        _dir: None,
    }
}

async fn setup_local(max_bytes: u64) -> Ctx {
    let db = TestDb::new().await.unwrap();
    Migrator::up(&db.db, None).await.unwrap();
    let dir = TempDir::new().unwrap();
    let storage = build_store(&StorageConfig::Local {
        dir: dir.path().to_path_buf(),
    })
    .unwrap();
    let state = UploadsState {
        app: test_state(&db),
        store: storage.store,
        signer: storage.signer,
        max_bytes,
    };
    Ctx {
        app: router(state.clone()),
        db,
        state,
        _dir: Some(dir),
    }
}

impl Ctx {
    fn token(&self, user_id: i32) -> String {
        token_for(user_id, &self.state.app.config)
    }

    /// Every key under this test's prefix.
    async fn stored_keys(&self) -> Vec<String> {
        self.state
            .store
            .list(None)
            .map_ok(|meta| meta.location.to_string())
            .try_collect()
            .await
            .unwrap()
    }

    async fn row_count(&self) -> u64 {
        upload::Entity::find().count(&self.db.db).await.unwrap()
    }

    async fn upload(&self, user_id: i32, name: &str, bytes: &[u8]) -> TestResponse {
        send(
            &self.app,
            multipart(name, bytes, Some(&self.token(user_id))),
        )
        .await
    }

    async fn get(&self, user_id: i32, uri: &str) -> TestResponse {
        send(
            &self.app,
            json_request("GET", uri, None, Some(&self.token(user_id))),
        )
        .await
    }
}

/// A multipart body with one `file` field. The part's `Content-Type` always claims
/// `image/png`: the server must ignore it, as a client can send anything there.
fn multipart_body(fields: &[(&str, &str, &[u8])]) -> Vec<u8> {
    let mut body = Vec::new();
    for (field, name, bytes) in fields {
        body.extend_from_slice(
            format!(
                "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{field}\"; filename=\"{name}\"\r\nContent-Type: image/png\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(bytes);
        body.extend_from_slice(b"\r\n");
    }
    body.extend_from_slice(format!("--{BOUNDARY}--\r\n").as_bytes());
    body
}

/// Send the body in 64 KiB chunks, as it would arrive over a connection, and without
/// a `Content-Length` header, so only the server's own byte count can stop it.
fn request(body: Vec<u8>, token: Option<&str>) -> Request<Body> {
    let chunks: Vec<Result<Bytes, Infallible>> = body
        .chunks(64 * 1024)
        .map(|c| Ok(Bytes::copy_from_slice(c)))
        .collect();
    let mut builder = Request::builder().method("POST").uri("/uploads").header(
        header::CONTENT_TYPE,
        format!("multipart/form-data; boundary={BOUNDARY}"),
    );
    if let Some(t) = token {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {t}"));
    }
    builder
        .body(Body::from_stream(stream::iter(chunks)))
        .unwrap()
}

fn multipart(name: &str, bytes: &[u8], token: Option<&str>) -> Request<Body> {
    request(multipart_body(&[("file", name, bytes)]), token)
}

/// The PNG signature followed by filler bytes. The type check reads only the signature.
fn png(len: usize) -> Vec<u8> {
    let mut bytes = b"\x89PNG\r\n\x1a\n".to_vec();
    bytes.extend((0..len.saturating_sub(8)).map(|i| (i % 251) as u8));
    bytes
}

#[tokio::test]
async fn png_upload_roundtrip_s3() {
    let ctx = setup_s3(MIB as u64).await;
    let bytes = png(300 * 1024);

    let res = ctx.upload(1, "cat.png", &bytes).await;
    assert_eq!(res.status, 201, "{:?}", res.json);
    assert_eq!(res.json["original_name"], "cat.png");
    assert_eq!(res.json["content_type"], "image/png");
    assert_eq!(res.json["size"], bytes.len());
    let id = res.json["id"].as_str().unwrap();

    let res = ctx.get(1, &format!("/uploads/{id}")).await;
    assert_eq!(res.status, 200);
    assert_eq!(res.headers[header::CONTENT_TYPE], "image/png");
    assert_eq!(
        res.headers[header::CONTENT_DISPOSITION],
        "attachment; filename=\"cat.png\"; filename*=UTF-8''cat.png"
    );
    assert_eq!(res.headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    assert_eq!(res.bytes.as_ref(), bytes.as_slice());
    ctx.db.teardown().await;
}

#[tokio::test]
async fn png_upload_roundtrip_local() {
    let ctx = setup_local(MIB as u64).await;
    let bytes = png(300 * 1024);

    let res = ctx.upload(1, "cat.png", &bytes).await;
    assert_eq!(res.status, 201, "{:?}", res.json);
    let id = res.json["id"].as_str().unwrap();

    let res = ctx.get(1, &format!("/uploads/{id}")).await;
    assert_eq!(res.status, 200);
    assert_eq!(res.headers[header::CONTENT_TYPE], "image/png");
    assert_eq!(res.bytes.as_ref(), bytes.as_slice());
    assert_eq!(ctx.stored_keys().await.len(), 1);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn pdf_is_accepted_and_typed_from_its_bytes() {
    let ctx = setup_s3(MIB as u64).await;
    let res = ctx
        .upload(1, "notes.txt", b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")
        .await;
    assert_eq!(res.status, 201, "{:?}", res.json);
    // The name says text, the client said image/png; the bytes say PDF.
    assert_eq!(res.json["content_type"], "application/pdf");
    // The stored name gets the detected type's extension too.
    assert_eq!(res.json["original_name"], "notes.pdf");
    let row = upload::Entity::find()
        .one(&ctx.db.db)
        .await
        .unwrap()
        .unwrap();
    assert!(row.key.ends_with(".pdf"), "{}", row.key);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn oversized_upload_is_413_and_nothing_stored() {
    let ctx = setup_s3(MIB as u64).await;
    let res = ctx.upload(1, "big.png", &png(MIB + MIB / 2)).await;
    assert_eq!(res.status, 413);
    assert_eq!(res.json["error"], "payload too large");
    assert!(ctx.stored_keys().await.is_empty());

    // One byte over fits in the route's body limit, so only the byte count stops it.
    let res = ctx.upload(1, "big.png", &png(MIB + 1)).await;
    assert_eq!(res.status, 413);
    assert!(ctx.stored_keys().await.is_empty());
    assert_eq!(ctx.row_count().await, 0);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn upload_of_exactly_max_bytes_is_accepted() {
    let ctx = setup_s3(MIB as u64).await;
    let res = ctx.upload(1, "edge.png", &png(MIB)).await;
    assert_eq!(res.status, 201, "{:?}", res.json);
    assert_eq!(res.json["size"], MIB);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn body_over_the_route_limit_is_413_json() {
    let ctx = setup_s3(MIB as u64).await;
    // Another field before `file` that is bigger than the whole route limit: the
    // body limit stops it while it is skipped.
    let padding = vec![b'a'; 2 * MIB];
    let body = multipart_body(&[
        ("padding", "pad.bin", &padding),
        ("file", "a.png", &png(64)),
    ]);
    let res = send(&ctx.app, request(body, Some(&ctx.token(1)))).await;
    assert_eq!(res.status, 413);
    assert_eq!(res.json["error"], "payload too large");
    assert!(ctx.stored_keys().await.is_empty());
    ctx.db.teardown().await;
}

#[tokio::test]
async fn disguised_executable_is_rejected() {
    let ctx = setup_s3(MIB as u64).await;
    // A Windows executable starts with `MZ`; the name and the declared type say PNG.
    let mut exe = b"MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00".to_vec();
    exe.resize(4096, 0);

    let res = ctx.upload(1, "x.png", &exe).await;
    assert_eq!(res.status, 415);
    assert!(res.json["error"].is_string());
    assert!(ctx.stored_keys().await.is_empty());
    assert_eq!(ctx.row_count().await, 0);

    // Unknown bytes and an empty file are refused the same way.
    assert_eq!(ctx.upload(1, "y.png", b"just some text").await.status, 415);
    assert_eq!(ctx.upload(1, "z.png", b"").await.status, 415);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn path_traversal_name_is_not_used_as_key() {
    let ctx = setup_s3(MIB as u64).await;
    let res = ctx.upload(1, "../../etc/passwd.png", &png(1024)).await;
    assert_eq!(res.status, 201, "{:?}", res.json);
    assert_eq!(res.json["original_name"], "passwd.png");

    let row = upload::Entity::find()
        .one(&ctx.db.db)
        .await
        .unwrap()
        .unwrap();
    let key_pattern = regex::Regex::new(r"^uploads/[0-9a-f-]{36}\.png$").unwrap();
    assert!(key_pattern.is_match(&row.key), "{}", row.key);
    assert_eq!(row.key, format!("uploads/{}.png", row.id));
    assert_eq!(ctx.stored_keys().await, vec![row.key]);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn content_disposition_cannot_inject_header_syntax() {
    let ctx = setup_s3(MIB as u64).await;
    let res = ctx.upload(1, "résumé; x=1.pdf", b"%PDF-1.7\n").await;
    assert_eq!(res.status, 201, "{:?}", res.json);
    assert_eq!(res.json["original_name"], "résumé; x=1.pdf");
    let id = res.json["id"].as_str().unwrap();

    let res = ctx.get(1, &format!("/uploads/{id}")).await;
    assert_eq!(
        res.headers[header::CONTENT_DISPOSITION],
        "attachment; filename=\"r_sum_; x=1.pdf\"; filename*=UTF-8''r%C3%A9sum%C3%A9%3B%20x%3D1.pdf"
    );
    ctx.db.teardown().await;
}

#[tokio::test]
async fn other_user_gets_404() {
    let ctx = setup_s3(MIB as u64).await;
    let res = ctx.upload(1, "mine.png", &png(1024)).await;
    let id = res.json["id"].as_str().unwrap();

    let missing = ctx
        .get(2, &format!("/uploads/{}", uuid::Uuid::new_v4()))
        .await;
    assert_eq!(missing.status, 404);
    for uri in [format!("/uploads/{id}"), format!("/uploads/{id}/url")] {
        let res = ctx.get(2, &uri).await;
        assert_eq!(res.status, 404, "{uri}");
        // Identical to an id that does not exist, so ids cannot be probed.
        assert_eq!(res.json, missing.json, "{uri}");
    }
    ctx.db.teardown().await;
}

#[tokio::test]
async fn no_token_is_401_and_bad_id_is_400() {
    let ctx = setup_s3(MIB as u64).await;
    let res = send(&ctx.app, multipart("a.png", &png(64), None)).await;
    assert_eq!(res.status, 401);
    let res = send(&ctx.app, json_request("GET", "/uploads/abc", None, None)).await;
    assert_eq!(res.status, 401);
    let res = ctx.get(1, "/uploads/not-a-uuid").await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string());
    ctx.db.teardown().await;
}

#[tokio::test]
async fn missing_file_field_is_400() {
    let ctx = setup_s3(MIB as u64).await;
    let body = multipart_body(&[("avatar", "a.png", &png(64))]);
    let res = send(&ctx.app, request(body, Some(&ctx.token(1)))).await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string());

    // Not multipart at all.
    let res = send(
        &ctx.app,
        json_request(
            "POST",
            "/uploads",
            Some(serde_json::json!({})),
            Some(&ctx.token(1)),
        ),
    )
    .await;
    assert_eq!(res.status, 400);
    assert!(res.json["error"].is_string());
    ctx.db.teardown().await;
}

#[tokio::test]
async fn failed_insert_deletes_the_object() {
    let ctx = setup_s3(MIB as u64).await;
    // Make the insert fail after the object is stored.
    ctx.db
        .db
        .execute_unprepared("ALTER TABLE uploads RENAME TO uploads_gone")
        .await
        .unwrap();

    let res = ctx.upload(1, "a.png", &png(1024)).await;
    assert_eq!(res.status, 500);
    assert_eq!(res.json["error"], "internal server error");
    assert!(ctx.stored_keys().await.is_empty());
    ctx.db.teardown().await;
}

#[tokio::test]
async fn presigned_url_downloads() {
    let ctx = setup_s3(MIB as u64).await;
    let bytes = png(200 * 1024);
    let res = ctx.upload(1, "cat.png", &bytes).await;
    let id = res.json["id"].as_str().unwrap();

    let res = ctx.get(1, &format!("/uploads/{id}/url")).await;
    assert_eq!(res.status, 200, "{:?}", res.json);
    assert_eq!(res.json["expires_in"], 300);
    let url = res.json["url"].as_str().unwrap();
    assert!(url.contains("X-Amz-Signature="), "{url}");

    let download = reqwest::get(url).await.unwrap();
    assert_eq!(download.status(), 200);
    let headers = download.headers().clone();
    assert_eq!(download.bytes().await.unwrap().as_ref(), bytes.as_slice());
    // The signed URL asks the store to send these headers back.
    assert_eq!(headers[header::CONTENT_TYPE], "image/png");
    assert_eq!(
        headers[header::CONTENT_DISPOSITION],
        "attachment; filename=\"cat.png\"; filename*=UTF-8''cat.png"
    );

    // Without a valid signature the private bucket refuses the same object.
    let unsigned = url.split('?').next().unwrap();
    assert_eq!(reqwest::get(unsigned).await.unwrap().status(), 403);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn presigned_url_is_404_with_local_storage() {
    let ctx = setup_local(MIB as u64).await;
    let res = ctx.upload(1, "cat.png", &png(1024)).await;
    let id = res.json["id"].as_str().unwrap();
    let res = ctx.get(1, &format!("/uploads/{id}/url")).await;
    assert_eq!(res.status, 404);
    assert!(res.json["error"].is_string());
    ctx.db.teardown().await;
}
