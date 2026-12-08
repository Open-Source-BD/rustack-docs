//! `POST /uploads`, `GET /uploads/{id}` and `GET /uploads/{id}/url`.

use std::time::Duration;

use axum::{
    Json,
    body::{Body, Bytes},
    extract::{
        Multipart, State,
        multipart::{Field, MultipartError, MultipartRejection},
    },
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use object_store::{
    ObjectStoreExt, WriteMultipart,
    path::Path,
    signer::{Method, SignedUrlOptions},
};
use recipes_core::{AppError, AppPath, AuthUser};
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, Set};
use serde::Serialize;
use uuid::Uuid;

use crate::{
    UploadsState,
    names::{content_disposition, original_name, with_extension},
    sniff::{SNIFF_LEN, sniff},
    upload,
};

/// S3 needs every part except the last to be at least 5 MiB.
const PART_SIZE: usize = 5 * 1024 * 1024;
/// Parts uploading at once. With `PART_SIZE` this caps one upload's buffers.
const MAX_PARTS_IN_FLIGHT: usize = 2;
/// How long a presigned download URL works.
const PRESIGNED_URL_SECS: u64 = 300;

#[derive(Serialize)]
pub struct UploadResponse {
    id: Uuid,
    original_name: String,
    content_type: String,
    size: i64,
}

#[derive(Serialize)]
pub struct PresignedUrl {
    url: String,
    expires_in: u64,
}

fn storage_error(err: object_store::Error) -> AppError {
    AppError::Internal(err.into())
}

/// The body limit trips inside the multipart stream, so its 413 arrives here.
fn multipart_error(err: MultipartError) -> AppError {
    if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
        AppError::PayloadTooLarge
    } else {
        AppError::BadRequest(err.body_text())
    }
}

pub async fn create_upload(
    State(state): State<UploadsState>,
    user: AuthUser,
    multipart: Result<Multipart, MultipartRejection>,
) -> Result<(StatusCode, Json<UploadResponse>), AppError> {
    let mut multipart = multipart.map_err(|r| AppError::BadRequest(r.body_text()))?;
    while let Some(field) = multipart.next_field().await.map_err(multipart_error)? {
        if field.name() == Some("file") {
            let row = store_file(&state, user.id, field).await?;
            let body = UploadResponse {
                id: row.id,
                original_name: row.original_name,
                content_type: row.content_type,
                size: row.size,
            };
            return Ok((StatusCode::CREATED, Json(body)));
        }
    }
    Err(AppError::BadRequest(
        "multipart field `file` is required".into(),
    ))
}

async fn store_file(
    state: &UploadsState,
    owner_id: i32,
    mut field: Field<'_>,
) -> Result<upload::Model, AppError> {
    let original_name = original_name(field.file_name().unwrap_or_default());

    // Read the first bytes and decide the type before anything is stored.
    let mut head = Vec::with_capacity(SNIFF_LEN);
    while head.len() < SNIFF_LEN {
        match field.chunk().await.map_err(multipart_error)? {
            Some(chunk) => head.extend_from_slice(&chunk),
            None => break,
        }
    }
    let kind = sniff(&head).ok_or_else(|| {
        AppError::UnsupportedMediaType("only PNG, JPEG, WebP and PDF files are accepted".into())
    })?;
    // The name ends in the detected type's extension, so `x.html` is saved as `x.png`.
    let original_name = with_extension(&original_name, kind.extension());

    // The key is ours: a fresh UUID plus the extension of the detected type.
    let id = Uuid::new_v4();
    let key = Path::from(format!("uploads/{id}.{}", kind.extension()));
    let writer = state
        .store
        .put_multipart(&key)
        .await
        .map_err(storage_error)?;
    let mut upload = PendingUpload(Some(WriteMultipart::new_with_chunk_size(writer, PART_SIZE)));

    // Stream the file to storage, counting bytes as they arrive.
    let copied = async {
        let mut size = 0;
        let mut next = Some(Bytes::from(head));
        while let Some(chunk) = next {
            size += chunk.len() as u64;
            if size > state.max_bytes {
                return Err(AppError::PayloadTooLarge);
            }
            upload.write(chunk).await?;
            next = field.chunk().await.map_err(multipart_error)?;
        }
        Ok(size)
    }
    .await;
    let size = match copied {
        Ok(size) => size,
        Err(err) => {
            upload.abort().await;
            return Err(err);
        }
    };
    upload.finish().await?;

    // The row is written only once the object is complete.
    let row = upload::ActiveModel {
        id: Set(id),
        owner_id: Set(owner_id),
        key: Set(key.to_string()),
        original_name: Set(original_name),
        content_type: Set(kind.mime_type().to_string()),
        size: Set(i64::try_from(size).map_err(|_| AppError::PayloadTooLarge)?),
        ..Default::default()
    }
    .insert(&state.app.db)
    .await;
    match row {
        Ok(row) => Ok(row),
        Err(err) => {
            // Without a row nobody can reach the object, so remove it.
            if let Err(delete_err) = state.store.delete(&key).await {
                tracing::error!(error = %delete_err, %key, "orphaned object after a failed insert");
            }
            Err(err.into())
        }
    }
}

/// A multipart upload that is aborted unless it finishes. Dropping it (an early
/// return, or a client that disconnects and so cancels the handler) aborts it in
/// the background; S3 would otherwise keep, and bill, the parts already sent.
struct PendingUpload(Option<WriteMultipart>);

impl PendingUpload {
    async fn write(&mut self, chunk: Bytes) -> Result<(), AppError> {
        if let Some(writer) = &mut self.0 {
            // Wait while too many parts are in flight, so a fast client cannot make
            // the server buffer a slow store's backlog.
            writer
                .wait_for_capacity(MAX_PARTS_IN_FLIGHT)
                .await
                .map_err(storage_error)?;
            writer.put(chunk);
        }
        Ok(())
    }

    async fn finish(mut self) -> Result<(), AppError> {
        match self.0.take() {
            // `finish` aborts the upload itself if completing it fails.
            Some(writer) => writer.finish().await.map(drop).map_err(storage_error),
            None => Ok(()),
        }
    }

    async fn abort(mut self) {
        if let Some(writer) = self.0.take() {
            abort(writer).await;
        }
    }
}

impl Drop for PendingUpload {
    fn drop(&mut self) {
        if let (Some(writer), Ok(runtime)) = (self.0.take(), tokio::runtime::Handle::try_current())
        {
            runtime.spawn(abort(writer));
        }
    }
}

async fn abort(writer: WriteMultipart) {
    if let Err(err) = writer.abort().await {
        tracing::warn!(error = %err, "could not abort a multipart upload");
    }
}

/// The caller's upload. Someone else's upload is the same 404 as a missing one.
async fn owned_upload(
    state: &UploadsState,
    user: &AuthUser,
    id: Uuid,
) -> Result<upload::Model, AppError> {
    upload::Entity::find_by_id(id)
        .filter(upload::Column::OwnerId.eq(user.id))
        .one(&state.app.db)
        .await?
        .ok_or(AppError::NotFound)
}

pub async fn download(
    State(state): State<UploadsState>,
    user: AuthUser,
    AppPath(id): AppPath<Uuid>,
) -> Result<Response, AppError> {
    let row = owned_upload(&state, &user, id).await?;
    let object = state
        .store
        .get(&Path::from(row.key.as_str()))
        .await
        .map_err(storage_error)?;
    let headers = [
        (
            header::CONTENT_TYPE,
            HeaderValue::from_str(&row.content_type).map_err(anyhow::Error::from)?,
        ),
        (header::CONTENT_LENGTH, HeaderValue::from(object.meta.size)),
        (
            header::CONTENT_DISPOSITION,
            content_disposition(&row.original_name),
        ),
        (
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ),
    ];
    // Stream the object through; it is never held in memory whole.
    Ok((headers, Body::from_stream(object.into_stream())).into_response())
}

pub async fn presigned_url(
    State(state): State<UploadsState>,
    user: AuthUser,
    AppPath(id): AppPath<Uuid>,
) -> Result<Json<PresignedUrl>, AppError> {
    // Local storage cannot sign URLs.
    let signer = state.signer.as_ref().ok_or(AppError::NotFound)?;
    let row = owned_upload(&state, &user, id).await?;
    // Signed into the URL: the store answers with the checked type and as an attachment.
    let disposition = content_disposition(&row.original_name);
    let options = SignedUrlOptions::new().with_query([
        ("response-content-type", row.content_type.as_str()),
        (
            "response-content-disposition",
            disposition.to_str().unwrap_or("attachment"),
        ),
    ]);
    let url = signer
        .signed_url_opts(
            Method::GET,
            &Path::from(row.key.as_str()),
            Duration::from_secs(PRESIGNED_URL_SECS),
            &options,
        )
        .await
        .map_err(storage_error)?;
    Ok(Json(PresignedUrl {
        url: url.to_string(),
        expires_in: PRESIGNED_URL_SECS,
    }))
}
