// Pure, DOM-free interpretation of PGlite results for the playground's output panel.

import type { PgResult } from "../../components/playground/db";

// Strings ('..' where only '' escapes; E'..' where a backslash escapes too; ".." identifiers), dollar quotes,
// line comments, a statement end, whitespace, or any other run. Block comments (which nest) are scanned by hand.
const TOKEN_RE = /[eE]'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|\$(\w*)\$[\s\S]*?\$\1\$|--[^\n]*|;|\s+|[^'"$;\s\-/]+|[\s\S]/y;

/** The end of the block comment starting at `start` (PostgreSQL block comments nest), or the end of the text. */
function blockCommentEnd(sql: string, start: number): number {
  let depth = 0;
  for (let i = start; i < sql.length - 1; i++) {
    if (sql[i] === "/" && sql[i + 1] === "*") depth++, i++;
    else if (sql[i] === "*" && sql[i + 1] === "/" && --depth === 0) return i + 2;
    else if (sql[i] === "*" && sql[i + 1] === "/") i++;
  }
  return sql.length;
}

/**
 * The statements of a script, as one line each: comments removed, whitespace outside strings collapsed to one
 * space, no terminating `;`. A `;` inside a string, a quoted identifier, a dollar quote or a comment does not split.
 */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = "";
  const push = () => {
    const s = cur.trim();
    if (s) out.push(s);
    cur = "";
  };
  const space = () => {
    if (cur && !cur.endsWith(" ")) cur += " ";
  };
  let pos = 0;
  while (pos < sql.length) {
    if (sql.startsWith("/*", pos)) {
      pos = blockCommentEnd(sql, pos);
      space();
      continue;
    }
    TOKEN_RE.lastIndex = pos;
    const tok = TOKEN_RE.exec(sql)![0];
    pos += tok.length;
    if (tok === ";") push();
    else if (tok.startsWith("--") || /^\s+$/.test(tok)) space();
    else cur += tok;
  }
  push();
  return out;
}

const WRITES = new Set(["INSERT", "UPDATE", "DELETE", "MERGE"]);

export type Outcome = {
  /** 1-based position among the run's statements. */
  index: number;
  command: string;
  /** rows: a result set; value: exactly one row of one column; plan: EXPLAIN output; none: no result set. */
  kind: "rows" | "value" | "plan" | "none";
  rows: number;
  /** This statement's own rows written (INSERT, UPDATE, DELETE, MERGE only). */
  affected?: number;
  result: PgResult;
};

/** One outcome per PGlite result. PGlite's `affectedRows` is a running total, so each write gets the difference. */
export function outcomes(results: PgResult[]): Outcome[] {
  let previous = 0;
  return results.map((result, i) => {
    const total = result.affectedRows ?? previous;
    const command = result.command ?? "OK";
    const { fields, rows } = result;
    const kind: Outcome["kind"] = !fields.length
      ? "none"
      : fields.length === 1 && fields[0]!.name === "QUERY PLAN"
        ? "plan"
        : fields.length === 1 && rows.length === 1
          ? "value"
          : "rows";
    const outcome: Outcome = { index: i + 1, command, kind, rows: fields.length ? rows.length : 0, result };
    if (WRITES.has(command)) outcome.affected = Math.max(0, total - previous);
    previous = total;
    return outcome;
  });
}

/** What the status pill counts: several results, else the one result's rows, else the last write's rows. */
export function pillCount(list: Outcome[]): { kind: "results"; n: number } | { kind: "rows"; n: number } {
  const shown = list.filter((o) => o.kind !== "none");
  if (shown.length > 1) return { kind: "results", n: shown.length };
  if (shown.length === 1) return { kind: "rows", n: shown[0]!.rows };
  const write = list.findLast((o) => o.affected !== undefined);
  return { kind: "rows", n: write?.affected ?? 0 };
}

const TYPE_NAMES: Record<number, string> = {
  16: "bool",
  20: "int8",
  21: "int2",
  23: "int4",
  25: "text",
  114: "json",
  700: "float4",
  701: "float8",
  1042: "bpchar",
  1043: "varchar",
  1082: "date",
  1114: "timestamp",
  1184: "timestamptz",
  1700: "numeric",
  2950: "uuid",
  3802: "jsonb",
};

/** The PostgreSQL type name for a result column's type oid, or undefined for one not listed. */
export function pgTypeName(oid: number): string | undefined {
  return TYPE_NAMES[oid];
}

/** A cell as text; null for SQL NULL. */
export function formatValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().replace("T", " ").replace(".000Z", "Z");
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

const csvField = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** RFC 4180 CSV: a header of column names, then every row; NULL is an empty field. */
export function toCsv(fields: { name: string }[], rows: unknown[][]): string {
  const lines = [fields.map((f) => csvField(f.name)).join(",")];
  for (const row of rows) lines.push(row.map((v) => csvField(formatValue(v) ?? "")).join(","));
  return lines.join("\r\n");
}
