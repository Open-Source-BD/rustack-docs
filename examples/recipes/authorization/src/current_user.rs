//! `CurrentUser` and `Admin`: who is calling, and what role they hold right now.

use axum::{
    extract::{FromRef, FromRequestParts},
    http::request::Parts,
};
use recipes_core::{AppError, AppState, AuthUser};
use sea_orm::EntityTrait;

use crate::{Role, user};

/// The caller, with the role read from the database on this request.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CurrentUser {
    pub id: i32,
    pub role: Role,
}

impl<S> FromRequestParts<S> for CurrentUser
where
    AppState: FromRef<S>,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        // Authentication: who is this? A missing or bad token is a 401.
        let AuthUser { id } = AuthUser::from_request_parts(parts, state).await?;
        let app = AppState::from_ref(state);
        // A valid token for a user that no longer exists is also a 401.
        let row = user::Entity::find_by_id(id)
            .one(&app.db)
            .await?
            .ok_or(AppError::Unauthorized)?;
        Ok(CurrentUser {
            id: row.id,
            role: row.role,
        })
    }
}

/// A `CurrentUser` that must be an admin; anyone else gets a 403.
pub struct Admin(pub CurrentUser);

impl<S> FromRequestParts<S> for Admin
where
    AppState: FromRef<S>,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let user = CurrentUser::from_request_parts(parts, state).await?;
        if user.role == Role::Admin {
            Ok(Admin(user))
        } else {
            Err(AppError::Forbidden)
        }
    }
}
