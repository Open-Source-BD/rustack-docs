//! Query parameters for the list and the feed, with their rules.

use sea_orm::Order;
use serde::Deserialize;
use validator::{Validate, ValidationError};

use crate::post::Column;

fn default_page() -> u64 {
    1
}

fn default_per_page() -> u64 {
    20
}

fn default_sort() -> String {
    "-created_at".to_string()
}

/// Sortable columns. Anything not listed here is rejected, never interpolated.
fn sort_column(name: &str) -> Option<Column> {
    match name {
        "id" => Some(Column::Id),
        "title" => Some(Column::Title),
        "created_at" => Some(Column::CreatedAt),
        _ => None,
    }
}

fn parse_sort(sort: &str) -> Option<(Column, Order)> {
    let (name, order) = match sort.strip_prefix('-') {
        Some(rest) => (rest, Order::Desc),
        None => (sort, Order::Asc),
    };
    sort_column(name).map(|column| (column, order))
}

fn allowed_sort(sort: &str) -> Result<(), ValidationError> {
    parse_sort(sort).map(|_| ()).ok_or_else(|| {
        ValidationError::new("sort")
            .with_message("sort must be id, title or created_at, optionally prefixed with -".into())
    })
}

#[derive(Debug, Deserialize, Validate)]
pub struct ListParams {
    #[serde(default = "default_page")]
    #[validate(range(min = 1))]
    pub page: u64,

    #[serde(default = "default_per_page")]
    #[validate(range(min = 1, max = 100))]
    pub per_page: u64,

    #[serde(default = "default_sort")]
    #[validate(custom(function = "allowed_sort"))]
    pub sort: String,

    #[validate(length(max = 100))]
    pub q: Option<String>,

    pub published: Option<bool>,
    pub author_id: Option<i32>,
}

impl ListParams {
    /// The column and direction to order by. `validate` has already run, so the
    /// fallback is only a safe default.
    pub fn order(&self) -> (Column, Order) {
        parse_sort(&self.sort).unwrap_or((Column::CreatedAt, Order::Desc))
    }

    /// `OFFSET` for the requested page, clamped so a huge `page` cannot overflow.
    pub fn offset(&self) -> u64 {
        self.page
            .saturating_sub(1)
            .saturating_mul(self.per_page)
            .min(i64::MAX as u64)
    }
}

/// A `LIKE` pattern that matches `q` as a literal substring.
///
/// `\` is escaped first so the backslashes added for `%` and `_` are not escaped twice.
/// Backslash is Postgres's default `LIKE` escape character.
pub fn contains_pattern(q: &str) -> String {
    let escaped = q
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

fn default_limit() -> u64 {
    20
}

#[derive(Debug, Deserialize, Validate)]
pub struct FeedParams {
    #[serde(default = "default_limit")]
    #[validate(range(min = 1, max = 100))]
    pub limit: u64,

    pub after: Option<String>,
}
