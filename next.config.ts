import type { NextConfig } from "next";

/**
 * Fully static export: the `out/` folder can be served by Nginx, S3 + CloudFront,
 * Cloudflare Pages or GitHub Pages. No Node server needed in production.
 */
const nextConfig: NextConfig = {
  output: "export",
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
