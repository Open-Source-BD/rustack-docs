use axum::Router;
use recipe_authorization::{AuthorizationState, Role, migration::Migrator, post, router, user};
use recipes_core::testing::{TestDb, json_request, send, test_state, token_for};
use sea_orm::{ActiveModelTrait, EntityTrait, Set};
use sea_orm_migration::MigratorTrait;
use serde_json::json;

struct Ctx {
    app: Router,
    db: TestDb,
    state: AuthorizationState,
}

async fn setup() -> Ctx {
    let db = TestDb::new().await.unwrap();
    Migrator::up(&db.db, None).await.unwrap();
    let state = AuthorizationState {
        app: test_state(&db),
    };
    Ctx {
        app: router(state.clone()),
        db,
        state,
    }
}

impl Ctx {
    async fn user(&self, email: &str, role: Role) -> i32 {
        user::ActiveModel {
            email: Set(email.into()),
            role: Set(role),
            ..Default::default()
        }
        .insert(&self.db.db)
        .await
        .unwrap()
        .id
    }

    async fn post(&self, author_id: i32, title: &str, published: bool) -> i32 {
        post::ActiveModel {
            author_id: Set(author_id),
            title: Set(title.into()),
            published: Set(published),
            ..Default::default()
        }
        .insert(&self.db.db)
        .await
        .unwrap()
        .id
    }

    fn token(&self, user_id: i32) -> String {
        token_for(user_id, &self.state.app.config)
    }
}

fn rename(id: i32, token: Option<&str>) -> axum::http::Request<axum::body::Body> {
    json_request(
        "PATCH",
        &format!("/posts/{id}"),
        Some(json!({ "title": "new title" })),
        token,
    )
}

#[tokio::test]
async fn no_token_is_401() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let id = ctx.post(author, "p", true).await;

    let res = send(
        &ctx.app,
        json_request("GET", &format!("/posts/{id}"), None, None),
    )
    .await;
    assert_eq!(res.status, 401);
    assert!(res.json["error"].is_string());
    let res = send(&ctx.app, json_request("GET", "/admin/users", None, None)).await;
    assert_eq!(res.status, 401);
    assert!(res.json["error"].is_string());
    ctx.db.teardown().await;
}

#[tokio::test]
async fn token_of_a_deleted_user_is_401() {
    let ctx = setup().await;
    let gone = ctx.user("gone@example.com", Role::Member).await;
    let token = ctx.token(gone);
    user::Entity::delete_by_id(gone)
        .exec(&ctx.db.db)
        .await
        .unwrap();

    let res = send(
        &ctx.app,
        json_request("GET", "/posts/1", None, Some(&token)),
    )
    .await;
    assert_eq!(res.status, 401);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn member_edits_own_post() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let id = ctx.post(author, "old", false).await;

    let res = send(&ctx.app, rename(id, Some(&ctx.token(author)))).await;
    assert_eq!(res.status, 200);
    assert_eq!(res.json["title"], "new title");
    ctx.db.teardown().await;
}

#[tokio::test]
async fn member_cannot_edit_others() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let other = ctx.user("b@example.com", Role::Member).await;
    let id = ctx.post(author, "old", true).await;

    let res = send(&ctx.app, rename(id, Some(&ctx.token(other)))).await;
    assert_eq!(res.status, 403);
    assert_eq!(res.json["error"], "forbidden");
    let row = post::Entity::find_by_id(id)
        .one(&ctx.db.db)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(row.title, "old");
    ctx.db.teardown().await;
}

#[tokio::test]
async fn editor_edits_others() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let editor = ctx.user("e@example.com", Role::Editor).await;
    let id = ctx.post(author, "old", true).await;

    let res = send(&ctx.app, rename(id, Some(&ctx.token(editor)))).await;
    assert_eq!(res.status, 200);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn member_cannot_delete_others() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let other = ctx.user("b@example.com", Role::Member).await;
    let id = ctx.post(author, "p", true).await;

    let req = json_request(
        "DELETE",
        &format!("/posts/{id}"),
        None,
        Some(&ctx.token(other)),
    );
    assert_eq!(send(&ctx.app, req).await.status, 403);
    assert!(
        post::Entity::find_by_id(id)
            .one(&ctx.db.db)
            .await
            .unwrap()
            .is_some()
    );
    ctx.db.teardown().await;
}

#[tokio::test]
async fn editor_cannot_delete_others() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let editor = ctx.user("e@example.com", Role::Editor).await;
    let id = ctx.post(author, "p", true).await;

    let req = json_request(
        "DELETE",
        &format!("/posts/{id}"),
        None,
        Some(&ctx.token(editor)),
    );
    assert_eq!(send(&ctx.app, req).await.status, 403);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn admin_deletes() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let admin = ctx.user("admin@example.com", Role::Admin).await;
    let id = ctx.post(author, "p", false).await;

    let req = json_request(
        "DELETE",
        &format!("/posts/{id}"),
        None,
        Some(&ctx.token(admin)),
    );
    assert_eq!(send(&ctx.app, req).await.status, 204);
    assert!(
        post::Entity::find_by_id(id)
            .one(&ctx.db.db)
            .await
            .unwrap()
            .is_none()
    );
    ctx.db.teardown().await;
}

#[tokio::test]
async fn member_cannot_list_users() {
    let ctx = setup().await;
    let member = ctx.user("m@example.com", Role::Member).await;

    let req = json_request("GET", "/admin/users", None, Some(&ctx.token(member)));
    assert_eq!(send(&ctx.app, req).await.status, 403);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn admin_lists_users() {
    let ctx = setup().await;
    let admin = ctx.user("admin@example.com", Role::Admin).await;
    ctx.user("m@example.com", Role::Member).await;

    let req = json_request("GET", "/admin/users", None, Some(&ctx.token(admin)));
    let res = send(&ctx.app, req).await;
    assert_eq!(res.status, 200);
    assert_eq!(res.json.as_array().unwrap().len(), 2);
    assert_eq!(res.json[0]["role"], "admin");
    ctx.db.teardown().await;
}

/// A post the caller cannot VIEW is 404 on GET, PATCH and DELETE: its existence is not revealed.
#[tokio::test]
async fn hidden_draft_is_404() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let other = ctx.user("b@example.com", Role::Member).await;
    let id = ctx.post(author, "draft", false).await;
    let token = ctx.token(other);

    let uri = format!("/posts/{id}");
    let get = send(&ctx.app, json_request("GET", &uri, None, Some(&token))).await;
    assert_eq!(get.status, 404);
    let patch = send(&ctx.app, rename(id, Some(&token))).await;
    assert_eq!(patch.status, 404);
    let delete = send(&ctx.app, json_request("DELETE", &uri, None, Some(&token))).await;
    assert_eq!(delete.status, 404);
    // Same body as a post that does not exist.
    let missing = send(
        &ctx.app,
        json_request("GET", "/posts/99999", None, Some(&token)),
    )
    .await;
    assert_eq!(missing.status, 404);
    assert_eq!(get.json, missing.json);
    assert_eq!(patch.json, missing.json);
    assert_eq!(delete.json, missing.json);

    // The author, and an editor, can still see it.
    let own = send(
        &ctx.app,
        json_request("GET", &uri, None, Some(&ctx.token(author))),
    )
    .await;
    assert_eq!(own.status, 200);
    let editor = ctx.user("e@example.com", Role::Editor).await;
    let seen = send(
        &ctx.app,
        json_request("GET", &uri, None, Some(&ctx.token(editor))),
    )
    .await;
    assert_eq!(seen.status, 200);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn published_post_is_visible_to_everyone() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let other = ctx.user("b@example.com", Role::Member).await;
    let id = ctx.post(author, "public", true).await;

    let req = json_request(
        "GET",
        &format!("/posts/{id}"),
        None,
        Some(&ctx.token(other)),
    );
    assert_eq!(send(&ctx.app, req).await.status, 200);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn empty_title_is_422_after_the_permission_check() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let other = ctx.user("b@example.com", Role::Member).await;
    let id = ctx.post(author, "old", true).await;
    let body = || Some(json!({ "title": "" }));
    let uri = format!("/posts/{id}");

    let own = send(
        &ctx.app,
        json_request("PATCH", &uri, body(), Some(&ctx.token(author))),
    )
    .await;
    assert_eq!(own.status, 422);
    // A caller who may not edit gets 403, not a hint about the validation rules.
    let foreign = send(
        &ctx.app,
        json_request("PATCH", &uri, body(), Some(&ctx.token(other))),
    )
    .await;
    assert_eq!(foreign.status, 403);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn demoted_user_loses_access_immediately() {
    let ctx = setup().await;
    let admin = ctx.user("admin@example.com", Role::Admin).await;
    let token = ctx.token(admin);

    let list = || json_request("GET", "/admin/users", None, Some(&token));
    assert_eq!(send(&ctx.app, list()).await.status, 200);

    let mut row: user::ActiveModel = user::Entity::find_by_id(admin)
        .one(&ctx.db.db)
        .await
        .unwrap()
        .unwrap()
        .into();
    row.role = Set(Role::Member);
    row.update(&ctx.db.db).await.unwrap();

    // The same token, still valid for an hour, no longer gets in.
    assert_eq!(send(&ctx.app, list()).await.status, 403);
    ctx.db.teardown().await;
}

#[tokio::test]
async fn unknown_fields_are_rejected_and_nothing_changes() {
    let ctx = setup().await;
    let author = ctx.user("a@example.com", Role::Member).await;
    let other = ctx.user("b@example.com", Role::Member).await;
    let id = ctx.post(author, "old", false).await;

    let body = json!({ "title": "new", "author_id": other, "published": true });
    let req = json_request(
        "PATCH",
        &format!("/posts/{id}"),
        Some(body),
        Some(&ctx.token(author)),
    );
    assert_eq!(send(&ctx.app, req).await.status, 400);

    let row = post::Entity::find_by_id(id)
        .one(&ctx.db.db)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        (row.title.as_str(), row.author_id, row.published),
        ("old", author, false)
    );
    ctx.db.teardown().await;
}

#[tokio::test]
async fn bad_post_id_is_a_json_400() {
    let ctx = setup().await;
    let user = ctx.user("a@example.com", Role::Member).await;
    let token = ctx.token(user);

    for id in ["abc", "99999999999"] {
        let uri = format!("/posts/{id}");
        let res = send(&ctx.app, json_request("GET", &uri, None, Some(&token))).await;
        assert_eq!(res.status, 400, "{id}");
        assert!(res.json["error"].is_string(), "{id}: {:?}", res.json);
    }
    ctx.db.teardown().await;
}
