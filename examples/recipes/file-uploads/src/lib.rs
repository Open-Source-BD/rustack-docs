//! File uploads: streamed to object storage, typed by their bytes, served to their owner.

pub mod handlers;
pub mod migration;
mod names;
mod sniff;
mod storage;
pub mod upload;

use std::sync::Arc;

use axum::{
    Router,
    extract::{DefaultBodyLimit, FromRef},
    routing::{get, post},
};
use object_store::{ObjectStore, signer::Signer};
use recipes_core::AppState;

pub use names::{content_disposition, original_name, with_extension};
pub use storage::{S3Config, Storage, StorageConfig, build_store, s3_store};

#[derive(Clone)]
pub struct UploadsState {
    pub app: AppState,
    pub store: Arc<dyn ObjectStore>,
    /// `Some` when the store can presign URLs (S3), `None` for local storage.
    pub signer: Option<Arc<dyn Signer>>,
    /// The largest file accepted, in bytes.
    pub max_bytes: u64,
}

impl FromRef<UploadsState> for AppState {
    fn from_ref(state: &UploadsState) -> AppState {
        state.app.clone()
    }
}

/// Room for the multipart framing around the file: boundaries and part headers.
const MULTIPART_OVERHEAD: u64 = 64 * 1024;

pub fn router(state: UploadsState) -> Router {
    let body_limit =
        usize::try_from(state.max_bytes.saturating_add(MULTIPART_OVERHEAD)).unwrap_or(usize::MAX);
    Router::new()
        .route(
            "/uploads",
            post(handlers::create_upload).layer(DefaultBodyLimit::max(body_limit)),
        )
        .route("/uploads/{id}", get(handlers::download))
        .route("/uploads/{id}/url", get(handlers::presigned_url))
        .with_state(state)
}
