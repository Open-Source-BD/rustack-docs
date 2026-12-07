//! Application configuration, loaded once at startup from environment variables.

use anyhow::Context;

#[derive(Clone)]
pub struct Config {
    pub database_url: String,
    pub jwt_secret: String,
    pub app_addr: String,
}

impl Config {
    /// Read config from the environment (and from `.env` in development).
    pub fn from_env() -> anyhow::Result<Self> {
        dotenvy::dotenv().ok();

        Ok(Self {
            database_url: std::env::var("DATABASE_URL").context("DATABASE_URL must be set")?,
            jwt_secret: std::env::var("JWT_SECRET").context("JWT_SECRET must be set")?,
            app_addr: std::env::var("APP_ADDR").unwrap_or_else(|_| "0.0.0.0:3000".to_string()),
        })
    }
}

impl std::fmt::Debug for Config {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Config")
            .field("database_url", &self.database_url)
            .field("jwt_secret", &"[redacted]")
            .field("app_addr", &self.app_addr)
            .finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_redacts_jwt_secret() {
        let cfg = Config {
            database_url: "postgres://x".into(),
            jwt_secret: "super-secret".into(),
            app_addr: "0.0.0.0:3000".into(),
        };
        let out = format!("{cfg:?}");
        assert!(!out.contains("super-secret"));
        assert!(out.contains("[redacted]"));
    }
}
