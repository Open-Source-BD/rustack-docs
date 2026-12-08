//! The client's file name: kept for display, never used as a storage key.

use axum::http::HeaderValue;

const MAX_NAME_CHARS: usize = 255;

/// The name to store and show: the last path segment, without control characters or
/// invisible formatting characters, at most 255 characters. It is a label only; the
/// storage key is a fresh UUID.
pub fn original_name(raw: &str) -> String {
    let last = raw.rsplit(['/', '\\']).next().unwrap_or_default();
    let name: String = last
        .chars()
        .filter(|c| !c.is_control() && !is_invisible(*c))
        .take(MAX_NAME_CHARS)
        .collect();
    let name = name.trim();
    if name.is_empty() || name == "." || name == ".." {
        "upload".to_string()
    } else {
        name.to_string()
    }
}

/// Bidirectional overrides and zero-width characters: they change how a name is
/// displayed, so `inv\u{202E}gnp.exe` would show as `invexe.png`.
fn is_invisible(c: char) -> bool {
    matches!(
        c,
        '\u{061C}'
            | '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2069}'
            | '\u{FEFF}'
    )
}

/// `name` with its extension replaced by `ext`, the one of the detected type. A name
/// with no extension (or only a leading dot, such as `.hidden`) gets `.ext` appended.
pub fn with_extension(name: &str, ext: &str) -> String {
    let stem = match name.rsplit_once('.') {
        Some((stem, _)) if !stem.is_empty() => stem,
        _ => name,
    };
    format!("{stem}.{ext}")
}

/// `attachment; filename="..."; filename*=UTF-8''...` (RFC 6266).
///
/// `filename` is an ASCII fallback with anything that could end the quoted string or
/// the header (`"`, `\`, control and non-ASCII characters) replaced by `_`.
/// `filename*` carries the real name, percent-encoded, for every modern browser.
pub fn content_disposition(name: &str) -> HeaderValue {
    let fallback: String = name
        .chars()
        .map(|c| match c {
            ' '..='~' if c != '"' && c != '\\' => c,
            _ => '_',
        })
        .collect();
    let mut encoded = String::new();
    for byte in name.bytes() {
        // RFC 5987 `attr-char`: these go through as they are, everything else is %XX.
        if byte.is_ascii_alphanumeric() || b"!#$&+-.^_`|~".contains(&byte) {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    let value = format!("attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}");
    // Only printable ASCII is left, which is always a valid header value.
    HeaderValue::from_str(&value).unwrap_or_else(|_| HeaderValue::from_static("attachment"))
}
