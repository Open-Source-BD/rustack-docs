//! Authorization: roles, policy functions, and handlers that check them.

mod current_user;
pub mod migration;
pub mod policy;
pub mod post;
pub mod user;

use axum::{
    Json, Router,
    extract::{FromRef, State},
    http::StatusCode,
    routing::get,
};
use recipes_core::{AppError, AppJson, AppPath, AppState};
use sea_orm::{ActiveModelTrait, DbErr, EntityTrait, QueryOrder, Set};
use serde::Deserialize;
use validator::Validate;

pub use current_user::{Admin, CurrentUser};
pub use user::Role;

#[derive(Clone)]
pub struct AuthorizationState {
    pub app: AppState,
}

impl FromRef<AuthorizationState> for AppState {
    fn from_ref(state: &AuthorizationState) -> AppState {
        state.app.clone()
    }
}

/// Turn a policy answer into a result a handler can `?`.
pub fn authorize(allowed: bool) -> Result<(), AppError> {
    if allowed {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

/// Load a post the caller may view. A missing post and a post the caller cannot view
/// are the same `NotFound`, so the response does not reveal that a draft exists.
async fn visible_post(
    state: &AuthorizationState,
    user: &CurrentUser,
    id: i32,
) -> Result<post::Model, AppError> {
    let post = post::Entity::find_by_id(id)
        .one(&state.app.db)
        .await?
        .ok_or(AppError::NotFound)?;
    if policy::can_view(user, &post) {
        Ok(post)
    } else {
        Err(AppError::NotFound)
    }
}

async fn get_post(
    State(state): State<AuthorizationState>,
    user: CurrentUser,
    AppPath(id): AppPath<i32>,
) -> Result<Json<post::Model>, AppError> {
    Ok(Json(visible_post(&state, &user, id).await?))
}

/// The only field a client may change. `id`, `author_id` and `published` are not here.
#[derive(Deserialize, Validate)]
#[serde(deny_unknown_fields)]
struct UpdatePost {
    #[validate(length(min = 1, max = 200))]
    title: String,
}

async fn update_post(
    State(state): State<AuthorizationState>,
    user: CurrentUser,
    AppPath(id): AppPath<i32>,
    AppJson(input): AppJson<UpdatePost>,
) -> Result<Json<post::Model>, AppError> {
    let post = visible_post(&state, &user, id).await?;
    authorize(policy::can_edit(&user, &post))?;
    // Validate after the permission check, so a caller who may not edit learns nothing else.
    input.validate()?;

    let mut active: post::ActiveModel = post.into();
    active.title = Set(input.title);
    // The post can vanish between the load and the update (a concurrent DELETE).
    let updated = active.update(&state.app.db).await.map_err(|e| match e {
        DbErr::RecordNotUpdated => AppError::NotFound,
        other => other.into(),
    })?;
    Ok(Json(updated))
}

async fn delete_post(
    State(state): State<AuthorizationState>,
    user: CurrentUser,
    AppPath(id): AppPath<i32>,
) -> Result<StatusCode, AppError> {
    let post = visible_post(&state, &user, id).await?;
    authorize(policy::can_delete(&user, &post))?;
    post::Entity::delete_by_id(post.id)
        .exec(&state.app.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn list_users(
    State(state): State<AuthorizationState>,
    Admin(_): Admin,
) -> Result<Json<Vec<user::Model>>, AppError> {
    let users = user::Entity::find()
        .order_by_asc(user::Column::Id)
        .all(&state.app.db)
        .await?;
    Ok(Json(users))
}

pub fn router(state: AuthorizationState) -> Router {
    Router::new()
        .route(
            "/posts/{id}",
            get(get_post).patch(update_post).delete(delete_post),
        )
        .route("/admin/users", get(list_users))
        .with_state(state)
}
