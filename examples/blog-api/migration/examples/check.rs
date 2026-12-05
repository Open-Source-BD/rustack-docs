use sea_orm_migration::{prelude::*, schema::*, sea_orm::ConnectionTrait};
#[derive(DeriveIden)]
enum Articles { Table, Status }
async fn up(manager: &SchemaManager<'_>) -> Result<(), DbErr> {
    let _ = Table::create().table(Articles::Table).col(
        string_len(Articles::Status, 16)
            .check(Expr::col(Articles::Status).is_in(["draft", "published", "archived"])),
    ).to_owned();
    manager
        .get_connection()
        .execute_unprepared("CREATE EXTENSION IF NOT EXISTS pg_trgm")
        .await?;
    Ok(())
}
fn main() {}
