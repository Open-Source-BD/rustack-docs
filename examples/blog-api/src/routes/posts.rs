use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::get,
};
use sea_orm::{
    ActiveModelTrait, ActiveValue::Set, EntityTrait, IntoActiveModel, ModelTrait, PaginatorTrait,
    QueryFilter, QueryOrder,
};
use serde::{Deserialize, Serialize};
use validator::Validate;

use crate::{
    auth::extractor::AuthUser,
    entities::{post, user},
    error::AppError,
    extract::ValidatedJson,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/{id}", get(show).patch(update).delete(remove))
}

// ---------- DTOs ----------

#[derive(Deserialize)]
pub struct ListParams {
    /// 1-based page number (default 1).
    pub page: Option<u64>,
    /// Items per page (default 20, max 100).
    pub per_page: Option<u64>,
    /// Optional case-insensitive title search.
    pub q: Option<String>,
}

#[derive(Serialize)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub page: u64,
    pub per_page: u64,
    pub total: u64,
    pub total_pages: u64,
}

#[derive(Deserialize, Validate)]
pub struct CreatePost {
    #[validate(length(min = 1, max = 200))]
    pub title: String,
    #[validate(length(min = 1))]
    pub body: String,
    #[serde(default)]
    pub published: bool,
}

/// PATCH semantics: every field is optional, only sent fields change.
#[derive(Deserialize, Validate)]
pub struct UpdatePost {
    #[validate(length(min = 1, max = 200))]
    pub title: Option<String>,
    pub body: Option<String>,
    pub published: Option<bool>,
}

#[derive(Serialize)]
pub struct PostResponse {
    pub id: i32,
    pub title: String,
    pub body: String,
    pub published: bool,
    pub author_id: i32,
    pub created_at: chrono::DateTime<chrono::FixedOffset>,
}

impl From<post::Model> for PostResponse {
    fn from(p: post::Model) -> Self {
        Self {
            id: p.id,
            title: p.title,
            body: p.body,
            published: p.published,
            author_id: p.author_id,
            created_at: p.created_at,
        }
    }
}

#[derive(Serialize)]
pub struct PostWithAuthor {
    #[serde(flatten)]
    pub post: PostResponse,
    pub author_name: String,
}

// ---------- Handlers ----------

async fn list(
    State(state): State<AppState>,
    Query(params): Query<ListParams>,
) -> Result<Json<Page<PostResponse>>, AppError> {
    let page = params.page.unwrap_or(1).max(1);
    let per_page = params.per_page.unwrap_or(20).clamp(1, 100);

    let mut query = post::Entity::find()
        .filter(post::COLUMN.published.eq(true))
        .order_by_desc(post::COLUMN.created_at);

    if let Some(q) = params.q.filter(|q| !q.is_empty()) {
        // ILIKE is Postgres' case-insensitive LIKE.
        query = query.filter(post::COLUMN.title.ilike(format!("%{q}%")));
    }

    // SeaORM pages are 0-based; our API is 1-based.
    let paginator = query.paginate(&state.db, per_page);
    let counts = paginator.num_items_and_pages().await?;
    let items = paginator.fetch_page(page - 1).await?;

    Ok(Json(Page {
        items: items.into_iter().map(Into::into).collect(),
        page,
        per_page,
        total: counts.number_of_items,
        total_pages: counts.number_of_pages,
    }))
}

async fn show(
    State(state): State<AppState>,
    Path(id): Path<i32>,
) -> Result<Json<PostWithAuthor>, AppError> {
    // One query with a JOIN: (post, Option<user>)
    let (post, author) = post::Entity::find_by_id(id)
        .find_also_related(user::Entity)
        .one(&state.db)
        .await?
        .ok_or(AppError::NotFound)?;

    Ok(Json(PostWithAuthor {
        author_name: author.map(|a| a.name).unwrap_or_default(),
        post: post.into(),
    }))
}

async fn create(
    State(state): State<AppState>,
    auth: AuthUser,
    ValidatedJson(input): ValidatedJson<CreatePost>,
) -> Result<(StatusCode, Json<PostResponse>), AppError> {
    let post = post::ActiveModel {
        author_id: Set(auth.id), // author comes from the token, never the body
        title: Set(input.title),
        body: Set(input.body),
        published: Set(input.published),
        ..Default::default()
    }
    .insert(&state.db)
    .await?;

    Ok((StatusCode::CREATED, Json(post.into())))
}

async fn update(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<i32>,
    ValidatedJson(input): ValidatedJson<UpdatePost>,
) -> Result<Json<PostResponse>, AppError> {
    let post = find_owned(&state, id, auth.id).await?;

    // Only fields that are `Set` end up in the UPDATE statement.
    let mut active = post.into_active_model();
    if let Some(title) = input.title {
        active.title = Set(title);
    }
    if let Some(body) = input.body {
        active.body = Set(body);
    }
    if let Some(published) = input.published {
        active.published = Set(published);
    }

    let updated = active.update(&state.db).await?;
    Ok(Json(updated.into()))
}

async fn remove(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<i32>,
) -> Result<StatusCode, AppError> {
    let post = find_owned(&state, id, auth.id).await?;
    post.delete(&state.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Load a post and make sure the caller owns it.
async fn find_owned(state: &AppState, id: i32, user_id: i32) -> Result<post::Model, AppError> {
    let post = post::Entity::find_by_id(id)
        .one(&state.db)
        .await?
        .ok_or(AppError::NotFound)?;

    if post.author_id != user_id {
        return Err(AppError::Forbidden);
    }
    Ok(post)
}
