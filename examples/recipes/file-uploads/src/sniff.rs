//! The file type, read from the file's first bytes.

/// The types this endpoint accepts.
const ALLOWED: [&str; 4] = ["image/png", "image/jpeg", "image/webp", "application/pdf"];

/// How many bytes to read before deciding. Every allowed signature fits in 12.
pub const SNIFF_LEN: usize = 512;

/// The detected type if it is allowed. The name and the client's `Content-Type`
/// play no part: both are whatever the client chose to send.
pub fn sniff(head: &[u8]) -> Option<infer::Type> {
    infer::get(head).filter(|kind| ALLOWED.contains(&kind.mime_type()))
}
