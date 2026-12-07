//! Opaque keyset cursors: base64url (no padding) JSON of the last row's sort key.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, Datelike, FixedOffset};
use recipes_core::AppError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct Cursor {
    pub created_at: DateTime<FixedOffset>,
    pub id: i32,
}

impl Cursor {
    pub fn encode(&self) -> Result<String, AppError> {
        let json = serde_json::to_vec(self).map_err(|e| AppError::Internal(e.into()))?;
        Ok(URL_SAFE_NO_PAD.encode(json))
    }

    /// Anything that is not a cursor we issued is the client's mistake: 400.
    pub fn decode(raw: &str) -> Result<Self, AppError> {
        let bad = || AppError::BadRequest("invalid cursor".into());
        let bytes = URL_SAFE_NO_PAD.decode(raw).map_err(|_| bad())?;
        let cursor: Self = serde_json::from_slice(&bytes).map_err(|_| bad())?;
        // A forged timestamp far outside any real row is a bad cursor, not a query.
        if !(1..=9999).contains(&cursor.created_at.year()) {
            return Err(bad());
        }
        Ok(cursor)
    }
}
