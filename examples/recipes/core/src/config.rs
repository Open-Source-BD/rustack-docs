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
            .field("database_url", &redact_password(&self.database_url))
            .field("jwt_secret", &"[redacted]")
            .field("app_addr", &self.app_addr)
            .finish()
    }
}

/// `scheme://user:password@host/db` with the password replaced by `[redacted]`. A URL
/// without a password is returned unchanged.
fn redact_password(url: &str) -> String {
    let Some((scheme, rest)) = url.split_once("://") else {
        return url.to_string();
    };
    // The user info ends at the last `@` before the query, so a `/` in the password is fine.
    let head_end = rest.find(['?', '#']).unwrap_or(rest.len());
    let Some(at) = rest[..head_end].rfind('@') else {
        return url.to_string();
    };
    match rest[..at].split_once(':') {
        Some((user, _password)) => format!("{scheme}://{user}:[redacted]{}", &rest[at..]),
        None => url.to_string(),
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

    #[test]
    fn debug_redacts_the_database_password() {
        let cfg = Config {
            database_url: "postgres://app:hunter2@db.internal:5432/app".into(),
            jwt_secret: "s".into(),
            app_addr: "0.0.0.0:3000".into(),
        };
        let out = format!("{cfg:?}");
        assert!(!out.contains("hunter2"), "{out}");
        assert!(
            out.contains("postgres://app:[redacted]@db.internal:5432/app"),
            "{out}"
        );
    }

    #[test]
    fn redact_password_cases() {
        assert_eq!(
            redact_password("postgres://user:p/a@ss@host/db?sslmode=require"),
            "postgres://user:[redacted]@host/db?sslmode=require"
        );
        for unchanged in ["postgres://user@host/db", "postgres://host/db", "not a url"] {
            assert_eq!(redact_password(unchanged), unchanged);
        }
    }
}
