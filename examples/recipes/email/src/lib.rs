//! Sending email: templates, a multipart message, SMTP with a timeout.

mod config;
pub mod handlers;
mod mailer;

use std::sync::Arc;

use axum::{Router, extract::FromRef, routing::post};
use recipes_core::AppState;

pub use config::MailConfig;
pub use mailer::{MailError, Mailer};

#[derive(Clone)]
pub struct EmailState {
    pub app: AppState,
    pub mailer: Arc<Mailer>,
}

impl EmailState {
    pub fn new(app: AppState, mailer: Mailer) -> Self {
        Self {
            app,
            mailer: Arc::new(mailer),
        }
    }
}

impl FromRef<EmailState> for AppState {
    fn from_ref(state: &EmailState) -> AppState {
        state.app.clone()
    }
}

pub fn router(state: EmailState) -> Router {
    Router::new()
        .route("/welcome", post(handlers::welcome))
        .route("/welcome/inline", post(handlers::welcome_inline))
        .with_state(state)
}
