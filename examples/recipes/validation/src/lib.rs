//! Request validation: one extractor, one error envelope for every bad request.

mod extract;
mod models;

use axum::{Json, Router, extract::DefaultBodyLimit, http::StatusCode, routing::post};
use recipes_core::{AppError, AppState};

pub use extract::{ValidatedJson, ValidatedQuery};
pub use models::{AccountCreated, Address, CreateAccount};

async fn create_account(
    ValidatedJson(input): ValidatedJson<CreateAccount>,
) -> Result<(StatusCode, Json<AccountCreated>), AppError> {
    // A real handler would hash `input.password` and insert a row here.
    let created = AccountCreated {
        email: input.email,
        username: input.username,
    };
    Ok((StatusCode::CREATED, Json(created)))
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route(
            "/accounts",
            post(create_account).layer(DefaultBodyLimit::max(64 * 1024)),
        )
        .with_state(state)
}
