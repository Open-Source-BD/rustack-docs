#![allow(dead_code)]
//! Doc snippets compiled against the real crates, so the docs never drift.
use blog_api::entities::{post, user};
use sea_orm::{
    ActiveModelTrait, ActiveValue::Set, Database, DatabaseConnection, DbErr, DerivePartialModel,
    EntityLoaderTrait, EntityTrait, QueryFilter, QuerySelect, TransactionTrait, raw_sql,
};

#[derive(Debug, DerivePartialModel)]
#[sea_orm(entity = "post::Entity")]
struct PostTitle {
    id: i32,
    title: String,
}

async fn transfer_posts(db: &DatabaseConnection, from: i32, to: i32) -> Result<(), DbErr> {
    let txn = db.begin().await?;
    post::Entity::update_many()
        .col_expr(post::COLUMN.author_id, sea_orm::sea_query::Expr::value(to))
        .filter(post::COLUMN.author_id.eq(from))
        .exec(&txn)
        .await?;
    txn.commit().await?; // dropped without commit => rolled back
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), DbErr> {
    let db = Database::connect("postgres://postgres:postgres@localhost:5432/blog").await?;

    // Entity loader: user + posts without N+1
    let u = user::Entity::load()
        .filter_by_id(1)
        .with(post::Entity)
        .one(&db)
        .await?;
    if let Some(u) = &u {
        println!("loader: {} has {} posts", u.name, u.posts.len());
    }

    // Eager 1-N with find_with_related
    let rows: Vec<(user::Model, Vec<post::Model>)> = user::Entity::find()
        .find_with_related(post::Entity)
        .all(&db)
        .await?;
    println!("find_with_related: {} users", rows.len());

    // Partial model: SELECT id, title only
    let titles: Vec<PostTitle> = post::Entity::find()
        .select_only()
        .into_partial_model()
        .all(&db)
        .await?;
    println!("partial: {titles:?}");

    // Raw SQL, safely parameterized
    let min_id = 0;
    let raw: Vec<post::Model> = post::Entity::find()
        .from_raw_sql(raw_sql!(
            Postgres,
            r#"SELECT * FROM "posts" WHERE "id" > {min_id} ORDER BY "id""#
        ))
        .all(&db)
        .await?;
    println!("raw: {} posts", raw.len());

    // Builder API (2.0)
    let p = post::ActiveModel::builder()
        .set_author_id(1)
        .set_title("Built with builder")
        .set_body("…")
        .set_published(false)
        .insert(&db)
        .await?;
    println!("builder inserted {}", p.id);

    // save() = insert (PK NotSet) or update (PK set)
    let mut am = post::ActiveModel {
        author_id: Set(1),
        title: Set("Draft".into()),
        body: Set("…".into()),
        ..Default::default()
    }
    .save(&db)
    .await?;
    am.title = Set("Renamed".into());
    let saved = am.save(&db).await?;
    println!("saved {:?}", saved.title);

    transfer_posts(&db, 1, 1).await?;
    post::Entity::delete_by_id(saved.id.unwrap())
        .exec(&db)
        .await?;
    Ok(())
}
