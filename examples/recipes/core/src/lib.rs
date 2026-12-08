//! Shared building blocks for every recipe: config, state, errors, auth, tracing.

pub mod auth;
pub mod config;
pub mod error;
pub mod extract;
pub mod state;
pub mod telemetry;
#[cfg(feature = "testing")]
pub mod testing;

pub use auth::AuthUser;
pub use config::Config;
pub use error::AppError;
pub use extract::{AppJson, AppPath, AppQuery};
pub use state::AppState;
pub use telemetry::init_tracing;
