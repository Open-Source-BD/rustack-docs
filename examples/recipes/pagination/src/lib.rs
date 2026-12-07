//! Pagination, filtering and sorting: offset pages for tables, keyset cursors for feeds.

mod cursor;
mod extract;
pub mod migration;
mod params;
pub mod post;

use axum::{Json, Router, extract::FromRef, routing::get};
use recipes_core::{AppError, AppState};
use sea_orm::{
    ColumnTrait, EntityTrait, ExprTrait, PaginatorTrait, QueryFilter, QueryOrder, QuerySelect,
    sea_query::{Expr, extension::postgres::PgExpr},
};
use serde::Serialize;

use cursor::Cursor;
pub use extract::ValidatedQuery;
use params::contains_pattern;
pub use params::{FeedParams, ListParams};
pub use post::Model as Post;

#[derive(Clone)]
pub struct PaginationState {
    pub app: AppState,
}

impl FromRef<PaginationState> for AppState {
    fn from_ref(state: &PaginationState) -> AppState {
        state.app.clone()
    }
}

#[derive(Serialize)]
pub struct Meta {
    pub page: u64,
    pub per_page: u64,
    pub total: u64,
    pub total_pages: u64,
}

#[derive(Serialize)]
pub struct Page {
    pub data: Vec<Post>,
    pub meta: Meta,
}

#[derive(Serialize)]
pub struct Feed {
    pub data: Vec<Post>,
    pub next_cursor: Option<String>,
}

async fn list_posts(
    axum::extract::State(state): axum::extract::State<PaginationState>,
    ValidatedQuery(params): ValidatedQuery<ListParams>,
) -> Result<Json<Page>, AppError> {
    let db = &state.app.db;

    let mut select = post::Entity::find();
    if let Some(q) = &params.q {
        select = select.filter(Expr::col(post::Column::Title).ilike(contains_pattern(q)));
    }
    if let Some(published) = params.published {
        select = select.filter(post::Column::Published.eq(published));
    }
    if let Some(author_id) = params.author_id {
        select = select.filter(post::Column::AuthorId.eq(author_id));
    }

    // One extra query on every page: the total powers "page 3 of 12".
    let total = select.clone().count(db).await?;

    let (column, order) = params.order();
    let mut select = select.order_by(column, order.clone());
    if !matches!(column, post::Column::Id) {
        // Without a unique tie-breaker, rows with equal sort values can swap
        // places between pages. It follows the main direction so the order
        // matches an index (or its backward scan).
        select = select.order_by(post::Column::Id, order);
    }
    let data = select
        .offset(params.offset())
        .limit(params.per_page)
        .all(db)
        .await?;

    Ok(Json(Page {
        data,
        meta: Meta {
            page: params.page,
            per_page: params.per_page,
            total,
            total_pages: total.div_ceil(params.per_page),
        },
    }))
}

async fn feed(
    axum::extract::State(state): axum::extract::State<PaginationState>,
    ValidatedQuery(params): ValidatedQuery<FeedParams>,
) -> Result<Json<Feed>, AppError> {
    let mut select = post::Entity::find();
    if let Some(raw) = &params.after {
        let after = Cursor::decode(raw)?;
        // Row-value comparison: strictly "older" than the cursor row, ties by id.
        select = select.filter(
            Expr::tuple([
                Expr::col(post::Column::CreatedAt),
                Expr::col(post::Column::Id),
            ])
            .lt(Expr::tuple([
                Expr::value(after.created_at),
                Expr::value(after.id),
            ])),
        );
    }

    // Ask for one row more than the page: its existence says there is a next page.
    let mut data = select
        .order_by_desc(post::Column::CreatedAt)
        .order_by_desc(post::Column::Id)
        .limit(params.limit + 1)
        .all(&state.app.db)
        .await?;

    let next_cursor = if data.len() as u64 > params.limit {
        data.truncate(params.limit as usize);
        data.last()
            .map(|last| {
                Cursor {
                    created_at: last.created_at,
                    id: last.id,
                }
                .encode()
            })
            .transpose()?
    } else {
        None
    };

    Ok(Json(Feed { data, next_cursor }))
}

pub fn router(state: PaginationState) -> Router {
    Router::new()
        .route("/posts", get(list_posts))
        .route("/posts/feed", get(feed))
        .with_state(state)
}
