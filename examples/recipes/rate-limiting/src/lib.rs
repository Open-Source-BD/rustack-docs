//! Rate limiting with tower_governor: a strict per-IP limit on login, a per-user limit
//! on the API, client IPs taken safely from behind a proxy, and JSON 429 responses.

pub mod config;
pub mod keys;
pub mod limiter;

use std::{net::IpAddr, time::Duration};

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};
use recipes_core::{AppError, AppJson, AppState, AuthUser};
use serde::Deserialize;
use serde_json::{Value, json};

pub use config::{Rate, RateLimitConfig};
pub use keys::{RateKey, TrustedProxyIpKey, UserOrIpKey};
pub use limiter::{Limiter, RateLimit};

#[derive(Clone)]
pub struct RateLimitState {
    pub app: AppState,
}

impl FromRef<RateLimitState> for AppState {
    fn from_ref(state: &RateLimitState) -> AppState {
        state.app.clone()
    }
}

/// One limiter per policy. Build it once at startup: each `RateLimit` owns its buckets,
/// and a second one built for the same route would count separately.
pub struct Limiters {
    pub login: RateLimit<TrustedProxyIpKey>,
    pub api: RateLimit<UserOrIpKey>,
}

impl Limiters {
    pub fn new(cfg: &RateLimitConfig, jwt_secret: &str) -> anyhow::Result<Self> {
        let ip = TrustedProxyIpKey {
            trusted: cfg.trusted_proxies.clone(),
        };
        Ok(Self {
            login: limiter::build(ip.clone(), cfg.login)?,
            api: limiter::build(UserOrIpKey::new(jwt_secret, ip), cfg.api)?,
        })
    }

    pub fn spawn_cleanup(&self, every: Duration) {
        limiter::spawn_cleanup::<IpAddr>(&self.login.limiter, every);
        limiter::spawn_cleanup::<RateKey>(&self.api.limiter, every);
    }
}

#[derive(Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

/// Stands in for your real login handler, which checks the password; here every
/// attempt fails, because the limiter in front of the handler is the point.
async fn login(AppJson(_body): AppJson<LoginRequest>) -> Result<AppJson<Value>, AppError> {
    Err(AppError::Unauthorized)
}

async fn me(user: AuthUser) -> Result<AppJson<Value>, AppError> {
    Ok(AppJson(json!({ "id": user.id })))
}

pub fn router(state: RateLimitState, limiters: &Limiters) -> Router {
    Router::new()
        .route("/login", post(login).layer(limiters.login.layer.clone()))
        .route("/api/me", get(me).layer(limiters.api.layer.clone()))
        .with_state(state)
}
