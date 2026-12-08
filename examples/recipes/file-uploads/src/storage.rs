//! Where uploaded bytes live: a local directory or an S3-compatible bucket.

use std::{fmt, path::PathBuf, sync::Arc};

use anyhow::{Context, bail};
use object_store::{
    ObjectStore,
    aws::{AmazonS3, AmazonS3Builder},
    local::LocalFileSystem,
    signer::Signer,
};

pub enum StorageConfig {
    /// Files in a directory on this machine. Fine for development and a single server.
    Local { dir: PathBuf },
    /// An S3 bucket, or any S3-compatible service (MinIO, SeaweedFS, R2) via `endpoint`.
    S3(S3Config),
}

pub struct S3Config {
    pub bucket: String,
    /// Only for self-hosted or non-AWS services; `None` means AWS itself.
    pub endpoint: Option<String>,
    pub region: String,
    /// `None` for both keys: no static keys, use the role the platform provides.
    pub access_key_id: Option<String>,
    pub secret_access_key: Option<String>,
}

impl fmt::Debug for S3Config {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("S3Config")
            .field("bucket", &self.bucket)
            .field("endpoint", &self.endpoint)
            .field("region", &self.region)
            .field("access_key_id", &self.access_key_id)
            .field(
                "secret_access_key",
                &self.secret_access_key.as_ref().map(|_| "[redacted]"),
            )
            .finish()
    }
}

impl StorageConfig {
    /// Read `STORAGE=local|s3` and the settings that storage needs.
    pub fn from_env() -> anyhow::Result<Self> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    /// Like `from_env`, with the variables supplied by `var` (handy in tests).
    pub fn from_lookup(var: impl Fn(&str) -> Option<String>) -> anyhow::Result<Self> {
        let required = |key: &str| var(key).with_context(|| format!("{key} must be set"));
        match var("STORAGE").as_deref() {
            Some("local") => Ok(Self::Local {
                dir: required("LOCAL_STORAGE_DIR")?.into(),
            }),
            Some("s3") => {
                let access_key_id = var("AWS_ACCESS_KEY_ID");
                let secret_access_key = var("AWS_SECRET_ACCESS_KEY");
                if access_key_id.is_some() != secret_access_key.is_some() {
                    bail!("set both AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY, or neither");
                }
                Ok(Self::S3(S3Config {
                    bucket: required("S3_BUCKET")?,
                    endpoint: var("S3_ENDPOINT"),
                    region: required("S3_REGION")?,
                    access_key_id,
                    secret_access_key,
                }))
            }
            other => bail!("STORAGE must be `local` or `s3`, got {other:?}"),
        }
    }
}

/// The store, plus a signer for presigned URLs when the backend has one (S3 does,
/// a local directory does not).
pub struct Storage {
    pub store: Arc<dyn ObjectStore>,
    pub signer: Option<Arc<dyn Signer>>,
}

pub fn build_store(cfg: &StorageConfig) -> anyhow::Result<Storage> {
    match cfg {
        StorageConfig::Local { dir } => {
            std::fs::create_dir_all(dir)
                .with_context(|| format!("create storage directory {}", dir.display()))?;
            let store = LocalFileSystem::new_with_prefix(dir)?;
            Ok(Storage {
                store: Arc::new(store),
                signer: None,
            })
        }
        StorageConfig::S3(s3) => {
            let store = Arc::new(s3_store(s3)?);
            Ok(Storage {
                store: store.clone(),
                signer: Some(store),
            })
        }
    }
}

pub fn s3_store(cfg: &S3Config) -> anyhow::Result<AmazonS3> {
    // `from_env` picks up a role from the platform (EKS web identity, ECS task role,
    // EC2 instance role) for when no keys are set; the settings below override it.
    let mut builder = AmazonS3Builder::from_env()
        .with_bucket_name(&cfg.bucket)
        .with_region(&cfg.region);
    if let Some(endpoint) = &cfg.endpoint {
        // Plain HTTP only when the endpoint itself says so (a local SeaweedFS or MinIO).
        builder = builder
            .with_endpoint(endpoint)
            .with_allow_http(endpoint.starts_with("http://"));
    }
    if let (Some(key), Some(secret)) = (&cfg.access_key_id, &cfg.secret_access_key) {
        builder = builder
            .with_access_key_id(key)
            .with_secret_access_key(secret);
    }
    builder.build().context("configure S3 storage")
}
