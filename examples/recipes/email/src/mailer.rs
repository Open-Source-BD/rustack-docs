//! Render a template set into a multipart message and hand it to an SMTP server.

use std::time::Duration;

use anyhow::Context;
use lettre::{
    Address, AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, MultiPart},
};
use minijinja::{
    Environment,
    value::{Serde, Value},
};
use recipes_core::AppError;
use serde::Serialize;
use validator::{ValidationError, ValidationErrors};

use crate::config::MailConfig;

#[derive(Debug, thiserror::Error)]
pub enum MailError {
    #[error("invalid email address")]
    InvalidAddress,
    #[error("template error: {0}")]
    Template(#[from] minijinja::Error),
    #[error("could not build the message: {0}")]
    Message(#[from] lettre::error::Error),
    #[error("smtp error: {0}")]
    Transport(#[from] lettre::transport::smtp::Error),
    #[error("the SMTP server did not answer in time")]
    Timeout,
}

impl From<MailError> for AppError {
    fn from(err: MailError) -> Self {
        match err {
            // The caller's address is the caller's problem: the usual 422 envelope.
            MailError::InvalidAddress => {
                let mut errors = ValidationErrors::new();
                errors.add("email", ValidationError::new("invalid_address"));
                AppError::Validation(errors)
            }
            // Everything else is ours. `AppError::Internal` logs it and sends a generic 500.
            other => AppError::Internal(anyhow::Error::new(other)),
        }
    }
}

pub struct Mailer {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    from: Mailbox,
    timeout: Duration,
    templates: Environment<'static>,
}

impl Mailer {
    pub fn new(config: &MailConfig) -> anyhow::Result<Self> {
        let transport = AsyncSmtpTransport::<Tokio1Executor>::from_url(&config.smtp_url)
            .context("SMTP_URL is not a valid smtp:// or smtps:// URL")?
            .timeout(Some(config.timeout))
            .build();
        let from = config
            .from
            .parse()
            .context("MAIL_FROM is not a valid mailbox")?;

        // `.html` templates are HTML-escaped automatically; `.txt` ones are not.
        let mut templates = Environment::new();
        templates.add_template(
            "welcome.subject.txt",
            include_str!("../templates/welcome.subject.txt"),
        )?;
        templates.add_template("welcome.txt", include_str!("../templates/welcome.txt"))?;
        templates.add_template("welcome.html", include_str!("../templates/welcome.html"))?;

        Ok(Self {
            transport,
            from,
            timeout: config.timeout,
            templates,
        })
    }

    /// Render `<template>.subject.txt`, `<template>.txt` and `<template>.html` into a
    /// `multipart/alternative` message. No network I/O happens here.
    pub fn build(
        &self,
        to: &str,
        template: &str,
        ctx: impl Serialize,
    ) -> Result<Message, MailError> {
        // `Address` rejects CR, LF and other control characters (it does allow RFC 5322
        // quoted local parts such as `"a b"@example.test`), so nothing in `to` can add a header.
        let to: Address = to.parse().map_err(|_| MailError::InvalidAddress)?;

        let ctx = Value::from(Serde(&ctx));
        let render = |suffix: &str| -> Result<String, MailError> {
            let name = format!("{template}.{suffix}");
            Ok(self.templates.get_template(&name)?.render(ctx.clone())?)
        };
        // A subject is one line. Turning every control character into a space means a
        // value that reaches the subject can never start another header.
        let subject: String = render("subject.txt")?
            .chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect();

        Ok(Message::builder()
            .from(self.from.clone())
            .to(Mailbox::new(None, to))
            .subject(subject.trim())
            .multipart(MultiPart::alternative_plain_html(
                render("txt")?,
                render("html")?,
            ))?)
    }

    /// Hand a built message to the SMTP server. Fails within the configured timeout.
    ///
    /// The transport's timeout covers only the TCP connect; the TLS handshake and every
    /// reply wait have no limit in lettre's async client, so this outer timeout bounds
    /// the whole delivery. `Timeout` means the outcome is unknown: the message may still
    /// have been accepted.
    pub async fn deliver(&self, message: Message) -> Result<(), MailError> {
        tokio::time::timeout(self.timeout, self.transport.send(message))
            .await
            .map_err(|_| MailError::Timeout)??;
        Ok(())
    }

    /// Build and deliver in one call.
    pub async fn send(
        &self,
        to: &str,
        template: &str,
        ctx: impl Serialize,
    ) -> Result<(), MailError> {
        self.deliver(self.build(to, template, ctx)?).await
    }
}
