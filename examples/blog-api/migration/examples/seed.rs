use sea_orm_migration::{prelude::*, schema::*};
#[derive(DeriveIden)]
enum Tags { Table, Name }
#[derive(DeriveMigrationName)]
pub struct Migration;
#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let insert = Query::insert()
            .into_table(Tags::Table)
            .columns([Tags::Name])
            .values_panic(["rust".into()])
            .values_panic(["axum".into()])
            .to_owned();
        manager.exec_stmt(insert).await
    }
    fn use_transaction(&self) -> Option<bool> { Some(false) }
}
fn main() { let _ = json_binary(Tags::Name); let _ = decimal_len(Tags::Name, 12, 2).default(0); let _=string(Tags::Name).unique_key().null().to_owned(); }
