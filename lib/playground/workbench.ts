// Pure, DOM-free logic for the playground workbench.

const WRITE_RE = /\b(?:INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE|GRANT|REVOKE|COPY)\b|\bSELECT\b[^;]*\bINTO\b/i;

// Strings (plain, E'..', $tag$..$tag$) and comments, matched in source order so one never hides inside another.
const IGNORED_RE = /[eE]?'(?:[^'\\]|\\.|'')*'|\$(\w*)\$[\s\S]*?\$\1\$|--[^\n]*|\/\*[\s\S]*?\*\//g;

/** True if the SQL (ignoring comments and string literals) contains a write/DDL keyword. */
export function sqlMutates(sql: string): boolean {
  return WRITE_RE.test(sql.replace(IGNORED_RE, " "));
}

export function neighbors(
  ids: readonly string[],
  id: string,
): { index: number; prev?: string; next?: string } {
  const index = ids.indexOf(id);
  if (index === -1) return { index, prev: undefined, next: undefined };
  return { index, prev: ids[index - 1], next: ids[index + 1] };
}

export function shouldAutoRun(input: {
  mutates?: boolean;
  fromSqlLink: boolean;
  emptyDb: boolean;
}): boolean {
  return !input.mutates && !input.fromSqlLink && !input.emptyDb;
}

/** Maps PostgreSQL's 1-based error position to line/column and a highlight range. */
export function errorLocation(
  sql: string,
  position: number | string | undefined,
): { line: number; column: number; from: number; to: number } | null {
  if (position === undefined || position === "") return null;
  const pos = Number(position);
  if (!Number.isInteger(pos) || pos < 1 || pos > sql.length) return null;
  const from = pos - 1;
  let to = from;
  while (to < sql.length && /[A-Za-z0-9_$]/.test(sql[to])) to++;
  if (to === from) to = from + 1;
  const before = sql.slice(0, from);
  const line = before.split("\n").length;
  const column = from - (before.lastIndexOf("\n") + 1) + 1;
  return { line, column, from, to };
}

export type PanelState = "open" | "closed";
export const PANELS_KEY = "rustack.playground.panels";
export const VISITED_KEY = "rustack.playground.visited";

export function parsePanels(raw: string | null): { examples?: PanelState; schema?: PanelState } {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== "object") return {};
  const valid = (v: unknown): v is PanelState => v === "open" || v === "closed";
  const { examples, schema } = data as Record<string, unknown>;
  const out: { examples?: PanelState; schema?: PanelState } = {};
  if (valid(examples)) out.examples = examples;
  if (valid(schema)) out.schema = schema;
  return out;
}

/** Source of a self-contained IIFE (uses globals `document` and `localStorage`) applying stored panel prefs. */
export function panelPrefsScript(): string {
  return `(function(){try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(PANELS_KEY)})||"{}");var d=document.documentElement.dataset;if(p&&(p.examples==="open"||p.examples==="closed"))d.pgExamples=p.examples;if(p&&(p.schema==="open"||p.schema==="closed"))d.pgSchema=p.schema;}catch(e){}})();`;
}

const SHORT_PG_TYPES: Record<string, string> = {
  integer: "int4",
  bigint: "int8",
  smallint: "int2",
  "character varying": "varchar",
  "timestamp with time zone": "timestamptz",
  "timestamp without time zone": "timestamp",
  boolean: "bool",
  "double precision": "float8",
};

/** Short PostgreSQL type alias (as `information_schema` reports it); unknown names are returned unchanged. */
export function shortPgType(type: string): string {
  return SHORT_PG_TYPES[type] ?? type;
}
