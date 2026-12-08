//! How fast each limiter refills, and which proxies may tell us the client's address.

use std::time::Duration;

use anyhow::Context;
use ipnet::IpNet;

/// A token bucket: `burst` requests at once, then one more every `every`.
#[derive(Clone, Copy, Debug)]
pub struct Rate {
    pub every: Duration,
    pub burst: u32,
}

#[derive(Clone, Debug)]
pub struct RateLimitConfig {
    /// `POST /login`, per client IP.
    pub login: Rate,
    /// `/api/*`, per user (or per IP without a valid token).
    pub api: Rate,
    /// Proxies whose `X-Forwarded-For` we believe. Empty: trust nobody.
    pub trusted_proxies: Vec<IpNet>,
}

impl Default for RateLimitConfig {
    fn default() -> Self {
        Self {
            // 5 attempts at once, then 1 every 12 s: at most 5 + 300 guesses an hour.
            login: Rate {
                every: Duration::from_secs(12),
                burst: 5,
            },
            // 20 at once, then 10 per second.
            api: Rate {
                every: Duration::from_millis(100),
                burst: 20,
            },
            trusted_proxies: Vec::new(),
        }
    }
}

impl RateLimitConfig {
    /// `TRUSTED_PROXIES` is a comma-separated list of addresses or CIDR ranges,
    /// e.g. `10.0.0.5, 10.1.0.0/16`. Unset or empty: no proxy is trusted.
    pub fn from_env() -> anyhow::Result<Self> {
        let mut cfg = Self::default();
        if let Ok(list) = std::env::var("TRUSTED_PROXIES") {
            cfg.trusted_proxies = parse_proxies(&list)?;
        }
        Ok(cfg)
    }
}

pub fn parse_proxies(raw: &str) -> anyhow::Result<Vec<IpNet>> {
    raw.split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            // A bare address is a range of one: `/32` (IPv4) or `/128` (IPv6).
            s.parse::<IpNet>()
                .or_else(|_| s.parse::<std::net::IpAddr>().map(IpNet::from))
                .with_context(|| format!("TRUSTED_PROXIES: {s:?} is not an IP or CIDR range"))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxies_accept_addresses_and_ranges() {
        let got = parse_proxies(" 10.0.0.5, 10.1.0.0/16 ,, ::1 ").unwrap();
        let want: Vec<IpNet> = ["10.0.0.5/32", "10.1.0.0/16", "::1/128"]
            .iter()
            .map(|s| s.parse().unwrap())
            .collect();
        assert_eq!(got, want);
        assert!(parse_proxies("10.0.0.0/33").is_err());
        assert!(parse_proxies("proxy.internal").is_err());
        assert!(parse_proxies("").unwrap().is_empty());
    }
}
