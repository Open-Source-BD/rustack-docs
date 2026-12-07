//! The request and response bodies, with their validation rules.

use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Deserializer, Serialize};
use validator::{Validate, ValidationError};

static USERNAME_RE: LazyLock<Regex> = LazyLock::new(|| {
    // The pattern is a literal, so it always compiles.
    Regex::new(r"^[a-z0-9_]+$").expect("valid username regex")
});

const RESERVED: [&str; 3] = ["admin", "root", "support"];

fn not_reserved(username: &str) -> Result<(), ValidationError> {
    if RESERVED.contains(&username) {
        return Err(
            ValidationError::new("reserved").with_message("this username is reserved".into())
        );
    }
    Ok(())
}

/// Runs while the body is deserialized, so validation sees the cleaned value.
fn trim_lowercase<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let raw = String::deserialize(deserializer)?;
    Ok(raw.trim().to_lowercase())
}

#[derive(Debug, Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct CreateAccount {
    #[serde(deserialize_with = "trim_lowercase")]
    #[validate(email)]
    pub email: String,

    #[serde(deserialize_with = "trim_lowercase")]
    #[validate(
        length(min = 3, max = 32),
        regex(path = *USERNAME_RE),
        custom(function = "not_reserved")
    )]
    pub username: String,

    #[validate(length(min = 12))]
    pub password: String,

    #[validate(range(min = 13, max = 120))]
    pub age: Option<u8>,

    #[validate(url)]
    pub website: Option<String>,

    #[validate(nested)]
    pub address: Address,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct Address {
    #[validate(length(min = 1))]
    pub city: String,

    #[validate(length(equal = 2))]
    pub country: String,
}

#[derive(Debug, Serialize)]
pub struct AccountCreated {
    pub email: String,
    pub username: String,
}
