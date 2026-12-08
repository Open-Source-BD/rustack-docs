use recipe_file_uploads::{content_disposition, original_name, with_extension};

#[test]
fn original_name_keeps_only_the_last_path_segment() {
    assert_eq!(original_name("../../etc/passwd.png"), "passwd.png");
    assert_eq!(original_name("C:\\Users\\me\\cat.png"), "cat.png");
    assert_eq!(original_name("/abs/path/"), "upload");
    assert_eq!(original_name(".."), "upload");
    assert_eq!(original_name(""), "upload");
}

#[test]
fn original_name_strips_control_characters_and_is_capped() {
    assert_eq!(original_name("a\r\nb\u{0}c\u{7f}.png"), "abc.png");
    let long = format!("{}.png", "é".repeat(300));
    let name = original_name(&long);
    assert_eq!(name.chars().count(), 255);
    assert!(name.chars().all(|c| c == 'é'));
}

#[test]
fn original_name_strips_invisible_formatting_characters() {
    // U+202E (right-to-left override) would display this as "invexe.png".
    assert_eq!(original_name("inv\u{202E}gnp.exe"), "invgnp.exe");
    assert_eq!(original_name("a\u{200B}b\u{FEFF}.png"), "ab.png");
}

#[test]
fn with_extension_uses_the_detected_type() {
    assert_eq!(with_extension("x.html", "png"), "x.png");
    assert_eq!(
        with_extension("report.final.pdf", "pdf"),
        "report.final.pdf"
    );
    assert_eq!(with_extension("noext", "png"), "noext.png");
    assert_eq!(with_extension(".hidden", "png"), ".hidden.png");
}

#[test]
fn content_disposition_is_one_safe_header_value() {
    let value = content_disposition("a\"b\\c\r\nSet-Cookie: x=1.png");
    let text = value.to_str().unwrap();
    assert_eq!(
        text,
        "attachment; filename=\"a_b_c__Set-Cookie: x=1.png\"; \
         filename*=UTF-8''a%22b%5Cc%0D%0ASet-Cookie%3A%20x%3D1.png"
    );
    assert!(!text.contains(['\r', '\n']));
}

#[test]
fn content_disposition_encodes_non_ascii() {
    let value = content_disposition("отчёт.pdf");
    assert_eq!(
        value.to_str().unwrap(),
        "attachment; filename=\"_____.pdf\"; \
         filename*=UTF-8''%D0%BE%D1%82%D1%87%D1%91%D1%82.pdf"
    );
}
