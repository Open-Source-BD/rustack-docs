import { test } from "node:test";
import assert from "node:assert/strict";
import { isIndexable, resolveSiteUrl } from "../lib/site-url.ts";

test("empty env falls back to localhost and is not indexable", () => {
  assert.deepEqual(resolveSiteUrl({}), { url: "http://localhost:3000", source: "fallback" });
  assert.equal(isIndexable({}), false);
});

test("vercel production URL gets https and is indexable", () => {
  const env = { VERCEL_PROJECT_PRODUCTION_URL: "rustack-docs.vercel.app" };
  assert.deepEqual(resolveSiteUrl(env), { url: "https://rustack-docs.vercel.app", source: "vercel" });
  assert.equal(isIndexable(env), true);
});

test("vercel preview is not indexable, production is", () => {
  const base = { VERCEL_PROJECT_PRODUCTION_URL: "rustack-docs.vercel.app" };
  assert.equal(isIndexable({ ...base, VERCEL_ENV: "preview" }), false);
  assert.equal(isIndexable({ ...base, VERCEL_ENV: "production" }), true);
});

test("explicit URL wins and is normalized", () => {
  const r = resolveSiteUrl({
    NEXT_PUBLIC_SITE_URL: "https://docs.x.dev/",
    VERCEL_PROJECT_PRODUCTION_URL: "rustack-docs.vercel.app",
  });
  assert.deepEqual(r, { url: "https://docs.x.dev", source: "explicit" });
  assert.equal(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "docs.x.dev" }).url, "https://docs.x.dev");
});

test("blank explicit URL is treated as unset", () => {
  assert.equal(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "  " }).source, "fallback");
});

test("explicit URL is still not indexable on a Vercel preview", () => {
  const url = "https://docs.x.dev";
  assert.equal(isIndexable({ NEXT_PUBLIC_SITE_URL: url, VERCEL_ENV: "preview" }), false);
  assert.equal(isIndexable({ NEXT_PUBLIC_SITE_URL: url, VERCEL_ENV: "production" }), true);
});
