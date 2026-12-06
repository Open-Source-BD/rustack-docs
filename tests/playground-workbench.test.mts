import { test } from "node:test";
import assert from "node:assert/strict";
import { examples } from "../lib/playground/examples.ts";
import {
  errorLocation,
  neighbors,
  panelPrefsScript,
  parsePanels,
  shortPgType,
  shouldAutoRun,
  sqlMutates,
} from "../lib/playground/workbench.ts";

test("sqlMutates detects writes and ignores comments/strings", () => {
  assert.equal(sqlMutates("SELECT * FROM users;"), false);
  assert.equal(sqlMutates("insert into tags(name) values ('x')"), true);
  assert.equal(sqlMutates("SELECT 'DELETE me' AS t; -- UPDATE later"), false);
  assert.equal(sqlMutates("/* DROP */ SELECT updated_at FROM posts"), false);
  assert.equal(sqlMutates("SELECT '--x'; DELETE FROM posts"), true);
  assert.equal(sqlMutates("SELECT $$DELETE$$"), false);
  assert.equal(sqlMutates("MERGE INTO t USING s ON t.id = s.id WHEN MATCHED THEN DELETE"), true);
  assert.equal(sqlMutates("SELECT 1 INTO TEMP t"), true);
  assert.equal(sqlMutates("SELECT E'it\\'s DELETE'"), false);
  assert.equal(sqlMutates("EXPLAIN SELECT 1; CREATE INDEX i ON posts(title);"), true);
});
test("every example's mutates flag matches its SQL", () => {
  for (const e of examples) assert.equal(!!e.mutates, sqlMutates(e.sql), e.id);
});
test("neighbors", () => {
  assert.deepEqual(neighbors(["a", "b", "c"], "a"), { index: 0, prev: undefined, next: "b" });
  assert.deepEqual(neighbors(["a", "b", "c"], "c"), { index: 2, prev: "b", next: undefined });
  assert.deepEqual(neighbors(["a"], "z"), { index: -1, prev: undefined, next: undefined });
});
test("shouldAutoRun", () => {
  assert.equal(shouldAutoRun({ fromSqlLink: false, emptyDb: false }), true);
  assert.equal(shouldAutoRun({ mutates: true, fromSqlLink: false, emptyDb: false }), false);
  assert.equal(shouldAutoRun({ fromSqlLink: true, emptyDb: false }), false);
  assert.equal(shouldAutoRun({ fromSqlLink: false, emptyDb: true }), false);
});
test("errorLocation maps a position in the second statement", () => {
  const sql = "SELECT 1;\nSELECT nme FROM users;";
  assert.deepEqual(errorLocation(sql, "18"), { line: 2, column: 8, from: 17, to: 20 });
  assert.equal(errorLocation(sql, undefined), null);
  assert.equal(errorLocation(sql, "0"), null);
  assert.equal(errorLocation(sql, "999"), null);
  assert.equal(errorLocation(sql, "abc"), null);
});
test("parsePanels tolerates junk", () => {
  assert.deepEqual(parsePanels(null), {});
  assert.deepEqual(parsePanels("{not json"), {});
  assert.deepEqual(parsePanels('{"examples":"closed","schema":"wide"}'), { examples: "closed" });
});
test("panelPrefsScript is self-contained and survives bad storage", () => {
  const set: Record<string, string> = {};
  const fake = { document: { documentElement: { dataset: set } }, localStorage: { getItem: () => '{"schema":"open"}' } };
  new Function("document", "localStorage", panelPrefsScript())(fake.document, fake.localStorage);
  assert.deepEqual(set, { pgSchema: "open" });
  assert.doesNotThrow(() => new Function("document", "localStorage", panelPrefsScript())(fake.document, { getItem() { throw new Error("blocked"); } }));
});

test("shortPgType", () => {
  assert.equal(shortPgType("integer"), "int4");
  assert.equal(shortPgType("bigint"), "int8");
  assert.equal(shortPgType("smallint"), "int2");
  assert.equal(shortPgType("character varying"), "varchar");
  assert.equal(shortPgType("timestamp with time zone"), "timestamptz");
  assert.equal(shortPgType("timestamp without time zone"), "timestamp");
  assert.equal(shortPgType("boolean"), "bool");
  assert.equal(shortPgType("double precision"), "float8");
  assert.equal(shortPgType("text"), "text");
  assert.equal(shortPgType("USER-DEFINED"), "USER-DEFINED");
});
