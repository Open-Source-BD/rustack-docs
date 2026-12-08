use axum::{extract::State, http::StatusCode};
use recipes_core::{AppError, AppJson, AppState};
use serde::Deserialize;
use serde_json::{Value, json};
use validator::Validate;

use crate::jobs::{WelcomeJob, enqueue};

#[derive(Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct NewUser {
    #[validate(email)]
    pub email: String,
}

/// `POST /users`: insert the user and enqueue the welcome job in one transaction.
/// Either both are committed or neither is.
pub async fn create_user(
    State(state): State<AppState>,
    AppJson(input): AppJson<NewUser>,
) -> Result<(StatusCode, AppJson<Value>), AppError> {
    input.validate()?;
    let mut tx = state
        .db
        .get_postgres_connection_pool()
        .begin()
        .await
        .map_err(anyhow::Error::from)?;

    let id: i32 = sqlx::query_scalar("INSERT INTO users (email) VALUES ($1) RETURNING id")
        .bind(&input.email)
        .fetch_one(&mut *tx)
        .await
        .map_err(anyhow::Error::from)?;
    enqueue(&mut tx, &WelcomeJob { user_id: id }).await?;

    tx.commit().await.map_err(anyhow::Error::from)?;
    Ok((StatusCode::CREATED, AppJson(json!({ "id": id }))))
}
