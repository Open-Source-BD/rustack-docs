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

#[cfg(test)]
mod tests {
    use chrono::TimeZone;

    use super::*;

    fn cursor_in_year(year: i32) -> String {
        let created_at = FixedOffset::east_opt(0)
            .and_then(|tz| tz.with_ymd_and_hms(year, 1, 1, 0, 0, 0).single())
            .expect("valid timestamp");
        Cursor { created_at, id: 1 }.encode().expect("encodes")
    }

    #[test]
    fn year_range_is_enforced_after_parsing() {
        assert!(Cursor::decode(&cursor_in_year(2026)).is_ok());
        // Both of these parse as timestamps; only the range check rejects them.
        for year in [0, 10_000] {
            let bytes = URL_SAFE_NO_PAD
                .decode(cursor_in_year(year))
                .expect("valid base64");
            assert!(serde_json::from_slice::<Cursor>(&bytes).is_ok(), "{year}");
        }
        assert!(Cursor::decode(&cursor_in_year(0)).is_err());
        assert!(Cursor::decode(&cursor_in_year(10_000)).is_err());
    }
}
