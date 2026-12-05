//! `AuthUser` extractor: add it as a handler argument to require a valid JWT.

use axum::{extract::FromRequestParts, http::request::Parts};

use crate::{auth::jwt, error::AppError, state::AppState};

/// The authenticated caller. If the token is missing or invalid,
/// the handler never runs and the client gets a 401.
pub struct AuthUser {
    pub id: i32,
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .ok_or(AppError::Unauthorized)?;

        let claims =
            jwt::validate(token, &state.config.jwt_secret).ok_or(AppError::Unauthorized)?;
        Ok(AuthUser { id: claims.sub })
    }
}
