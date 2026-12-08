//! Who is a request from? The answer is the bucket it draws from.

use std::{
    net::{IpAddr, SocketAddr},
    sync::Arc,
};

use axum::{
    extract::ConnectInfo,
    http::{Request, header::AUTHORIZATION},
};
use ipnet::IpNet;
use recipes_core::auth;
use tower_governor::{GovernorError, key_extractor::KeyExtractor};

/// The client's IP address. It is the TCP peer, unless the peer is one of our own
/// proxies: then it is the right-most `X-Forwarded-For` entry that is not a proxy.
#[derive(Clone, Debug, Default)]
pub struct TrustedProxyIpKey {
    pub trusted: Vec<IpNet>,
}

impl TrustedProxyIpKey {
    fn is_trusted(&self, ip: IpAddr) -> bool {
        self.trusted.iter().any(|net| net.contains(&ip))
    }

    pub fn client_ip<T>(&self, req: &Request<T>) -> Option<IpAddr> {
        // Set by `into_make_service_with_connect_info::<SocketAddr>()`.
        let ConnectInfo(peer) = req.extensions().get::<ConnectInfo<SocketAddr>>()?;
        // A dual-stack socket reports IPv4 clients as `::ffff:a.b.c.d`.
        let peer = peer.ip().to_canonical();
        if !self.is_trusted(peer) {
            // Anyone can send `X-Forwarded-For`; only our proxies' copy means anything.
            return Some(peer);
        }
        // Each proxy appends the address it received the request from, so the list
        // reads client, proxy 1, proxy 2, ... and only the right end is ours. Walk
        // from the right past our own proxies; the first other address is the client.
        // Everything left of it was written by the client and is never read.
        let mut client = peer;
        let header_lines = req.headers().get_all("x-forwarded-for").iter().rev();
        for line in header_lines {
            // Split the raw bytes, so a non-UTF-8 byte the client put at the left end
            // does not spoil the entries our proxies appended.
            for entry in line.as_bytes().rsplit(|b| *b == b',') {
                let parsed = std::str::from_utf8(entry)
                    .ok()
                    .and_then(|s| s.trim().parse::<IpAddr>().ok());
                let Some(ip) = parsed else {
                    // A hop we cannot read: do not guess, use the proxy itself.
                    return Some(peer);
                };
                client = ip.to_canonical();
                if !self.is_trusted(client) {
                    return Some(client);
                }
            }
        }
        // No header, or every hop is ours: the left-most hop we read.
        Some(client)
    }
}

impl KeyExtractor for TrustedProxyIpKey {
    type Key = IpAddr;

    fn extract<T>(&self, req: &Request<T>) -> Result<Self::Key, GovernorError> {
        let ip = self
            .client_ip(req)
            .ok_or(GovernorError::UnableToExtractKey)?;
        // RUST_LOG=recipe_rate_limiting=debug shows which address each request counts as.
        tracing::debug!(client_ip = %ip, "rate limit key");
        Ok(ip)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum RateKey {
    User(i32),
    Ip(IpAddr),
}

/// One bucket per signed-in user, so people behind one office NAT do not share a
/// limit; requests without a valid token share their IP's bucket.
#[derive(Clone)]
pub struct UserOrIpKey {
    jwt_secret: Arc<str>,
    ip: TrustedProxyIpKey,
}

impl UserOrIpKey {
    pub fn new(jwt_secret: &str, ip: TrustedProxyIpKey) -> Self {
        Self {
            jwt_secret: jwt_secret.into(),
            ip,
        }
    }
}

impl KeyExtractor for UserOrIpKey {
    type Key = RateKey;

    fn extract<T>(&self, req: &Request<T>) -> Result<Self::Key, GovernorError> {
        let token = req
            .headers()
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "));
        // Signature and expiry check only, no database: this runs on every request.
        if let Some(claims) = token.and_then(|t| auth::validate(t, &self.jwt_secret)) {
            return Ok(RateKey::User(claims.sub));
        }
        self.ip.extract(req).map(RateKey::Ip)
    }
}
