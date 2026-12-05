/**
 * Code generators for the schema designer: PostgreSQL DDL, a sea-orm-migration
 * file and SeaORM 2.0 entities (dense format). Pure functions, no React, so they
 * can be tested from Node (scripts/verify-schema-designer.mts).
 */
import { type Column, type PgType, type Relation, type Schema, type Table, columnById, tableById } from "./model.ts";

/* ----------------------------------------------------------------- naming */

const SQL_RESERVED = new Set(
  "all analyse analyze and any array as asc asymmetric both case cast check collate column constraint create current_catalog current_date current_role current_time current_timestamp current_user default deferrable desc distinct do else end except false fetch for foreign from grant group having in initially intersect into lateral leading limit localtime localtimestamp not null offset on only or order placing primary references returning select session_user some symmetric table then to trailing true union unique user using variadic when where window with".split(" "),
);

const RUST_KEYWORDS = new Set(
  "as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while async await dyn abstract become box do final macro override priv typeof unsized virtual yield try gen".split(" "),
);

export function quoteIdent(name: string) {
  return /^[a-z_][a-z0-9_]*$/.test(name) && !SQL_RESERVED.has(name) ? name : `"${name.replace(/"/g, '""')}"`;
}

export function pascal(name: string) {
  return name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
}

/** heck-style snake_case, which is what DeriveIden produces from a variant name. */
export function snake(name: string) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
}

export function singular(word: string) {
  if (/ies$/.test(word)) return word.replace(/ies$/, "y");
  if (/(ss|x|ch|sh)es$/.test(word)) return word.replace(/es$/, "");
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** Rust identifier for a column field: snake case, keywords get a trailing underscore. */
function rustField(name: string) {
  const ident = snake(name).replace(/[^a-z0-9_]/g, "_").replace(/^(\d)/, "_$1");
  return RUST_KEYWORDS.has(ident) ? `${ident}_` : ident;
}

export function moduleNames(schema: Schema): Map<string, string> {
  const used = new Set<string>();
  const names = new Map<string, string>();
  for (const t of schema.tables) {
    let base = rustField(singular(t.name)).replace(/_$/, "") || "table";
    if (RUST_KEYWORDS.has(base)) base = `${base}_entity`;
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}${i}`;
    used.add(name);
    names.set(t.id, name);
  }
  return names;
}

/* ------------------------------------------------------------- validation */

export interface Issue {
  level: "error" | "warning";
  tableId?: string;
  message: { en: string; bn: string };
}

export function validate(schema: Schema): Issue[] {
  const issues: Issue[] = [];
  const names = new Map<string, number>();
  for (const t of schema.tables) names.set(t.name, (names.get(t.name) ?? 0) + 1);

  for (const t of schema.tables) {
    if (!t.name.trim()) issues.push({ level: "error", tableId: t.id, message: { en: "A table has no name.", bn: "একটি টেবিলের নাম নেই।" } });
    if ((names.get(t.name) ?? 0) > 1)
      issues.push({ level: "error", tableId: t.id, message: { en: `Duplicate table name "${t.name}".`, bn: `"${t.name}" নামটি একাধিক টেবিলে আছে।` } });
    if (!/^[a-z_][a-z0-9_]*$/.test(t.name))
      issues.push({ level: "warning", tableId: t.id, message: { en: `"${t.name}": use lowercase snake_case table names.`, bn: `"${t.name}": টেবিলের নাম lowercase snake_case রাখুন।` } });
    if (!t.columns.length)
      issues.push({ level: "error", tableId: t.id, message: { en: `"${t.name}" has no columns.`, bn: `"${t.name}"-এ কোনো কলাম নেই।` } });
    if (t.columns.length && !t.columns.some((c) => c.pk))
      issues.push({ level: "error", tableId: t.id, message: { en: `"${t.name}" has no primary key (SeaORM entities need one).`, bn: `"${t.name}"-এ primary key নেই (SeaORM entity-র জন্য লাগবে)।` } });
    const cols = new Map<string, number>();
    for (const c of t.columns) cols.set(c.name, (cols.get(c.name) ?? 0) + 1);
    for (const [name, n] of cols)
      if (n > 1) issues.push({ level: "error", tableId: t.id, message: { en: `"${t.name}" has two columns named "${name}".`, bn: `"${t.name}"-এ "${name}" নামে দুটি কলাম আছে।` } });
    for (const c of t.columns) {
      if (c.pk && c.nullable)
        issues.push({ level: "error", tableId: t.id, message: { en: `${t.name}.${c.name}: a primary key can't be nullable.`, bn: `${t.name}.${c.name}: primary key nullable হতে পারে না।` } });
      if (c.type === "real" || c.type === "double precision")
        if (/price|amount|total|balance|cost/.test(c.name))
          issues.push({ level: "warning", tableId: t.id, message: { en: `${t.name}.${c.name}: use numeric for money, not floating point.`, bn: `${t.name}.${c.name}: টাকার জন্য floating point নয়, numeric ব্যবহার করুন।` } });
      if (c.type === "timestamp")
        issues.push({ level: "warning", tableId: t.id, message: { en: `${t.name}.${c.name}: prefer timestamptz over timestamp.`, bn: `${t.name}.${c.name}: timestamp-এর বদলে timestamptz ব্যবহার করুন।` } });
    }
  }

  for (const r of schema.relations) {
    const from = tableById(schema, r.from.table);
    const to = tableById(schema, r.to.table);
    const fc = columnById(from, r.from.column);
    const tc = columnById(to, r.to.column);
    if (!from || !to || !fc || !tc) continue;
    const label = `${from.name}.${fc.name} → ${to.name}.${tc.name}`;
    if (fc.type !== tc.type)
      issues.push({ level: "error", tableId: from.id, message: { en: `${label}: types differ (${fc.type} vs ${tc.type}).`, bn: `${label}: টাইপ মেলে না (${fc.type} বনাম ${tc.type})।` } });
    const singlePk = to.columns.filter((c) => c.pk).length === 1 && tc.pk;
    if (!singlePk && !tc.unique)
      issues.push({ level: "error", tableId: from.id, message: { en: `${label}: the referenced column must be a primary key or unique.`, bn: `${label}: যে কলামকে reference করছে সেটা primary key বা unique হতে হবে।` } });
    if (r.onDelete === "SET NULL" && !fc.nullable)
      issues.push({ level: "error", tableId: from.id, message: { en: `${label}: ON DELETE SET NULL needs a nullable column.`, bn: `${label}: ON DELETE SET NULL-এর জন্য কলাম nullable হতে হবে।` } });
  }
  return issues;
}

/* ---------------------------------------------------------- shared logic */

function pkColumns(t: Table) {
  return t.columns.filter((c) => c.pk);
}

/** FK columns that need their own index (Postgres doesn't index foreign keys). */
function fkIndexes(schema: Schema) {
  const out: { table: Table; column: Column }[] = [];
  const seen = new Set<string>();
  for (const r of schema.relations) {
    const t = tableById(schema, r.from.table);
    const c = columnById(t, r.from.column);
    if (!t || !c || seen.has(c.id)) continue;
    seen.add(c.id);
    const pks = pkColumns(t);
    const coveredByPk = pks[0]?.id === c.id; // leading PK column is already indexed
    if (!coveredByPk && !c.unique) out.push({ table: t, column: c });
  }
  return out;
}

/** Tables ordered so referenced tables come first (cycles fall back to canvas order). */
function topoOrder(schema: Schema): Table[] {
  const done = new Set<string>();
  const visiting = new Set<string>();
  const out: Table[] = [];
  const visit = (t: Table) => {
    if (done.has(t.id) || visiting.has(t.id)) return;
    visiting.add(t.id);
    for (const r of schema.relations) {
      if (r.from.table === t.id && r.to.table !== t.id) {
        const parent = tableById(schema, r.to.table);
        if (parent) visit(parent);
      }
    }
    visiting.delete(t.id);
    done.add(t.id);
    out.push(t);
  };
  schema.tables.forEach(visit);
  return out;
}

/* -------------------------------------------------------------------- SQL */

export function toSql(schema: Schema): string {
  const lines: string[] = ["-- Generated by the Rustack schema designer (PostgreSQL)", ""];
  for (const t of topoOrder(schema)) {
    const pks = pkColumns(t);
    const defs = t.columns.map((c) => {
      const parts = [quoteIdent(c.name), c.type];
      if (c.identity) parts.push("GENERATED BY DEFAULT AS IDENTITY");
      if (pks.length === 1 && c.pk) parts.push("PRIMARY KEY");
      else if (!c.nullable) parts.push("NOT NULL");
      if (c.unique && !c.pk) parts.push("UNIQUE");
      if (c.default.trim()) parts.push(`DEFAULT ${c.default.trim()}`);
      return `  ${parts.join(" ")}`;
    });
    if (pks.length > 1) defs.push(`  PRIMARY KEY (${pks.map((c) => quoteIdent(c.name)).join(", ")})`);
    lines.push(`CREATE TABLE ${quoteIdent(t.name)} (`, defs.join(",\n"), ");", "");
  }
  for (const r of schema.relations) {
    const from = tableById(schema, r.from.table)!;
    const to = tableById(schema, r.to.table)!;
    const fc = columnById(from, r.from.column)!;
    const tc = columnById(to, r.to.column)!;
    lines.push(
      `ALTER TABLE ${quoteIdent(from.name)} ADD CONSTRAINT ${quoteIdent(`fk_${from.name}_${fc.name}`)}`,
      `  FOREIGN KEY (${quoteIdent(fc.name)}) REFERENCES ${quoteIdent(to.name)} (${quoteIdent(tc.name)}) ON DELETE ${r.onDelete};`,
      "",
    );
  }
  const idx = fkIndexes(schema);
  if (idx.length) {
    lines.push("-- PostgreSQL does not index foreign keys automatically");
    for (const { table, column } of idx)
      lines.push(`CREATE INDEX ${quoteIdent(`idx_${table.name}_${column.name}`)} ON ${quoteIdent(table.name)} (${quoteIdent(column.name)});`);
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

/* -------------------------------------------------------------- migration */

const HELPER: Record<PgType, string> = {
  integer: "integer",
  bigint: "big_integer",
  smallint: "small_integer",
  numeric: "decimal",
  real: "float",
  "double precision": "double",
  boolean: "boolean",
  text: "text",
  varchar: "string",
  uuid: "uuid",
  timestamptz: "timestamp_with_time_zone",
  timestamp: "timestamp",
  date: "date",
  time: "time",
  jsonb: "json_binary",
  bytea: "binary",
};

function idenEnum(t: Table) {
  const name = pascal(t.name) || "Table";
  return name;
}

function variant(c: Column) {
  return pascal(c.name) || "Column";
}

function columnBuilder(t: Table, c: Column): string {
  const e = idenEnum(t);
  const ref = `${e}::${variant(c)}`;
  const singlePk = pkColumns(t).length === 1 && c.pk;
  let expr: string;
  if (singlePk && c.identity && c.type === "integer") expr = `pk_auto(${ref})`;
  else if (singlePk && c.identity && c.type === "bigint") expr = `big_pk_auto(${ref})`;
  else if (singlePk && c.type === "uuid") expr = `pk_uuid(${ref})`;
  else {
    const helper = HELPER[c.type];
    if (c.nullable) expr = `${helper}_null(${ref})`;
    else if (c.unique && !c.pk) expr = `${helper}_uniq(${ref})`;
    else expr = `${helper}(${ref})`;
    if (c.nullable && c.unique) expr += ".unique_key()";
    if (singlePk && c.identity) expr += ".auto_increment()";
    if (singlePk) expr += ".primary_key()";
  }
  if (c.default.trim()) expr += `.default(Expr::cust(${JSON.stringify(c.default.trim())}))`;
  return expr;
}

const FK_ACTION: Record<Relation["onDelete"], string> = {
  CASCADE: "Cascade",
  "SET NULL": "SetNull",
  RESTRICT: "Restrict",
  "NO ACTION": "NoAction",
};

/** Iden enums whose snake_case doesn't round-trip get an explicit name. */
function idenAttr(rustName: string, sqlName: string) {
  return snake(rustName) === sqlName ? "" : `    #[sea_orm(iden = ${JSON.stringify(sqlName)})]\n`;
}

export function toMigration(schema: Schema): string {
  const tables = topoOrder(schema);
  const up: string[] = [];
  for (const t of tables) {
    const e = idenEnum(t);
    const pks = pkColumns(t);
    const cols = t.columns.map((c) => `                    .col(${columnBuilder(t, c)})`);
    if (pks.length > 1) {
      cols.push(
        `                    .primary_key(Index::create()${pks.map((c) => `.col(${e}::${variant(c)})`).join("")})`,
      );
    }
    up.push(
      `        manager
            .create_table(
                Table::create()
                    .table(${e}::Table)
                    .if_not_exists()
${cols.join("\n")}
                    .to_owned(),
            )
            .await?;`,
    );
  }
  for (const r of schema.relations) {
    const from = tableById(schema, r.from.table)!;
    const to = tableById(schema, r.to.table)!;
    const fc = columnById(from, r.from.column)!;
    const tc = columnById(to, r.to.column)!;
    up.push(
      `        manager
            .create_foreign_key(
                ForeignKey::create()
                    .name(${JSON.stringify(`fk_${from.name}_${fc.name}`)})
                    .from(${idenEnum(from)}::Table, ${idenEnum(from)}::${variant(fc)})
                    .to(${idenEnum(to)}::Table, ${idenEnum(to)}::${variant(tc)})
                    .on_delete(ForeignKeyAction::${FK_ACTION[r.onDelete]})
                    .to_owned(),
            )
            .await?;`,
    );
  }
  for (const { table, column } of fkIndexes(schema)) {
    up.push(
      `        manager
            .create_index(
                Index::create()
                    .name(${JSON.stringify(`idx_${table.name}_${column.name}`)})
                    .table(${idenEnum(table)}::Table)
                    .col(${idenEnum(table)}::${variant(column)})
                    .to_owned(),
            )
            .await?;`,
    );
  }
  const down = [...tables]
    .reverse()
    .map(
      (t) =>
        `        manager
            .drop_table(Table::drop().table(${idenEnum(t)}::Table).if_exists().cascade().to_owned())
            .await?;`,
    );
  const enums = tables.map((t) => {
    const e = idenEnum(t);
    const variants = [`    Table,`, ...t.columns.map((c) => `${idenAttr(variant(c), c.name)}    ${variant(c)},`)];
    const tableAttr = snake(e) === t.name ? "" : `#[sea_orm(iden = ${JSON.stringify(t.name)})]\n`;
    // `Table` maps to the enum name; override it when the table name differs.
    const body = tableAttr ? variants.join("\n").replace("    Table,", `    #[sea_orm(iden = ${JSON.stringify(t.name)})]\n    Table,`) : variants.join("\n");
    return `#[derive(DeriveIden)]\nenum ${e} {\n${body}\n}`;
  });

  return `// migration/src/m20260101_000001_create_schema.rs
// Generated by the Rustack schema designer. Register it in migration/src/lib.rs.
use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
${up.join("\n\n")}

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // Reverse order; CASCADE also removes the foreign keys pointing at each table.
${down.join("\n")}

        Ok(())
    }
}

${enums.join("\n\n")}
`;
}

/* --------------------------------------------------------------- entities */

const RUST_TYPE: Record<PgType, string> = {
  integer: "i32",
  bigint: "i64",
  smallint: "i16",
  numeric: "Decimal",
  real: "f32",
  "double precision": "f64",
  boolean: "bool",
  text: "String",
  varchar: "String",
  uuid: "Uuid",
  timestamptz: "DateTimeWithTimeZone",
  timestamp: "DateTime",
  date: "Date",
  time: "Time",
  jsonb: "Json",
  bytea: "Vec<u8>",
};

interface Junction {
  table: Table;
  a: Relation;
  b: Relation;
}

/** A junction table has exactly two FKs to two different tables, and those two columns are its primary key. */
function junctions(schema: Schema): Junction[] {
  const out: Junction[] = [];
  for (const t of schema.tables) {
    const rels = schema.relations.filter((r) => r.from.table === t.id);
    if (rels.length !== 2 || rels[0]!.to.table === rels[1]!.to.table) continue;
    if (rels.some((r) => r.to.table === t.id)) continue;
    const pkIds = pkColumns(t).map((c) => c.id).sort();
    const fkIds = rels.map((r) => r.from.column).sort();
    if (pkIds.length === 2 && pkIds[0] === fkIds[0] && pkIds[1] === fkIds[1]) out.push({ table: t, a: rels[0]!, b: rels[1]! });
  }
  return out;
}

export interface GeneratedFile {
  path: string;
  content: string;
}

export function toEntities(schema: Schema): GeneratedFile[] {
  const mods = moduleNames(schema);
  const junctionList = junctions(schema);
  const junctionIds = new Set(junctionList.map((j) => j.table.id));
  const files: GeneratedFile[] = [];

  for (const t of schema.tables) {
    const mod = mods.get(t.id)!;
    const fields: string[] = [];
    const used = new Set<string>();
    const pks = pkColumns(t);
    const floats = t.columns.some((c) => c.type === "real" || c.type === "double precision");
    const notes: string[] = [];

    const unique = (base: string) => {
      let name = base;
      for (let i = 2; used.has(name); i++) name = `${base}_${i}`;
      used.add(name);
      return name;
    };

    for (const c of t.columns) {
      const attrs: string[] = [];
      if (c.pk) attrs.push(pks.length === 1 && c.identity ? "primary_key" : "primary_key, auto_increment = false");
      if (c.unique && !c.pk) attrs.push("unique");
      if (c.type === "text") attrs.push('column_type = "Text"');
      const field = unique(rustField(c.name));
      if (field !== c.name) attrs.push(`column_name = ${JSON.stringify(c.name)}`);
      const ty = c.nullable ? `Option<${RUST_TYPE[c.type]}>` : RUST_TYPE[c.type];
      if (attrs.length) fields.push(`    #[sea_orm(${attrs.join(", ")})]`);
      fields.push(`    pub ${field}: ${ty},`);
    }

    // belongs_to: this table holds the foreign key
    const outgoing = schema.relations.filter((r) => r.from.table === t.id);
    const perParent = new Map<string, number>();
    for (const r of outgoing) perParent.set(r.to.table, (perParent.get(r.to.table) ?? 0) + 1);
    for (const r of outgoing) {
      const parent = tableById(schema, r.to.table)!;
      const fc = columnById(t, r.from.column)!;
      const tc = columnById(parent, r.to.column)!;
      const base = fc.name.endsWith("_id") ? fc.name.slice(0, -3) : `${mods.get(parent.id)}_ref`;
      const field = unique(rustField(base));
      const fromField = rustField(fc.name);
      const toField = rustField(tc.name);
      if (parent.id === t.id) {
        fields.push(`    #[sea_orm(self_ref, relation_enum = "${pascal(field)}", from = "${fromField}", to = "${toField}")]`);
        fields.push(`    pub ${field}: HasOne<Entity>,`);
        continue;
      }
      const enumAttr = (perParent.get(parent.id) ?? 0) > 1 ? `relation_enum = "${pascal(field)}", ` : "";
      const target = `super::${mods.get(parent.id)}::Entity`;
      fields.push(`    #[sea_orm(belongs_to, ${enumAttr}from = "${fromField}", to = "${toField}")]`);
      fields.push(`    pub ${field}: BelongsTo<${fc.nullable ? `Option<${target}>` : target}>,`);
    }

    // has_many / has_one: other tables point at this one
    const incoming = schema.relations.filter((r) => r.to.table === t.id && r.from.table !== t.id && !junctionIds.has(r.from.table));
    const perChild = new Map<string, number>();
    for (const r of incoming) perChild.set(r.from.table, (perChild.get(r.from.table) ?? 0) + 1);
    for (const [childId, n] of perChild) {
      const child = tableById(schema, childId)!;
      if (n > 1) {
        notes.push(`// ${child.name} references ${t.name} more than once: add the reverse relations by hand with relation_enum.`);
        continue;
      }
      const r = incoming.find((x) => x.from.table === childId)!;
      const fc = columnById(child, r.from.column)!;
      const target = `super::${mods.get(child.id)}::Entity`;
      if (fc.unique) {
        fields.push(`    #[sea_orm(has_one)]`);
        fields.push(`    pub ${unique(rustField(mods.get(child.id)!))}: HasOne<${target}>,`);
      } else {
        fields.push(`    #[sea_orm(has_many)]`);
        fields.push(`    pub ${unique(rustField(child.name))}: HasMany<${target}>,`);
      }
    }

    // many-to-many through a junction table
    for (const j of junctionList) {
      const sides = [j.a, j.b];
      const mine = sides.find((r) => r.to.table === t.id);
      if (!mine) continue;
      const other = tableById(schema, sides.find((r) => r !== mine)!.to.table)!;
      fields.push(`    #[sea_orm(has_many, via = "${mods.get(j.table.id)}")]`);
      fields.push(`    pub ${unique(rustField(other.name))}: HasMany<super::${mods.get(other.id)}::Entity>,`);
    }

    const derives = floats ? "Clone, Debug, PartialEq, DeriveEntityModel" : "Clone, Debug, PartialEq, Eq, DeriveEntityModel";
    files.push({
      path: `src/entities/${mod}.rs`,
      content: `use sea_orm::entity::prelude::*;

#[sea_orm::model]
#[derive(${derives})]
#[sea_orm(table_name = ${JSON.stringify(t.name)})]
pub struct Model {
${fields.join("\n")}
}
${notes.length ? `\n${notes.join("\n")}\n` : ""}
impl ActiveModelBehavior for ActiveModel {}
`,
    });
  }

  const modList = [...mods.values()].sort();
  files.unshift({
    path: "src/entities/mod.rs",
    content: `// Generated by the Rustack schema designer.\n${modList.map((m) => `pub mod ${m};`).join("\n")}\n`,
  });
  return files;
}
