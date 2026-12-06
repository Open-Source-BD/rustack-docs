import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { gitLastModified } from "../lib/git-dates.ts";

test("tracked file gets an ISO timestamp", () => {
  assert.match(gitLastModified(join(import.meta.dirname, "..", "package.json")) ?? "", /^\d{4}-\d{2}-\d{2}T/);
});

test("untracked file has no date", () => {
  const file = join(mkdtempSync(join(tmpdir(), "git-dates-")), "x.txt");
  writeFileSync(file, "x");
  assert.equal(gitLastModified(file), undefined);
});

test("nonexistent path has no date", () => {
  assert.equal(gitLastModified("/nonexistent/path/nope.txt"), undefined);
});
