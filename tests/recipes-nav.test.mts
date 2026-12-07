import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { nav } from "../lib/nav.ts";

const root = path.resolve(import.meta.dirname, "..");

export function recipeSlugs(sections: typeof nav): string[] {
  return sections
    .flatMap((s) => s.items.map((i) => i.slug))
    .filter((slug) => slug.startsWith("recipes/"));
}

export function missingRecipeFiles(slugs: string[], exists: (p: string) => boolean = existsSync): string[] {
  return slugs.flatMap((slug) => {
    const name = slug.slice("recipes/".length);
    return [
      `examples/recipes/${name}/Cargo.toml`,
      `content/en/recipes/${name}.mdx`,
      `content/bn/recipes/${name}.mdx`,
    ].filter((rel) => !exists(path.join(root, rel)));
  });
}

test("every recipe page has a crate and both translations", () => {
  const missing = missingRecipeFiles(recipeSlugs(nav));
  assert.deepEqual(missing, [], `missing recipe files:\n${missing.join("\n")}`);
});

test("the check reports a nav slug that lacks its files", () => {
  const missing = missingRecipeFiles(["recipes/does-not-exist"]);
  assert.equal(missing.length, 3);
  assert.match(missing[0], /examples\/recipes\/does-not-exist\/Cargo\.toml/);
});
