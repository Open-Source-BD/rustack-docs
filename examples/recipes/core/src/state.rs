//! Shared application state, cloned cheaply into every handler.

use sea_orm::DatabaseConnection;

use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    /// `DatabaseConnection` wraps a connection pool, so cloning it is cheap.
    pub db: DatabaseConnection,
    pub config: Config,
}
