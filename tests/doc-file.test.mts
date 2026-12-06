import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveDocFile } from "../lib/doc-file.ts";

test("falls back to English when the translation is missing", () => {
  const r = resolveDocFile("/c", "bn", "a", (f) => f === "/c/en/a.mdx");
  assert.deepEqual(r, { file: "/c/en/a.mdx", sourceLocale: "en" });
});

test("prefers the requested locale", () => {
  const r = resolveDocFile("/c", "bn", "a", () => true);
  assert.deepEqual(r, { file: "/c/bn/a.mdx", sourceLocale: "bn" });
});

test("returns null when no file exists", () => {
  assert.equal(resolveDocFile("/c", "bn", "a", () => false), null);
});
