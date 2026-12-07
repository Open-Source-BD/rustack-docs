//! `ValidatedQuery`: parse the query string, then validate it.
//!
//! Copied from the validation recipe (recipe crates never depend on each other).

use axum::{extract::FromRequestParts, http::request::Parts};
use recipes_core::{AppError, AppQuery};
use serde::de::DeserializeOwned;
use validator::Validate;

pub struct ValidatedQuery<T>(pub T);

impl<S, T> FromRequestParts<S> for ValidatedQuery<T>
where
    S: Send + Sync,
    T: DeserializeOwned + Validate,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let AppQuery(value) = AppQuery::<T>::from_request_parts(parts, state).await?;
        value.validate()?;
        Ok(Self(value))
    }
}
