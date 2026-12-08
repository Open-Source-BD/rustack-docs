//! Mail settings, read from the environment.

use std::{fmt, time::Duration};

use anyhow::{Context, bail};

#[derive(Clone)]
pub struct MailConfig {
    /// `smtp://localhost:1025` (Mailpit), `smtps://user:pass@smtp.example.com` (TLS from the first byte).
    pub smtp_url: String,
    /// The sender, as `Name <address>` or a bare address.
    pub from: String,
    /// The limit for one whole delivery. `Mailer::deliver` enforces it around the send;
    /// lettre's own timeout covers only the TCP connect.
    pub timeout: Duration,
}

impl MailConfig {
    /// Read `SMTP_URL`, `MAIL_FROM` and `SMTP_TIMEOUT_SECS` (default 10).
    pub fn from_env() -> anyhow::Result<Self> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    /// Like `from_env`, with the variables supplied by `var` (handy in tests).
    pub fn from_lookup(var: impl Fn(&str) -> Option<String>) -> anyhow::Result<Self> {
        let timeout_secs = match var("SMTP_TIMEOUT_SECS") {
            Some(raw) => raw
                .parse::<u64>()
                .context("SMTP_TIMEOUT_SECS must be a whole number of seconds")?,
            None => 10,
        };
        if timeout_secs == 0 {
            bail!("SMTP_TIMEOUT_SECS must be at least 1");
        }
        Ok(Self {
            smtp_url: var("SMTP_URL").context("SMTP_URL must be set")?,
            from: var("MAIL_FROM").context("MAIL_FROM must be set")?,
            timeout: Duration::from_secs(timeout_secs),
        })
    }
}

// The SMTP URL can carry the password (`smtps://user:pass@host`), so it never reaches a log.
impl fmt::Debug for MailConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("MailConfig")
            .field("smtp_url", &"[redacted]")
            .field("from", &self.from)
            .field("timeout", &self.timeout)
            .finish()
    }
}
