//! Issue and validate HS256 JSON Web Tokens.

use chrono::{Duration, Utc};
use jsonwebtoken::{DecodingKey, EncodingKey, Header, Validation, decode, encode};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct Claims {
    /// Subject: the user id.
    pub sub: i32,
    /// Expiry as a Unix timestamp; `jsonwebtoken` rejects expired tokens.
    pub exp: usize,
}

pub fn issue(user_id: i32, secret: &str) -> anyhow::Result<String> {
    let claims = Claims {
        sub: user_id,
        exp: (Utc::now() + Duration::hours(24)).timestamp() as usize,
    };
    // Since jsonwebtoken v12, key constructors return a Result.
    let key = EncodingKey::from_secret(secret.as_bytes())?;
    Ok(encode(&Header::default(), &claims, &key)?)
}

pub fn validate(token: &str, secret: &str) -> Option<Claims> {
    let key = DecodingKey::from_secret(secret.as_bytes()).ok()?;
    decode::<Claims>(token, &key, &Validation::default())
        .ok()
        .map(|data| data.claims)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_round_trip() {
        let token = issue(42, "secret").unwrap();
        let claims = validate(&token, "secret").unwrap();
        assert_eq!(claims.sub, 42);
    }

    #[test]
    fn wrong_secret_is_rejected() {
        let token = issue(42, "secret").unwrap();
        assert!(validate(&token, "other").is_none());
    }
}
