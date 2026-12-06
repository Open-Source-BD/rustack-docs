import { test } from "node:test";
import assert from "node:assert/strict";
import { formatValue, outcomes, pgTypeName, pillCount, splitStatements, toCsv } from "../lib/playground/output.ts";

type F = { name: string; dataTypeID: number };
const r = (command: string, affectedRows: number, fields: F[] = [], rows: unknown[][] = []) => ({ command, affectedRows, fields, rows });
const int = (name: string): F => ({ name, dataTypeID: 23 });

test("splitStatements", () => {
  assert.deepEqual(splitStatements("-- page\nSELECT 1;\n\n-- total\nSELECT  count(*)\nFROM posts;"), ["SELECT 1", "SELECT count(*) FROM posts"]);
  assert.deepEqual(splitStatements("SELECT ';' AS a; SELECT $$x;y$$; /* ; */ SELECT 3"), ["SELECT ';' AS a", "SELECT $$x;y$$", "SELECT 3"]);
  assert.deepEqual(splitStatements("SELECT 1; -- done"), ["SELECT 1"]);
  assert.deepEqual(splitStatements("SELECT E'it\\'s; ok', 'a''b;c'; SELECT $tag$ ; $tag$"), ["SELECT E'it\\'s; ok', 'a''b;c'", "SELECT $tag$ ; $tag$"]);
  assert.deepEqual(splitStatements(""), []);
  // Standard strings: a backslash is a plain character; only E-strings escape with it.
  assert.deepEqual(splitStatements("SELECT 'a\\', 'b;c'; SELECT 'd'"), ["SELECT 'a\\', 'b;c'", "SELECT 'd'"]);
  // Block comments nest in PostgreSQL.
  assert.deepEqual(splitStatements("/* a /* b */ ; */ SELECT 1"), ["SELECT 1"]);
});

test("outcomes: per-statement affected rows from PGlite's running total", () => {
  const list = outcomes([r("BEGIN", 3), r("UPDATE", 4), r("DELETE", 6), r("COMMIT", 6), r("SELECT", 6, [{ name: "n", dataTypeID: 20 }], [[3]])]);
  assert.deepEqual(
    list.map((o) => [o.index, o.command, o.kind, o.affected]),
    [
      [1, "BEGIN", "none", undefined],
      [2, "UPDATE", "none", 1],
      [3, "DELETE", "none", 2],
      [4, "COMMIT", "none", undefined],
      [5, "SELECT", "value", undefined],
    ],
  );
  assert.equal(outcomes([r("INSERT", 3)])[0]!.affected, 3);
});

test("outcomes: kinds", () => {
  const list = outcomes([
    r("SELECT", 0, [int("id"), int("n")], [[1, 2], [3, 4]]),
    r("SELECT", 0, [int("n")], [[1]]),
    r("EXPLAIN", 0, [{ name: "QUERY PLAN", dataTypeID: 25 }], [["Seq Scan"], ["  Filter"]]),
    r("SELECT", 0, [int("id")], []),
    { fields: [], rows: [] },
  ]);
  assert.deepEqual(list.map((o) => o.kind), ["rows", "value", "plan", "rows", "none"]);
  assert.deepEqual(list.map((o) => o.rows), [2, 1, 2, 0, 0]);
  assert.equal(list[4]!.command, "OK");
});

test("pillCount", () => {
  const sel = (n: number) => r("SELECT", 0, [int("id"), int("x")], Array.from({ length: n }, () => [1, 2]));
  assert.deepEqual(pillCount(outcomes([sel(5), sel(1)])), { kind: "results", n: 2 });
  assert.deepEqual(pillCount(outcomes([sel(5)])), { kind: "rows", n: 5 });
  assert.deepEqual(pillCount(outcomes([r("BEGIN", 3), r("UPDATE", 4), r("COMMIT", 4)])), { kind: "rows", n: 1 });
  assert.deepEqual(pillCount(outcomes([r("CREATE", 0)])), { kind: "rows", n: 0 });
  assert.deepEqual(pillCount([]), { kind: "rows", n: 0 });
});

test("pgTypeName", () => {
  assert.equal(pgTypeName(23), "int4");
  assert.equal(pgTypeName(1184), "timestamptz");
  assert.equal(pgTypeName(1043), "varchar");
  assert.equal(pgTypeName(99999), undefined);
});

test("formatValue", () => {
  assert.equal(formatValue(null), null);
  assert.equal(formatValue(undefined), null);
  assert.equal(formatValue(new Date("2026-10-20T04:00:00.000Z")), "2026-10-20 04:00:00Z");
  assert.equal(formatValue(BigInt(12)), "12");
  assert.equal(formatValue({ a: 1 }), '{"a":1}');
  assert.equal(formatValue(true), "true");
});

test("toCsv", () => {
  assert.equal(
    toCsv([{ name: "id" }, { name: "title" }], [[1, 'a, "b"'], [2, null], [3, "x\ny"]]),
    'id,title\r\n1,"a, ""b"""\r\n2,\r\n3,"x\ny"',
  );
  assert.equal(toCsv([{ name: "n" }], []), "n");
});
