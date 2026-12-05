use axum::{Json, extract::State};
use serde_json::{Value, json};

use crate::{error::AppError, state::AppState};

/// Liveness + database check, useful for load balancers and uptime monitors.
pub async fn health(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    state.db.ping().await?;
    Ok(Json(json!({ "status": "ok" })))
}
