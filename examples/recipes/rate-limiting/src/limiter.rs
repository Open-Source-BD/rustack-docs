//! A tower_governor layer that answers with the JSON envelope, plus key cleanup.

use std::{hash::Hash, sync::Arc, time::Duration};

use anyhow::Context;
use axum::{
    body::Body,
    http::{HeaderValue, Response, header::RETRY_AFTER},
    response::IntoResponse,
};
use governor::middleware::NoOpMiddleware;
use recipes_core::AppError;
use tokio::task::JoinHandle;
use tower_governor::{
    GovernorError, GovernorLayer,
    governor::{GovernorConfigBuilder, SharedRateLimiter},
    key_extractor::KeyExtractor,
};

use crate::config::Rate;

/// The buckets, one per key, held in memory by this process.
pub type Limiter<Key> = SharedRateLimiter<Key, NoOpMiddleware>;

pub struct RateLimit<K: KeyExtractor> {
    /// Put this on a route: `.route("/login", post(login).layer(rate_limit.layer))`.
    pub layer: GovernorLayer<K, NoOpMiddleware, Body>,
    /// The same buckets, for `spawn_cleanup`.
    pub limiter: Limiter<K::Key>,
}

pub fn build<K: KeyExtractor>(key: K, rate: Rate) -> anyhow::Result<RateLimit<K>> {
    // `period` is the time to refill one request. (tower_governor's `per_second(n)`
    // sets the same thing, to n seconds: it is not "n per second".)
    let config = GovernorConfigBuilder::default()
        .period(rate.every)
        .burst_size(rate.burst)
        .key_extractor(key)
        .finish()
        .context("rate limit: burst and period must both be above zero")?;
    let limiter = config.limiter().clone();
    let layer = GovernorLayer::new(Arc::new(config)).error_handler(error_response);
    Ok(RateLimit { layer, limiter })
}

/// tower_governor answers in plain text; give clients the JSON envelope instead.
fn error_response(err: GovernorError) -> Response<Body> {
    match err {
        GovernorError::TooManyRequests { wait_time, .. } => {
            let mut res = AppError::TooManyRequests.into_response();
            // `wait_time` is whole seconds rounded down, so 0.4 s arrives as 0. Add one,
            // so the header never tells a client to come back too early.
            let secs = wait_time.saturating_add(1);
            res.headers_mut()
                .insert(RETRY_AFTER, HeaderValue::from(secs));
            res
        }
        GovernorError::UnableToExtractKey => {
            // No peer address: the server was not started with connect info.
            AppError::Internal(anyhow::anyhow!(
                "rate limit: no client address; serve with into_make_service_with_connect_info"
            ))
            .into_response()
        }
        GovernorError::Other { code, msg, .. } => {
            AppError::Internal(anyhow::anyhow!("rate limit: {code} {msg:?}")).into_response()
        }
    }
}

/// Every key that ever sent a request has a bucket, and buckets are never removed on
/// their own. Every `every`, drop the ones that have refilled completely: removing
/// one changes nothing for that client. The task ends when the limiter is dropped.
pub fn spawn_cleanup<Key>(limiter: &Limiter<Key>, every: Duration) -> JoinHandle<()>
where
    Key: Hash + Eq + Clone + Send + Sync + 'static,
{
    let limiter = Arc::downgrade(limiter);
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(every);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tick.tick().await;
            let Some(limiter) = limiter.upgrade() else {
                return;
            };
            limiter.retain_recent();
            limiter.shrink_to_fit();
            tracing::debug!(keys = limiter.len(), "rate limit buckets after cleanup");
        }
    })
}
