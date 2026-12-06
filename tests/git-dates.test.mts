import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { gitLastModified } from "../lib/git-dates.ts";

test("tracked file gets an ISO timestamp (none in a shallow clone)", () => {
  const cwd = import.meta.dirname;
  const shallow = execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd }).toString().trim() === "true";
  const date = gitLastModified(join(cwd, "..", "package.json"));
  if (shallow) assert.equal(date, undefined);
  else assert.match(date ?? "", /^\d{4}-\d{2}-\d{2}T/);
});

test("untracked file has no date", () => {
  const file = join(mkdtempSync(join(tmpdir(), "git-dates-")), "x.txt");
  writeFileSync(file, "x");
  assert.equal(gitLastModified(file), undefined);
});

test("nonexistent path has no date", () => {
  assert.equal(gitLastModified("/nonexistent/path/nope.txt"), undefined);
});
