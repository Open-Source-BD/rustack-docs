use axum::{extract::State, http::StatusCode};
use recipes_core::{AppError, AppJson};
use serde::Deserialize;
use serde_json::json;
use validator::{Validate, ValidationError};

use crate::EmailState;

#[derive(Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct WelcomeInput {
    pub email: String,
    #[validate(length(min = 1, max = 100), custom(function = "no_control_chars"))]
    pub name: String,
}

/// The name goes into the subject line, so a CR or LF has no business in it.
fn no_control_chars(name: &str) -> Result<(), ValidationError> {
    if name.chars().any(char::is_control) {
        return Err(ValidationError::new("control_characters"));
    }
    Ok(())
}

/// Send inside the request: the answer says whether the mail was handed to the SMTP
/// server. A slow or dead server makes the request slow, bounded by the SMTP timeout.
pub async fn welcome_inline(
    State(state): State<EmailState>,
    AppJson(input): AppJson<WelcomeInput>,
) -> Result<StatusCode, AppError> {
    input.validate()?;
    state
        .mailer
        .send(&input.email, "welcome", json!({ "name": input.name }))
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Check and render now, deliver in the background: the request never waits for SMTP.
/// A bad address is still a `422`, because `build` fails before anything is spawned.
pub async fn welcome(
    State(state): State<EmailState>,
    AppJson(input): AppJson<WelcomeInput>,
) -> Result<StatusCode, AppError> {
    input.validate()?;
    let message = state
        .mailer
        .build(&input.email, "welcome", json!({ "name": input.name }))?;

    let mailer = state.mailer.clone();
    tokio::spawn(async move {
        if let Err(error) = mailer.deliver(message).await {
            tracing::error!(%error, "welcome email was not delivered");
        }
    });
    Ok(StatusCode::ACCEPTED)
}
