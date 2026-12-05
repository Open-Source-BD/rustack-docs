//! Compiles every SeaORM snippet used in the guides.
#![allow(dead_code, unused)]
use std::time::Duration;

use sea_orm::{
    entity::prelude::*, sea_query::{Expr, OnConflict, LockType}, ActiveValue::{NotSet, Set, Unchanged}, Condition, ConnectOptions, Database,
    DatabaseConnection, DbBackend, DbErr, EntityLoaderTrait, FromQueryResult, IntoActiveModel, JoinType, ModelTrait, Order,
    PaginatorTrait, QueryFilter, QueryOrder, QuerySelect, QueryTrait, Statement, TransactionTrait, TransactionError,
    raw_sql, DerivePartialModel, CursorTrait, ExprTrait,
};
use futures_util::TryStreamExt;

pub mod tag {
    use sea_orm::entity::prelude::*;
    use sea_orm::ActiveValue::{self, Set};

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

    #[async_trait::async_trait]
    impl ActiveModelBehavior for ActiveModel {
        async fn before_save<C>(mut self, _db: &C, _insert: bool) -> Result<Self, DbErr>
        where
            C: ConnectionTrait,
        {
            if let ActiveValue::Set(name) = &self.name {
                self.name = Set(name.trim().to_lowercase());
            }
            Ok(self)
        }
    }
}

pub mod post_tag {
    use sea_orm::entity::prelude::*;

    #[sea_orm::model]
    #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
    #[sea_orm(table_name = "post_tag")]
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

pub mod post {
    use sea_orm::entity::prelude::*;

    #[derive(Clone, Debug, PartialEq, Eq, EnumIter, DeriveActiveEnum, serde::Serialize, serde::Deserialize)]
    #[sea_orm(rs_type = "String", db_type = "String(StringLen::N(16))")]
    #[serde(rename_all = "lowercase")]
    pub enum Status {
        #[sea_orm(string_value = "draft")]
        Draft,
        #[sea_orm(string_value = "published")]
        Published,
        #[sea_orm(string_value = "archived")]
        Archived,
    }

    #[sea_orm::model]
    #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
    #[sea_orm(table_name = "articles")]
    pub struct Model {
        #[sea_orm(primary_key)]
        pub id: i32,
        pub title: String,
        pub status: Status,
        pub views: i64,
        #[sea_orm(nullable)]
        pub summary: Option<String>,
        pub metadata: Json,
        pub created_at: DateTimeWithTimeZone,
        #[sea_orm(has_many, via = "post_tag")]
        pub tags: HasMany<super::tag::Entity>,
    }

    impl ActiveModelBehavior for ActiveModel {}
}

#[derive(Debug, DerivePartialModel)]
#[sea_orm(entity = "post::Entity")]
struct PostCard {
    id: i32,
    title: String,
}

#[derive(Debug, FromQueryResult)]
struct StatusCount {
    status: String,
    total: i64,
}

async fn connect() -> Result<DatabaseConnection, DbErr> {
    let mut opt = ConnectOptions::new("postgres://postgres:postgres@localhost:5432/blog");
    opt.max_connections(20)
        .min_connections(2)
        .connect_timeout(Duration::from_secs(5))
        .acquire_timeout(Duration::from_secs(5))
        .idle_timeout(Duration::from_secs(600))
        .max_lifetime(Duration::from_secs(1800))
        .sqlx_logging(true)
        .sqlx_logging_level(tracing::log::LevelFilter::Debug);
    Database::connect(opt).await
}

async fn crud(db: &DatabaseConnection) -> Result<(), DbErr> {
    use post::Status;
    // insert
    let a = post::ActiveModel {
        title: Set("Hello".into()),
        status: Set(Status::Draft),
        views: Set(0),
        metadata: Set(serde_json::json!({"lang":"en"})),
        ..Default::default()
    };
    let saved: post::Model = a.insert(db).await?;

    // insert many
    let rows = ["A", "B"].map(|t| post::ActiveModel {
        title: Set(t.into()),
        status: Set(Status::Draft),
        views: Set(0),
        metadata: Set(serde_json::json!({})),
        ..Default::default()
    });
    post::Entity::insert_many(rows).exec(db).await?;

    // upsert on tag name
    let t = tag::ActiveModel { name: Set("rust".into()), ..Default::default() };
    // ON CONFLICT (name) DO NOTHING; returns TryInsertResult instead of failing
    let r = tag::Entity::insert(t)
        .on_conflict_do_nothing_on([tag::Column::Name])
        .exec(db)
        .await?;
    // upsert: ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
    let t2 = tag::ActiveModel { name: Set("rust".into()), ..Default::default() };
    tag::Entity::insert(t2)
        .on_conflict(OnConflict::column(tag::Column::Name).update_column(tag::Column::Name).to_owned())
        .exec(db)
        .await?;

    // find variants
    let all: Vec<post::Model> = post::Entity::find().all(db).await?;
    let one: Option<post::Model> = post::Entity::find_by_id(1).one(db).await?;
    let drafts = post::Entity::find()
        .filter(post::COLUMN.status.eq(Status::Draft))
        .filter(post::COLUMN.views.gte(100))
        .order_by_desc(post::COLUMN.created_at)
        .limit(10)
        .offset(20)
        .all(db)
        .await?;
    let either = post::Entity::find()
        .filter(
            Condition::any()
                .add(post::COLUMN.title.starts_with("Rust"))
                .add(post::COLUMN.summary.is_null()),
        )
        .all(db)
        .await?;
    let ops = post::Entity::find()
        .filter(post::COLUMN.title.ne("x"))
        .filter(post::COLUMN.views.between(1, 10))
        .filter(post::COLUMN.id.is_not_in([4, 5]))
        .filter(post::COLUMN.title.ends_with("st"))
        .filter(post::COLUMN.title.contains("rust"))
        .filter(Condition::all().add(post::COLUMN.views.lt(5)).add(post::COLUMN.views.lte(5)))
        .all(db)
        .await?;
    let in_list = post::Entity::find().filter(post::COLUMN.id.is_in([1, 2, 3])).all(db).await?;
    let n: u64 = post::Entity::find().filter(post::COLUMN.status.eq(Status::Published)).count(db).await?;
    println!("sql: {}", post::Entity::find().filter(post::COLUMN.views.gt(10)).build(DbBackend::Postgres));

    // update one
    let mut am = saved.clone().into_active_model();
    am.status = Set(Status::Published);
    let updated: post::Model = am.update(db).await?;

    // update many
    let res = post::Entity::update_many()
        .col_expr(post::COLUMN.views, Expr::col(post::COLUMN.views).add(1))
        .filter(post::COLUMN.id.eq(updated.id))
        .exec(db)
        .await?;
    println!("rows_affected {}", res.rows_affected);

    // delete
    let r = post::Entity::delete_by_id(updated.id).exec(db).await?;
    post::Entity::delete_many().filter(post::COLUMN.title.is_in(["A", "B"])).exec(db).await?;
    Ok(())
}

async fn relations(db: &DatabaseConnection) -> Result<(), DbErr> {
    use blog_api::entities::{post as bpost, user};
    // lazy
    let u = user::Entity::find_by_id(1).one(db).await?.unwrap();
    let posts: Vec<bpost::Model> = u.find_related(bpost::Entity).all(db).await?;
    // eager 1-1 / N-1
    let pairs: Vec<(bpost::Model, Option<user::Model>)> = bpost::Entity::find().find_also_related(user::Entity).all(db).await?;
    // eager 1-N
    let grouped: Vec<(user::Model, Vec<bpost::Model>)> = user::Entity::find().find_with_related(bpost::Entity).all(db).await?;
    // loader
    let users = user::Entity::find().all(db).await?;
    let loaded = user::Entity::load().with(bpost::Entity).all(db).await?;
    for u in &loaded {
        println!("{} wrote {}", u.name, u.posts.len());
    }
    let one = user::Entity::load().filter_by_id(1).with(bpost::Entity).one(db).await?;
    // nested insert: user + 2 posts in one call
    let bob = user::ActiveModel::builder()
        .set_email("bob@example.com")
        .set_name("Bob")
        .set_password_hash("x")
        .add_post(bpost::ActiveModel::builder().set_title("One").set_body("…").set_published(true))
        .add_post(bpost::ActiveModel::builder().set_title("Two").set_body("…").set_published(false))
        .save(db)
        .await?;
    // m-n nested
    let art = post::ActiveModel::builder()
        .set_title("Tagged")
        .set_status(post::Status::Draft)
        .set_views(0)
        .set_metadata(serde_json::json!({}))
        .add_tag(tag::ActiveModel::builder().set_name("sea-orm"))
        .save(db)
        .await?;
    let with_tags = post::Entity::load().filter_by_id(art.id.unwrap()).with(tag::Entity).one(db).await?.unwrap();
    println!("tags: {:?}", with_tags.tags.iter().map(|t| t.name.clone()).collect::<Vec<_>>());
    let tagged: Vec<(post::Model, Vec<tag::Model>)> = post::Entity::find().find_with_related(tag::Entity).all(db).await?;
    // cleanup
    user::Entity::delete_by_id(bob.id.unwrap()).exec(db).await?;
    // join + filter on related
    let authors_with_published = user::Entity::find()
        .inner_join(bpost::Entity)
        .filter(bpost::COLUMN.published.eq(true))
        .distinct()
        .all(db)
        .await?;
    Ok(())
}

async fn advanced(db: &DatabaseConnection) -> Result<(), DbErr> {
    // partial model
    let cards: Vec<PostCard> = post::Entity::find().into_partial_model().all(db).await?;
    // tuple
    let ids_titles: Vec<(i32, String)> = post::Entity::find()
        .select_only()
        .column(post::Column::Id)
        .column(post::Column::Title)
        .into_tuple()
        .all(db)
        .await?;
    // aggregate
    let counts: Vec<StatusCount> = post::Entity::find()
        .select_only()
        .column(post::Column::Status)
        .column_as(post::COLUMN.id.count(), "total")
        .group_by(post::Column::Status)
        .into_model::<StatusCount>()
        .all(db)
        .await?;
    // cursor pagination
    let page = post::Entity::find()
        .cursor_by(post::Column::Id)
        .after(100)
        .first(20)
        .all(db)
        .await?;
    // stream
    let mut stream = post::Entity::find().stream(db).await?;
    while let Some(row) = stream.try_next().await? {
        let _ = row.id;
    }
    // transaction: begin/commit
    let txn = db.begin().await?;
    let p = post::Entity::find_by_id(1).lock_exclusive().one(&txn).await?;
    txn.commit().await?;
    // transaction: closure
    let res: Result<i32, TransactionError<DbErr>> = db
        .transaction::<_, i32, DbErr>(|txn| {
            Box::pin(async move {
                let t = tag::ActiveModel { name: Set("x".into()), ..Default::default() }.insert(txn).await?;
                Ok(t.id)
            })
        })
        .await;
    // raw
    let min_views = 10;
    let raw: Vec<post::Model> = post::Entity::find()
        .from_raw_sql(raw_sql!(Postgres, r#"SELECT * FROM "articles" WHERE "views" > {min_views}"#))
        .all(db)
        .await?;
    let stmt = Statement::from_sql_and_values(DbBackend::Postgres, r#"SELECT COUNT(*) AS total FROM "articles" WHERE "views" > $1"#, [10i64.into()]);
    #[derive(FromQueryResult)]
    struct Total { total: i64 }
    let t = Total::find_by_statement(stmt).one(db).await?;
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), DbErr> {
    let db = connect().await?;
    crud(&db).await?;
    relations(&db).await?;
    advanced(&db).await?;
    println!("ALL OK");
    Ok(())
}
