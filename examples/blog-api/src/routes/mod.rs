use axum::{Router, routing::get};

use crate::state::AppState;

mod auth;
mod health;
mod posts;

/// Build the full API router. Each feature module owns its own sub-router.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/health", get(health::health))
        .nest("/api/auth", auth::router())
        .nest("/api/posts", posts::router())
}
