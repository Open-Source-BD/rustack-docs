/**
 * Playground examples. Each one pairs runnable PostgreSQL with the equivalent
 * SeaORM 2.0 code. The SQL is checked against PostgreSQL 16 and PGlite
 * (PostgreSQL 19); the Rust is compiled against sea-orm 2.0 in
 * examples/blog-api/examples/playground.rs.
 */

export type Category = "basics" | "relations" | "aggregates" | "advanced" | "writes" | "performance";

export interface Example {
  id: string;
  category: Category;
  title: { en: string; bn: string };
  description: { en: string; bn: string };
  sql: string;
  /** True when the SQL writes data or changes the schema; such examples are never auto-run. */
  mutates?: boolean;
  /** SeaORM 2.0 code; `db` is a `&DatabaseConnection`, entities live in `crate::entities`. */
  seaorm: string;
}

export const categories: { id: Category; title: { en: string; bn: string } }[] = [
  { id: "basics", title: { en: "Basics", bn: "বেসিক" } },
  { id: "relations", title: { en: "Relations & joins", bn: "রিলেশন ও join" } },
  { id: "aggregates", title: { en: "Aggregates", bn: "Aggregate" } },
  { id: "advanced", title: { en: "Advanced", bn: "অ্যাডভান্সড" } },
  { id: "writes", title: { en: "Writes & transactions", bn: "লেখা ও transaction" } },
  { id: "performance", title: { en: "Performance", bn: "পারফরম্যান্স" } },
];

export const examples: Example[] = [
  // ------------------------------------------------------------------ basics
  {
    id: "all-users",
    category: "basics",
    title: { en: "List all users", bn: "সব ইউজারের তালিকা" },
    description: {
      en: "The simplest query: every row of a table, in a stable order.",
      bn: "সবচেয়ে সহজ query: একটি টেবিলের সব row, নির্দিষ্ট ক্রমে।",
    },
    sql: `SELECT id, email, name, created_at
FROM users
ORDER BY id;`,
    seaorm: `let users: Vec<user::Model> = user::Entity::find()
    .order_by_asc(user::COLUMN.id)
    .all(db)
    .await?;`,
  },
  {
    id: "published-posts",
    category: "basics",
    title: { en: "Latest published posts", bn: "সর্বশেষ প্রকাশিত পোস্ট" },
    description: {
      en: "Filter with WHERE, sort newest first, and take the first 10.",
      bn: "WHERE দিয়ে filter, নতুনগুলো আগে সাজানো, আর প্রথম ১০টি নেওয়া।",
    },
    sql: `SELECT id, title, views, created_at
FROM posts
WHERE published = true
ORDER BY created_at DESC
LIMIT 10;`,
    seaorm: `let posts: Vec<post::Model> = post::Entity::find()
    .filter(post::COLUMN.published.eq(true))
    .order_by_desc(post::COLUMN.created_at)
    .limit(10)
    .all(db)
    .await?;`,
  },
  {
    id: "find-by-id",
    category: "basics",
    title: { en: "Find one by primary key", bn: "Primary key দিয়ে একটি খোঁজা" },
    description: {
      en: "Returns zero or one row. In Rust this is an Option<Model>: handle None as a 404.",
      bn: "শূন্য বা একটি row রিটার্ন করে। Rust-এ এটা Option<Model>: None হলে 404।",
    },
    sql: `SELECT *
FROM posts
WHERE id = 5;`,
    seaorm: `let post: Option<post::Model> = post::Entity::find_by_id(5).one(db).await?;
let post = post.ok_or(DbErr::RecordNotFound("post 5".into()))?;`,
  },
  {
    id: "search",
    category: "basics",
    title: { en: "Case-insensitive search", bn: "Case-insensitive সার্চ" },
    description: {
      en: "ILIKE is PostgreSQL's case-insensitive LIKE. Try changing 'rust' to 'RUST'.",
      bn: "ILIKE হলো PostgreSQL-এর case-insensitive LIKE। 'rust' বদলে 'RUST' লিখে দেখুন।",
    },
    sql: `SELECT id, title
FROM posts
WHERE title ILIKE '%rust%'
ORDER BY id;`,
    seaorm: `let q = "rust";
let posts = post::Entity::find()
    .filter(post::COLUMN.title.ilike(format!("%{q}%"))) // sent as a bound parameter
    .order_by_asc(post::COLUMN.id)
    .all(db)
    .await?;`,
  },
  {
    id: "conditions",
    category: "basics",
    title: { en: "IN, BETWEEN and OR", bn: "IN, BETWEEN ও OR" },
    description: {
      en: "Chained filters are AND. Use Condition::any() for OR.",
      bn: "পরপর filter মানে AND। OR-এর জন্য Condition::any()।",
    },
    sql: `SELECT id, author_id, title, views
FROM posts
WHERE author_id IN (1, 2, 3)
  AND (views BETWEEN 1000 AND 2000 OR title ILIKE 'draft%')
ORDER BY views DESC;`,
    seaorm: `let posts = post::Entity::find()
    .filter(post::COLUMN.author_id.is_in([1, 2, 3]))
    .filter(
        Condition::any()
            .add(post::COLUMN.views.between(1000, 2000))
            .add(post::COLUMN.title.ilike("draft%")),
    )
    .order_by_desc(post::COLUMN.views)
    .all(db)
    .await?;`,
  },
  {
    id: "pagination",
    category: "basics",
    title: { en: "Offset pagination", bn: "Offset পেজিনেশন" },
    description: {
      en: "Page 2 with 5 items per page, plus the total count. SeaORM's paginator runs both queries.",
      bn: "প্রতি পেজে ৫টি করে ২ নম্বর পেজ, সাথে মোট সংখ্যা। SeaORM-এর paginator দুটো query-ই চালায়।",
    },
    sql: `-- The page (page 2 = skip 5)
SELECT id, title, created_at
FROM posts
WHERE published
ORDER BY created_at DESC
LIMIT 5 OFFSET 5;

-- The total, for "page 2 of N"
SELECT count(*) AS total
FROM posts
WHERE published;`,
    seaorm: `let paginator = post::Entity::find()
    .filter(post::COLUMN.published.eq(true))
    .order_by_desc(post::COLUMN.created_at)
    .paginate(db, 5);

let page = paginator.fetch_page(1).await?; // 0-based: second page
let counts = paginator.num_items_and_pages().await?;
println!("{} items, {} pages", counts.number_of_items, counts.number_of_pages);`,
  },

  // --------------------------------------------------------------- relations
  {
    id: "posts-with-author",
    category: "relations",
    title: { en: "Posts with their author", bn: "লেখকসহ পোস্ট" },
    description: {
      en: "A to-one JOIN. SeaORM knows the join condition from the belongs_to relation.",
      bn: "একটি to-one JOIN। belongs_to relation থেকে SeaORM join condition জানে।",
    },
    sql: `SELECT p.id, p.title, u.name AS author
FROM posts p
LEFT JOIN users u ON u.id = p.author_id
WHERE p.published
ORDER BY p.id
LIMIT 10;`,
    seaorm: `let rows: Vec<(post::Model, Option<user::Model>)> = post::Entity::find()
    .find_also_related(user::Entity)
    .filter(post::COLUMN.published.eq(true))
    .order_by_asc(post::COLUMN.id)
    .limit(10)
    .all(db)
    .await?;`,
  },
  {
    id: "users-with-posts",
    category: "relations",
    title: { en: "Users with their posts (no N+1)", bn: "পোস্টসহ ইউজার (N+1 ছাড়া)" },
    description: {
      en: "The entity loader runs exactly these two queries, however many users there are.",
      bn: "ইউজার যতই থাকুক, entity loader ঠিক এই দুটো query-ই চালায়।",
    },
    sql: `-- 1. The parents
SELECT id, name FROM users ORDER BY id;

-- 2. All children in one batch (not one query per user)
SELECT id, author_id, title
FROM posts
WHERE author_id IN (1, 2, 3, 4, 5, 6, 7, 8)
ORDER BY author_id, id;`,
    seaorm: `let users = user::Entity::load()
    .with(post::Entity)
    .order_by_asc(user::COLUMN.id)
    .all(db)
    .await?;

for u in &users {
    println!("{} wrote {} posts", u.name, u.posts.len());
}`,
  },
  {
    id: "posts-with-tags",
    category: "relations",
    title: { en: "Many-to-many: posts and tags", bn: "Many-to-many: পোস্ট ও ট্যাগ" },
    description: {
      en: "Two joins through the post_tags junction table. string_agg folds the tags into one column.",
      bn: "post_tags junction টেবিলের মধ্য দিয়ে দুটি join। string_agg ট্যাগগুলো এক কলামে জোড়ে।",
    },
    sql: `SELECT p.id, p.title, string_agg(t.name, ', ' ORDER BY t.name) AS tags
FROM posts p
JOIN post_tags pt ON pt.post_id = p.id
JOIN tags t ON t.id = pt.tag_id
GROUP BY p.id, p.title
ORDER BY p.id;`,
    seaorm: `// Rows are grouped per post: Vec<(post, Vec<tag>)>
let rows: Vec<(post::Model, Vec<tag::Model>)> = post::Entity::find()
    .find_with_related(tag::Entity)
    .order_by_asc(post::COLUMN.id)
    .all(db)
    .await?;`,
  },
  {
    id: "authors-with-published",
    category: "relations",
    title: { en: "Filter by a related table", bn: "সম্পর্কিত টেবিল দিয়ে filter" },
    description: {
      en: "Users who have at least one published post. Join without loading the posts.",
      bn: "যাদের অন্তত একটি প্রকাশিত পোস্ট আছে। পোস্ট লোড না করেই join।",
    },
    sql: `SELECT DISTINCT u.id, u.name
FROM users u
JOIN posts p ON p.author_id = u.id
WHERE p.published
ORDER BY u.id;`,
    seaorm: `let authors = user::Entity::find()
    .inner_join(post::Entity)
    .filter(post::COLUMN.published.eq(true))
    .distinct()
    .order_by_asc(user::COLUMN.id)
    .all(db)
    .await?;`,
  },
  {
    id: "users-without-posts",
    category: "relations",
    title: { en: "Users without posts", bn: "যাদের কোনো পোস্ট নেই" },
    description: {
      en: "The anti-join pattern: LEFT JOIN and keep the rows where nothing matched.",
      bn: "Anti-join প্যাটার্ন: LEFT JOIN করে যেগুলোর সাথে কিছু মেলেনি সেগুলো রাখা।",
    },
    sql: `SELECT u.id, u.name
FROM users u
LEFT JOIN posts p ON p.author_id = u.id
WHERE p.id IS NULL
ORDER BY u.id;`,
    seaorm: `let lurkers = user::Entity::find()
    .left_join(post::Entity)
    .filter(post::COLUMN.id.is_null())
    .order_by_asc(user::COLUMN.id)
    .all(db)
    .await?;`,
  },

  // -------------------------------------------------------------- aggregates
  {
    id: "posts-per-author",
    category: "aggregates",
    title: { en: "Posts and views per author", bn: "লেখকপ্রতি পোস্ট ও ভিউ" },
    description: {
      en: "GROUP BY with COUNT and SUM. Select into a small struct with FromQueryResult.",
      bn: "COUNT ও SUM সহ GROUP BY। FromQueryResult দিয়ে একটি ছোট struct-এ select।",
    },
    sql: `SELECT u.name,
       count(p.id)  AS posts,
       sum(p.views) AS total_views
FROM users u
LEFT JOIN posts p ON p.author_id = u.id
GROUP BY u.id, u.name
ORDER BY total_views DESC NULLS LAST;`,
    seaorm: `#[derive(Debug, FromQueryResult)]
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
    .await?;`,
  },
  {
    id: "posts-per-tag",
    category: "aggregates",
    title: { en: "Most used tags", bn: "সবচেয়ে বেশি ব্যবহৃত ট্যাগ" },
    description: {
      en: "Count rows in the junction table, grouped by tag.",
      bn: "Junction টেবিলের row গণনা, ট্যাগ অনুযায়ী গ্রুপ করে।",
    },
    sql: `SELECT t.name, count(*) AS posts
FROM post_tags pt
JOIN tags t ON t.id = pt.tag_id
GROUP BY t.name
ORDER BY posts DESC, t.name;`,
    seaorm: `let rows: Vec<(String, i64)> = post_tag::Entity::find()
    .select_only()
    .column(tag::Column::Name)
    .column_as(post_tag::COLUMN.post_id.count(), "posts")
    .inner_join(tag::Entity)
    .group_by(tag::Column::Name)
    .order_by_desc(post_tag::COLUMN.post_id.count())
    .into_tuple()
    .all(db)
    .await?;`,
  },
  {
    id: "monthly",
    category: "aggregates",
    title: { en: "Posts per month (raw SQL)", bn: "মাসপ্রতি পোস্ট (raw SQL)" },
    description: {
      en: "date_trunc is PostgreSQL-specific, a good case for SeaORM's raw_sql! macro.",
      bn: "date_trunc PostgreSQL-নির্দিষ্ট, তাই SeaORM-এর raw_sql! macro-র জন্য উপযুক্ত উদাহরণ।",
    },
    sql: `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
       count(*) AS posts,
       sum(views) AS views
FROM posts
WHERE published
GROUP BY 1
ORDER BY 1;`,
    seaorm: `#[derive(Debug, FromQueryResult)]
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
.await?;`,
  },

  // ---------------------------------------------------------------- advanced
  {
    id: "cursor",
    category: "advanced",
    title: { en: "Cursor pagination", bn: "Cursor পেজিনেশন" },
    description: {
      en: "Keyset pagination: 'the 5 posts after id 10'. Stays fast on huge tables.",
      bn: "Keyset পেজিনেশন: 'id 10-এর পরের ৫টি পোস্ট'। বিশাল টেবিলেও দ্রুত থাকে।",
    },
    sql: `SELECT id, title
FROM posts
WHERE id > 10
ORDER BY id
LIMIT 5;`,
    seaorm: `let next_page = post::Entity::find()
    .cursor_by(post::Column::Id)
    .after(10)
    .first(5)
    .all(db)
    .await?;
// Send the last id back to the client as next_cursor.`,
  },
  {
    id: "partial",
    category: "advanced",
    title: { en: "Select only what you need", bn: "শুধু দরকারি কলাম select" },
    description: {
      en: "A partial model selects two columns instead of all seven, which is ideal for list endpoints.",
      bn: "Partial model সাতটির বদলে দুটি কলাম select করে, যা লিস্ট endpoint-এর জন্য আদর্শ।",
    },
    sql: `SELECT id, title
FROM posts
WHERE published
ORDER BY views DESC
LIMIT 5;`,
    seaorm: `#[derive(Debug, DerivePartialModel)]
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
    .await?;`,
  },
  {
    id: "top-post-per-author",
    category: "advanced",
    title: { en: "Top post per author", bn: "লেখকপ্রতি সেরা পোস্ট" },
    description: {
      en: "DISTINCT ON keeps the first row of each group. Use raw SQL for PostgreSQL-only features.",
      bn: "DISTINCT ON প্রতিটি গ্রুপের প্রথম row রাখে। PostgreSQL-নির্দিষ্ট ফিচারে raw SQL ব্যবহার করুন।",
    },
    sql: `SELECT DISTINCT ON (author_id)
       author_id, id, title, views
FROM posts
WHERE published
ORDER BY author_id, views DESC;`,
    seaorm: `let top: Vec<post::Model> = post::Entity::find()
    .from_raw_sql(raw_sql!(
        Postgres,
        r#"SELECT DISTINCT ON (author_id) *
           FROM posts WHERE published
           ORDER BY author_id, views DESC"#
    ))
    .all(db)
    .await?;`,
  },

  // ------------------------------------------------------------------ writes
  {
    id: "insert",
    mutates: true,
    category: "writes",
    title: { en: "Insert and return the row", bn: "Insert করে row ফেরত নেওয়া" },
    description: {
      en: "RETURNING gives back database-generated values (id, created_at) in the same round trip.",
      bn: "RETURNING একই রাউন্ড ট্রিপে ডাটাবেসের তৈরি ভ্যালু (id, created_at) ফেরত দেয়।",
    },
    sql: `INSERT INTO posts (author_id, title, body, published)
VALUES (1, 'Hello from the playground', 'It works!', true)
RETURNING id, title, created_at;`,
    seaorm: `let post = post::ActiveModel {
    author_id: Set(1),
    title: Set("Hello from the playground".into()),
    body: Set("It works!".into()),
    published: Set(true),
    ..Default::default() // id, views, created_at: database defaults
}
.insert(db) // INSERT … RETURNING *
.await?;`,
  },
  {
    id: "update-views",
    mutates: true,
    category: "writes",
    title: { en: "Atomic counter update", bn: "Atomic counter আপডেট" },
    description: {
      en: "views = views + 1 runs in the database, so concurrent requests never lose an increment.",
      bn: "views = views + 1 ডাটাবেসেই চলে, তাই একসাথে আসা request-এ কোনো increment হারায় না।",
    },
    sql: `UPDATE posts
SET views = views + 1
WHERE id = 1
RETURNING id, title, views;`,
    seaorm: `let res = post::Entity::update_many()
    .col_expr(post::COLUMN.views, Expr::col(post::COLUMN.views).add(1))
    .filter(post::COLUMN.id.eq(1))
    .exec(db)
    .await?;
assert_eq!(res.rows_affected, 1);`,
  },
  {
    id: "upsert",
    mutates: true,
    category: "writes",
    title: { en: "Upsert (ON CONFLICT)", bn: "Upsert (ON CONFLICT)" },
    description: {
      en: "Insert a tag unless it already exists. Run it twice: the second time nothing is returned.",
      bn: "ট্যাগ না থাকলে insert করুন। দুবার চালান: দ্বিতীয়বার কিছুই ফেরত আসবে না।",
    },
    sql: `INSERT INTO tags (name)
VALUES ('webassembly')
ON CONFLICT (name) DO NOTHING
RETURNING *;`,
    seaorm: `let tag = tag::ActiveModel {
    name: Set("webassembly".into()),
    ..Default::default()
};
// TryInsertResult::Conflicted when the name already exists
let result = tag::Entity::insert(tag)
    .on_conflict_do_nothing_on([tag::Column::Name])
    .exec(db)
    .await?;`,
  },
  {
    id: "unique-violation",
    mutates: true,
    category: "writes",
    title: { en: "Unique constraint error", bn: "Unique constraint এরর" },
    description: {
      en: "This fails on purpose. In the tutorial, this exact error becomes an HTTP 409 Conflict.",
      bn: "এটা ইচ্ছা করেই ফেইল করে। টিউটোরিয়ালে ঠিক এই এররটাই HTTP 409 Conflict হয়।",
    },
    sql: `INSERT INTO users (email, name, password_hash)
VALUES ('ayesha@example.com', 'Another Ayesha', 'x');`,
    seaorm: `let result = user::ActiveModel {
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
}`,
  },
  {
    id: "transaction",
    mutates: true,
    category: "writes",
    title: { en: "Transaction", bn: "Transaction" },
    description: {
      en: "Move Farzana's posts to Tanvir, then delete Farzana's account, all or nothing.",
      bn: "Farzana-র পোস্টগুলো Tanvir-কে দিয়ে Farzana-র অ্যাকাউন্ট মুছে ফেলা, হয় সব নয়তো কিছুই না।",
    },
    sql: `BEGIN;

UPDATE posts SET author_id = 2 WHERE author_id = 7;
DELETE FROM users WHERE id = 7;

COMMIT;

SELECT author_id, count(*) AS posts
FROM posts GROUP BY author_id ORDER BY author_id;`,
    seaorm: `let txn = db.begin().await?;

post::Entity::update_many()
    .col_expr(post::COLUMN.author_id, Expr::value(2))
    .filter(post::COLUMN.author_id.eq(7))
    .exec(&txn)
    .await?;
user::Entity::delete_by_id(7).exec(&txn).await?;

txn.commit().await?; // returning early with ? would roll back`,
  },
  {
    id: "cascade",
    mutates: true,
    category: "writes",
    title: { en: "Delete with ON DELETE CASCADE", bn: "ON DELETE CASCADE সহ delete" },
    description: {
      en: "Deleting a user also deletes their posts and tag links. Use Reset to get the data back.",
      bn: "ইউজার মুছলে তার পোস্ট ও ট্যাগ লিংকও মুছে যায়। ডাটা ফেরত পেতে Reset ব্যবহার করুন।",
    },
    sql: `DELETE FROM users WHERE id = 4 RETURNING id, name;

SELECT count(*) AS posts_left_by_user_4
FROM posts WHERE author_id = 4;`,
    seaorm: `let res = user::Entity::delete_by_id(4).exec(db).await?;
assert_eq!(res.rows_affected, 1);

let left = post::Entity::find()
    .filter(post::COLUMN.author_id.eq(4))
    .count(db)
    .await?; // 0: the foreign key cascaded`,
  },

  // ------------------------------------------------------------- performance
  {
    id: "explain-index",
    mutates: true,
    category: "performance",
    title: { en: "EXPLAIN: before and after an index", bn: "EXPLAIN: index-এর আগে ও পরে" },
    description: {
      en: "Adds 20 000 rows, then compares the plan with and without an index on views.",
      bn: "২০,০০০ row যোগ করে, তারপর views-এ index থাকা ও না-থাকা অবস্থায় plan তুলনা করে।",
    },
    sql: `-- 1. Add test data (all by the first remaining user)
INSERT INTO posts (author_id, title, body, views)
SELECT (SELECT min(id) FROM users), 'Generated post ' || n, 'Lorem ipsum', n % 5000
FROM generate_series(1, 20000) AS n;
ANALYZE posts;

-- 2. No index: Seq Scan reads every row
EXPLAIN ANALYZE SELECT id, title FROM posts WHERE views = 4242;

-- 3. Add an index and run the same query
CREATE INDEX idx_posts_views ON posts (views);
EXPLAIN ANALYZE SELECT id, title FROM posts WHERE views = 4242;`,
    seaorm: `// Indexes belong in a migration (sea-orm-migration):
manager
    .create_index(
        Index::create()
            .name("idx_posts_views")
            .table(Posts::Table)
            .col(Posts::Views)
            .to_owned(),
    )
    .await?;`,
  },
  {
    id: "schema",
    category: "performance",
    title: { en: "Inspect the schema", bn: "স্কিমা দেখা" },
    description: {
      en: "Indexes and constraints from the system catalog, the same information psql's \\d shows.",
      bn: "System catalog থেকে index ও constraint, psql-এর \\d যা দেখায় সেই একই তথ্য।",
    },
    sql: `SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;`,
    seaorm: `// Not an ORM job. Run catalog queries with raw SQL when you need them:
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
.await?;`,
  },
];

export function findExample(id: string) {
  return examples.find((e) => e.id === id);
}
