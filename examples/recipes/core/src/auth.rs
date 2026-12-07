//! HS256 JWTs and the `AuthUser` extractor.

use axum::{
    extract::{FromRef, FromRequestParts},
    http::{header::AUTHORIZATION, request::Parts},
};
use chrono::{Duration, Utc};
use jsonwebtoken::{DecodingKey, EncodingKey, Header, Validation, decode, encode};
use serde::{Deserialize, Serialize};

use crate::{error::AppError, state::AppState};

#[derive(Debug, Serialize, Deserialize)]
pub struct Claims {
    /// Subject: the user id.
    pub sub: i32,
    /// Expiry as a Unix timestamp.
    pub exp: usize,
}

pub fn issue(user_id: i32, secret: &str, ttl: Duration) -> anyhow::Result<String> {
    let expires = Utc::now()
        .checked_add_signed(ttl)
        .ok_or_else(|| anyhow::anyhow!("token ttl overflows"))?;
    let claims = Claims {
        sub: user_id,
        exp: expires.timestamp().max(0) as usize,
    };
    let key = EncodingKey::from_secret(secret.as_bytes())?;
    Ok(encode(&Header::default(), &claims, &key)?)
}

pub fn validate(token: &str, secret: &str) -> Option<Claims> {
    let key = DecodingKey::from_secret(secret.as_bytes()).ok()?;
    // Zero leeway: expiry is deterministic, since the same process issues and validates.
    let validation = Validation {
        leeway: 0,
        ..Validation::default()
    };
    decode::<Claims>(token, &key, &validation)
        .ok()
        .map(|data| data.claims)
}

/// The authenticated caller; missing or invalid tokens yield a 401.
pub struct AuthUser {
    pub id: i32,
}

impl<S> FromRequestParts<S> for AuthUser
where
    AppState: FromRef<S>,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let app = AppState::from_ref(state);
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .ok_or(AppError::Unauthorized)?;
        let claims = validate(token, &app.config.jwt_secret).ok_or(AppError::Unauthorized)?;
        Ok(AuthUser { id: claims.sub })
    }
}
