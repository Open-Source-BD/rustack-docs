//! Compiles and runs every SeaORM snippet shown in the docs playground
//! (lib/playground/examples.ts) against the playground schema.
//! Kept in sync with lib/playground/examples.ts (see README). Run: cargo run --example playground
#![allow(dead_code, unused_variables, unused_imports, unused_mut, clippy::all)]

pub mod entities {
    pub mod user {
        use sea_orm::entity::prelude::*;
        #[sea_orm::model]
        #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
        #[sea_orm(table_name = "users")]
        pub struct Model {
            #[sea_orm(primary_key)]
            pub id: i32,
            #[sea_orm(unique)]
            pub email: String,
            pub name: String,
            pub password_hash: String,
            pub created_at: DateTimeWithTimeZone,
            #[sea_orm(has_many)]
            pub posts: HasMany<super::post::Entity>,
        }
        impl ActiveModelBehavior for ActiveModel {}
    }
    pub mod post {
        use sea_orm::entity::prelude::*;
        #[sea_orm::model]
        #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
        #[sea_orm(table_name = "posts")]
        pub struct Model {
            #[sea_orm(primary_key)]
            pub id: i32,
            pub author_id: i32,
            pub title: String,
            #[sea_orm(column_type = "Text")]
            pub body: String,
            pub published: bool,
            pub views: i32,
            pub created_at: DateTimeWithTimeZone,
            #[sea_orm(belongs_to, from = "author_id", to = "id")]
            pub author: BelongsTo<super::user::Entity>,
            #[sea_orm(has_many, via = "post_tag")]
            pub tags: HasMany<super::tag::Entity>,
        }
        impl ActiveModelBehavior for ActiveModel {}
    }
    pub mod tag {
        use sea_orm::entity::prelude::*;
        #[sea_orm::model]
        #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
        #[sea_orm(table_name = "tags")]
        pub struct Model {
            #[sea_orm(primary_key)]
            pub id: i32,
            #[sea_orm(unique)]
            pub name: String,
            #[sea_orm(has_many, via = "post_tag")]
            pub posts: HasMany<super::post::Entity>,
        }
        impl ActiveModelBehavior for ActiveModel {}
    }
    pub mod post_tag {
        use sea_orm::entity::prelude::*;
        #[sea_orm::model]
        #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
        #[sea_orm(table_name = "post_tags")]
        pub struct Model {
            #[sea_orm(primary_key, auto_increment = false)]
            pub post_id: i32,
            #[sea_orm(primary_key, auto_increment = false)]
            pub tag_id: i32,
            #[sea_orm(belongs_to, from = "post_id", to = "id")]
            pub post: BelongsTo<super::post::Entity>,
            #[sea_orm(belongs_to, from = "tag_id", to = "id")]
            pub tag: BelongsTo<super::tag::Entity>,
        }
        impl ActiveModelBehavior for ActiveModel {}
    }
}

use entities::{post, post_tag, tag, user};
use sea_orm::{
    prelude::*, raw_sql, sea_query::Expr, ActiveValue::Set, Condition, CursorTrait, Database,
    DatabaseConnection, DbErr, DerivePartialModel, EntityLoaderTrait, ExprTrait, FromQueryResult,
    PaginatorTrait, QueryFilter, QueryOrder, QuerySelect, SqlErr, TransactionTrait,
};
use sea_orm_migration::{prelude::{Index, DeriveIden, SchemaManager}};

#[derive(DeriveIden)]
enum Posts { Table, Views }

async fn ex_all_users(db: &DatabaseConnection) -> Result<(), DbErr> {
let users: Vec<user::Model> = user::Entity::find()
    .order_by_asc(user::COLUMN.id)
    .all(db)
    .await?;
    Ok(())
}

async fn ex_published_posts(db: &DatabaseConnection) -> Result<(), DbErr> {
let posts: Vec<post::Model> = post::Entity::find()
    .filter(post::COLUMN.published.eq(true))
    .order_by_desc(post::COLUMN.created_at)
    .limit(10)
    .all(db)
    .await?;
    Ok(())
}

async fn ex_find_by_id(db: &DatabaseConnection) -> Result<(), DbErr> {
let post: Option<post::Model> = post::Entity::find_by_id(5).one(db).await?;
let post = post.ok_or(DbErr::RecordNotFound("post 5".into()))?;
    Ok(())
}

async fn ex_search(db: &DatabaseConnection) -> Result<(), DbErr> {
let q = "rust";
let posts = post::Entity::find()
    .filter(post::COLUMN.title.ilike(format!("%{q}%"))) // sent as a bound parameter
    .order_by_asc(post::COLUMN.id)
    .all(db)
    .await?;
    Ok(())
}

async fn ex_conditions(db: &DatabaseConnection) -> Result<(), DbErr> {
let posts = post::Entity::find()
    .filter(post::COLUMN.author_id.is_in([1, 2, 3]))
    .filter(
        Condition::any()
            .add(post::COLUMN.views.between(1000, 2000))
            .add(post::COLUMN.title.ilike("draft%")),
    )
    .order_by_desc(post::COLUMN.views)
    .all(db)
    .await?;
    Ok(())
}

async fn ex_pagination(db: &DatabaseConnection) -> Result<(), DbErr> {
let paginator = post::Entity::find()
    .filter(post::COLUMN.published.eq(true))
    .order_by_desc(post::COLUMN.created_at)
    .paginate(db, 5);

let page = paginator.fetch_page(1).await?; // 0-based: second page
let counts = paginator.num_items_and_pages().await?;
println!("{} items, {} pages", counts.number_of_items, counts.number_of_pages);
    Ok(())
}

async fn ex_posts_with_author(db: &DatabaseConnection) -> Result<(), DbErr> {
let rows: Vec<(post::Model, Option<user::Model>)> = post::Entity::find()
    .find_also_related(user::Entity)
    .filter(post::COLUMN.published.eq(true))
    .order_by_asc(post::COLUMN.id)
    .limit(10)
    .all(db)
    .await?;
    Ok(())
}

async fn ex_users_with_posts(db: &DatabaseConnection) -> Result<(), DbErr> {
let users = user::Entity::load()
    .with(post::Entity)
    .order_by_asc(user::COLUMN.id)
    .all(db)
    .await?;

for u in &users {
    println!("{} wrote {} posts", u.name, u.posts.len());
}
    Ok(())
}

async fn ex_posts_with_tags(db: &DatabaseConnection) -> Result<(), DbErr> {
// Rows are grouped per post: Vec<(post, Vec<tag>)>
let rows: Vec<(post::Model, Vec<tag::Model>)> = post::Entity::find()
    .find_with_related(tag::Entity)
    .order_by_asc(post::COLUMN.id)
    .all(db)
    .await?;
    Ok(())
}

async fn ex_authors_with_published(db: &DatabaseConnection) -> Result<(), DbErr> {
let authors = user::Entity::find()
    .inner_join(post::Entity)
    .filter(post::COLUMN.published.eq(true))
    .distinct()
    .order_by_asc(user::COLUMN.id)
    .all(db)
    .await?;
    Ok(())
}

async fn ex_users_without_posts(db: &DatabaseConnection) -> Result<(), DbErr> {
let lurkers = user::Entity::find()
    .left_join(post::Entity)
    .filter(post::COLUMN.id.is_null())
    .order_by_asc(user::COLUMN.id)
    .all(db)
    .await?;
    Ok(())
}

async fn ex_posts_per_author(db: &DatabaseConnection) -> Result<(), DbErr> {
#[derive(Debug, FromQueryResult)]
struct AuthorStats {
    name: String,
    posts: i64,
    total_views: Option<i64>, // SUM over no rows is NULL
}

let stats: Vec<AuthorStats> = user::Entity::find()
    .select_only()
    .column(user::Column::Name)
    .column_as(post::COLUMN.id.count(), "posts")
    .column_as(post::COLUMN.views.sum(), "total_views")
    .left_join(post::Entity)
    .group_by(user::Column::Id)
    .group_by(user::Column::Name)
    .into_model::<AuthorStats>()
    .all(db)
    .await?;
    Ok(())
}

async fn ex_posts_per_tag(db: &DatabaseConnection) -> Result<(), DbErr> {
let rows: Vec<(String, i64)> = post_tag::Entity::find()
    .select_only()
    .column(tag::Column::Name)
    .column_as(post_tag::COLUMN.post_id.count(), "posts")
    .inner_join(tag::Entity)
    .group_by(tag::Column::Name)
    .order_by_desc(post_tag::COLUMN.post_id.count())
    .into_tuple()
    .all(db)
    .await?;
    Ok(())
}

async fn ex_monthly(db: &DatabaseConnection) -> Result<(), DbErr> {
#[derive(Debug, FromQueryResult)]
struct Monthly {
    month: String,
    posts: i64,
    views: i64,
}

let rows = Monthly::find_by_statement(raw_sql!(
    Postgres,
    r#"SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
              count(*) AS posts, sum(views) AS views
       FROM posts WHERE published GROUP BY 1 ORDER BY 1"#
))
.all(db)
.await?;
    Ok(())
}

async fn ex_cursor(db: &DatabaseConnection) -> Result<(), DbErr> {
let next_page = post::Entity::find()
    .cursor_by(post::Column::Id)
    .after(10)
    .first(5)
    .all(db)
    .await?;
// Send the last id back to the client as next_cursor.
    Ok(())
}

async fn ex_partial(db: &DatabaseConnection) -> Result<(), DbErr> {
#[derive(Debug, DerivePartialModel)]
#[sea_orm(entity = "post::Entity")]
struct PostCard {
    id: i32,
    title: String,
}

let cards: Vec<PostCard> = post::Entity::find()
    .filter(post::COLUMN.published.eq(true))
    .order_by_desc(post::COLUMN.views)
    .limit(5)
    .into_partial_model()
    .all(db)
    .await?;
    Ok(())
}

async fn ex_top_post_per_author(db: &DatabaseConnection) -> Result<(), DbErr> {
let top: Vec<post::Model> = post::Entity::find()
    .from_raw_sql(raw_sql!(
        Postgres,
        r#"SELECT DISTINCT ON (author_id) *
           FROM posts WHERE published
           ORDER BY author_id, views DESC"#
    ))
    .all(db)
    .await?;
    Ok(())
}

async fn ex_insert(db: &DatabaseConnection) -> Result<(), DbErr> {
let post = post::ActiveModel {
    author_id: Set(1),
    title: Set("Hello from the playground".into()),
    body: Set("It works!".into()),
    published: Set(true),
    ..Default::default() // id, views, created_at: database defaults
}
.insert(db) // INSERT … RETURNING *
.await?;
    Ok(())
}

async fn ex_update_views(db: &DatabaseConnection) -> Result<(), DbErr> {
let res = post::Entity::update_many()
    .col_expr(post::COLUMN.views, Expr::col(post::COLUMN.views).add(1))
    .filter(post::COLUMN.id.eq(1))
    .exec(db)
    .await?;
assert_eq!(res.rows_affected, 1);
    Ok(())
}

async fn ex_upsert(db: &DatabaseConnection) -> Result<(), DbErr> {
let tag = tag::ActiveModel {
    name: Set("webassembly".into()),
    ..Default::default()
};
// TryInsertResult::Conflicted when the name already exists
let result = tag::Entity::insert(tag)
    .on_conflict_do_nothing_on([tag::Column::Name])
    .exec(db)
    .await?;
    Ok(())
}

async fn ex_unique_violation(db: &DatabaseConnection) -> Result<(), DbErr> {
let result = user::ActiveModel {
    email: Set("ayesha@example.com".into()),
    name: Set("Another Ayesha".into()),
    password_hash: Set("x".into()),
    ..Default::default()
}
.insert(db)
.await;

match result {
    Err(e) if matches!(e.sql_err(), Some(SqlErr::UniqueConstraintViolation(_))) => {
        println!("email taken → 409");
    }
    other => {
        other?;
    }
}
    Ok(())
}

async fn ex_transaction(db: &DatabaseConnection) -> Result<(), DbErr> {
let txn = db.begin().await?;

post::Entity::update_many()
    .col_expr(post::COLUMN.author_id, Expr::value(2))
    .filter(post::COLUMN.author_id.eq(7))
    .exec(&txn)
    .await?;
user::Entity::delete_by_id(7).exec(&txn).await?;

txn.commit().await?; // returning early with ? would roll back
    Ok(())
}

async fn ex_cascade(db: &DatabaseConnection) -> Result<(), DbErr> {
let res = user::Entity::delete_by_id(4).exec(db).await?;
assert_eq!(res.rows_affected, 1);

let left = post::Entity::find()
    .filter(post::COLUMN.author_id.eq(4))
    .count(db)
    .await?; // 0: the foreign key cascaded
    Ok(())
}

async fn ex_explain_index(manager: &SchemaManager<'_>) -> Result<(), DbErr> {
// Indexes belong in a migration (sea-orm-migration):
manager
    .create_index(
        Index::create()
            .name("idx_posts_views")
            .table(Posts::Table)
            .col(Posts::Views)
            .to_owned(),
    )
    .await?;
    Ok(())
}

async fn ex_schema(db: &DatabaseConnection) -> Result<(), DbErr> {
// Not an ORM job. Run catalog queries with raw SQL when you need them:
#[derive(Debug, FromQueryResult)]
struct IndexInfo {
    tablename: String,
    indexname: String,
    indexdef: String,
}

let indexes = IndexInfo::find_by_statement(raw_sql!(
    Postgres,
    r#"SELECT tablename::text, indexname::text, indexdef
       FROM pg_indexes WHERE schemaname = 'public'
       ORDER BY tablename, indexname"#
))
.all(db)
.await?;
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), DbErr> {
    let url = std::env::var("PLAYGROUND_DATABASE_URL").unwrap_or_else(|_| "postgres://postgres:postgres@localhost:5432/playground".into());
    let db = Database::connect(&url).await?;
    ex_all_users(&db).await?; println!("ok all_users");
    ex_published_posts(&db).await?; println!("ok published_posts");
    ex_find_by_id(&db).await?; println!("ok find_by_id");
    ex_search(&db).await?; println!("ok search");
    ex_conditions(&db).await?; println!("ok conditions");
    ex_pagination(&db).await?; println!("ok pagination");
    ex_posts_with_author(&db).await?; println!("ok posts_with_author");
    ex_users_with_posts(&db).await?; println!("ok users_with_posts");
    ex_posts_with_tags(&db).await?; println!("ok posts_with_tags");
    ex_authors_with_published(&db).await?; println!("ok authors_with_published");
    ex_users_without_posts(&db).await?; println!("ok users_without_posts");
    ex_posts_per_author(&db).await?; println!("ok posts_per_author");
    ex_posts_per_tag(&db).await?; println!("ok posts_per_tag");
    ex_monthly(&db).await?; println!("ok monthly");
    ex_cursor(&db).await?; println!("ok cursor");
    ex_partial(&db).await?; println!("ok partial");
    ex_top_post_per_author(&db).await?; println!("ok top_post_per_author");
    ex_insert(&db).await?; println!("ok insert");
    ex_update_views(&db).await?; println!("ok update_views");
    ex_upsert(&db).await?; println!("ok upsert");
    ex_unique_violation(&db).await?; println!("ok unique_violation");
    ex_transaction(&db).await?; println!("ok transaction");
    ex_cascade(&db).await?; println!("ok cascade");
    ex_schema(&db).await?; println!("ok schema");
    let manager = SchemaManager::new(&db);
    ex_explain_index(&manager).await?; println!("ok explain_index");
    Ok(())
}
