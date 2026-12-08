use std::collections::HashMap;

use recipe_file_uploads::{S3Config, StorageConfig};

fn lookup(vars: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
    let map: HashMap<String, String> = vars
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
    move |key| map.get(key).cloned()
}

#[test]
fn local_storage() {
    let cfg = StorageConfig::from_lookup(lookup(&[
        ("STORAGE", "local"),
        ("LOCAL_STORAGE_DIR", "/var/lib/app/uploads"),
    ]))
    .unwrap();
    assert!(
        matches!(cfg, StorageConfig::Local { dir } if dir.to_str() == Some("/var/lib/app/uploads"))
    );
}

#[test]
fn s3_storage_with_endpoint_and_keys() {
    let cfg = StorageConfig::from_lookup(lookup(&[
        ("STORAGE", "s3"),
        ("S3_BUCKET", "uploads"),
        ("S3_ENDPOINT", "http://localhost:8333"),
        ("S3_REGION", "us-east-1"),
        ("AWS_ACCESS_KEY_ID", "key"),
        ("AWS_SECRET_ACCESS_KEY", "secret"),
    ]))
    .unwrap();
    let StorageConfig::S3(s3) = cfg else {
        panic!("expected S3");
    };
    assert_eq!(s3.bucket, "uploads");
    assert_eq!(s3.endpoint.as_deref(), Some("http://localhost:8333"));
    assert_eq!(s3.access_key_id.as_deref(), Some("key"));
    // The secret never shows up in logs.
    let debug = format!("{s3:?}");
    assert!(!debug.contains("secret\""), "{debug}");
    assert!(debug.contains("[redacted]"), "{debug}");
}

#[test]
fn s3_without_keys_uses_the_platform_role() {
    let cfg = StorageConfig::from_lookup(lookup(&[
        ("STORAGE", "s3"),
        ("S3_BUCKET", "uploads"),
        ("S3_REGION", "eu-west-1"),
    ]))
    .unwrap();
    assert!(matches!(
        cfg,
        StorageConfig::S3(S3Config {
            endpoint: None,
            access_key_id: None,
            ..
        })
    ));
}

#[test]
fn missing_or_unknown_settings_are_errors() {
    for vars in [
        vec![],
        vec![("STORAGE", "ftp")],
        vec![("STORAGE", "local")],
        vec![("STORAGE", "s3"), ("S3_REGION", "us-east-1")],
        vec![("STORAGE", "s3"), ("S3_BUCKET", "b")],
        // One key without the other is a typo, not a choice.
        vec![
            ("STORAGE", "s3"),
            ("S3_BUCKET", "b"),
            ("S3_REGION", "r"),
            ("AWS_ACCESS_KEY_ID", "key"),
        ],
    ] {
        assert!(
            StorageConfig::from_lookup(lookup(&vars)).is_err(),
            "{vars:?}"
        );
    }
}
