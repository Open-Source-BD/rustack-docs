//! Application configuration, loaded once at startup from environment variables.

use anyhow::Context;

#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub jwt_secret: String,
    pub app_addr: String,
}

impl Config {
    /// Read config from the environment (and from `.env` in development).
    pub fn from_env() -> anyhow::Result<Self> {
        // In production the variables come from systemd/Docker; `.env` is optional.
        dotenvy::dotenv().ok();

        Ok(Self {
            database_url: std::env::var("DATABASE_URL").context("DATABASE_URL must be set")?,
            jwt_secret: std::env::var("JWT_SECRET").context("JWT_SECRET must be set")?,
            app_addr: std::env::var("APP_ADDR").unwrap_or_else(|_| "0.0.0.0:3000".to_string()),
        })
    }
}
