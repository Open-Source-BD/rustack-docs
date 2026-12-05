use axum::{
    Json, Router,
    extract::State,
    http::StatusCode,
    routing::{get, post},
};
use sea_orm::{ActiveModelTrait, ActiveValue::Set, EntityTrait, QueryFilter};
use serde::{Deserialize, Serialize};
use validator::Validate;

use crate::{
    auth::{extractor::AuthUser, jwt, password},
    entities::user,
    error::AppError,
    extract::ValidatedJson,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/register", post(register))
        .route("/login", post(login))
        .route("/me", get(me))
}

#[derive(Deserialize, Validate)]
pub struct RegisterInput {
    #[validate(email)]
    pub email: String,
    #[validate(length(min = 1, max = 100))]
    pub name: String,
    #[validate(length(min = 8, message = "must be at least 8 characters"))]
    pub password: String,
}

#[derive(Deserialize, Validate)]
pub struct LoginInput {
    #[validate(email)]
    pub email: String,
    pub password: String,
}

/// Public user shape: never serialize `password_hash`.
#[derive(Serialize)]
pub struct UserResponse {
    pub id: i32,
    pub email: String,
    pub name: String,
}

impl From<user::Model> for UserResponse {
    fn from(u: user::Model) -> Self {
        Self {
            id: u.id,
            email: u.email,
            name: u.name,
        }
    }
}

#[derive(Serialize)]
pub struct TokenResponse {
    pub token: String,
    pub user: UserResponse,
}

async fn register(
    State(state): State<AppState>,
    ValidatedJson(input): ValidatedJson<RegisterInput>,
) -> Result<(StatusCode, Json<TokenResponse>), AppError> {
    let password_hash = password::hash(input.password).await?;

    // A duplicate email hits the UNIQUE constraint -> AppError::Conflict (409).
    let user = user::ActiveModel {
        email: Set(input.email.to_lowercase()),
        name: Set(input.name),
        password_hash: Set(password_hash),
        ..Default::default()
    }
    .insert(&state.db)
    .await?;

    let token = jwt::issue(user.id, &state.config.jwt_secret)?;
    Ok((
        StatusCode::CREATED,
        Json(TokenResponse {
            token,
            user: user.into(),
        }),
    ))
}

async fn login(
    State(state): State<AppState>,
    ValidatedJson(input): ValidatedJson<LoginInput>,
) -> Result<Json<TokenResponse>, AppError> {
    let user = user::Entity::find()
        .filter(user::COLUMN.email.eq(input.email.to_lowercase()))
        .one(&state.db)
        .await?
        .ok_or(AppError::Unauthorized)?; // same error as a wrong password

    if !password::verify(input.password, user.password_hash.clone()).await? {
        return Err(AppError::Unauthorized);
    }

    let token = jwt::issue(user.id, &state.config.jwt_secret)?;
    Ok(Json(TokenResponse {
        token,
        user: user.into(),
    }))
}

async fn me(State(state): State<AppState>, auth: AuthUser) -> Result<Json<UserResponse>, AppError> {
    let user = user::Entity::find_by_id(auth.id)
        .one(&state.db)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(user.into()))
}
