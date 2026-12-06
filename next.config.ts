import type { NextConfig } from "next";
import { isIndexable, resolveSiteUrl } from "./lib/site-url.ts";

// Resolve once here: only NEXT_PUBLIC_* vars reach client bundles, so the result is
// exposed through `env` and server and client always agree.
const siteEnv = {
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  VERCEL_ENV: process.env.VERCEL_ENV,
};
const { url: siteUrl, source: siteSource } = resolveSiteUrl(siteEnv);
const siteIndexable = isIndexable(siteEnv);
const isBuild = process.argv.includes("build");
if (!siteIndexable && isBuild && !process.env.__RUSTACK_SEO_WARNED) {
  process.env.__RUSTACK_SEO_WARNED = "1";
  console.warn(
    `[seo] Site is not indexable: set NEXT_PUBLIC_SITE_URL (source: ${siteSource}, VERCEL_ENV: ${process.env.VERCEL_ENV ?? "unset"})`,
  );
}

/**
 * Fully static export: the `out/` folder can be served by Nginx, S3 + CloudFront,
 * Cloudflare Pages or GitHub Pages. No Node server needed in production.
 */
const nextConfig: NextConfig = {
  output: "export",
  env: { SITE_URL: siteUrl, SITE_INDEXABLE: siteIndexable ? "1" : "0" },
  trailingSlash: true,
  images: { unoptimized: true },
  // Two root layouts ([lang] and the language picker) need one shared 404 page.
  experimental: { globalNotFound: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
