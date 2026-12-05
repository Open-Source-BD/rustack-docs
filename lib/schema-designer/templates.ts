import type { Column, FkAction, PgType, Relation, Schema, Table } from "./model";

type ColSpec = [name: string, type: PgType, flags?: string, def?: string];

/** Compact template builder. Flags: pk, id (identity), null, uq. */
function table(name: string, x: number, y: number, cols: ColSpec[]): Table {
  return {
    id: `t_${name}`,
    name,
    x,
    y,
    columns: cols.map(([colName, type, flags = "", def = ""]): Column => ({
      id: `c_${name}_${colName}`,
      name: colName,
      type,
      pk: /\bpk\b/.test(flags),
      identity: /\bid\b/.test(flags),
      nullable: /\bnull\b/.test(flags),
      unique: /\buq\b/.test(flags),
      default: def,
    })),
  };
}

function rel(from: string, fromCol: string, to: string, toCol: string, onDelete: FkAction = "CASCADE"): Relation {
  return {
    id: `r_${from}_${fromCol}`,
    from: { table: `t_${from}`, column: `c_${from}_${fromCol}` },
    to: { table: `t_${to}`, column: `c_${to}_${toCol}` },
    onDelete,
  };
}

export const templates: { id: string; title: { en: string; bn: string }; schema: () => Schema }[] = [
  {
    id: "blog",
    title: { en: "Blog (tutorial)", bn: "ব্লগ (টিউটোরিয়াল)" },
    schema: () => ({
      version: 1,
      tables: [
        table("users", 40, 60, [
          ["id", "integer", "pk id"],
          ["email", "varchar", "uq"],
          ["name", "varchar"],
          ["password_hash", "varchar"],
          ["created_at", "timestamptz", "", "now()"],
        ]),
        table("posts", 420, 40, [
          ["id", "integer", "pk id"],
          ["author_id", "integer"],
          ["title", "varchar"],
          ["body", "text"],
          ["published", "boolean", "", "false"],
          ["views", "integer", "", "0"],
          ["created_at", "timestamptz", "", "now()"],
        ]),
        table("tags", 1100, 120, [
          ["id", "integer", "pk id"],
          ["name", "varchar", "uq"],
        ]),
        table("post_tags", 780, 120, [
          ["post_id", "integer", "pk"],
          ["tag_id", "integer", "pk"],
        ]),
      ],
      relations: [rel("posts", "author_id", "users", "id"), rel("post_tags", "post_id", "posts", "id"), rel("post_tags", "tag_id", "tags", "id")],
    }),
  },
  {
    id: "shop",
    title: { en: "E-commerce", bn: "ই-কমার্স" },
    schema: () => ({
      version: 1,
      tables: [
        table("customers", 40, 40, [
          ["id", "bigint", "pk id"],
          ["email", "varchar", "uq"],
          ["full_name", "varchar"],
          ["phone", "varchar", "null"],
          ["created_at", "timestamptz", "", "now()"],
        ]),
        table("categories", 40, 380, [
          ["id", "integer", "pk id"],
          ["parent_id", "integer", "null"],
          ["name", "varchar"],
          ["slug", "varchar", "uq"],
        ]),
        table("products", 420, 360, [
          ["id", "uuid", "pk", "gen_random_uuid()"],
          ["category_id", "integer", "null"],
          ["sku", "varchar", "uq"],
          ["name", "varchar"],
          ["price", "numeric"],
          ["stock", "integer", "", "0"],
          ["attributes", "jsonb", "", "'{}'"],
        ]),
        table("orders", 420, 40, [
          ["id", "bigint", "pk id"],
          ["customer_id", "bigint"],
          ["status", "varchar", "", "'pending'"],
          ["total", "numeric"],
          ["placed_at", "timestamptz", "", "now()"],
        ]),
        table("order_items", 820, 160, [
          ["order_id", "bigint", "pk"],
          ["product_id", "uuid", "pk"],
          ["quantity", "integer"],
          ["unit_price", "numeric"],
        ]),
      ],
      relations: [
        rel("orders", "customer_id", "customers", "id", "RESTRICT"),
        rel("categories", "parent_id", "categories", "id", "SET NULL"),
        rel("products", "category_id", "categories", "id", "SET NULL"),
        rel("order_items", "order_id", "orders", "id"),
        rel("order_items", "product_id", "products", "id", "RESTRICT"),
      ],
    }),
  },
  {
    id: "empty",
    title: { en: "Empty canvas", bn: "খালি ক্যানভাস" },
    schema: () => ({ version: 1, tables: [], relations: [] }),
  },
];
