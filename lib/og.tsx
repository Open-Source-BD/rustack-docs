import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import { site, type Locale } from "./site";

export const ogSize = { width: 1200, height: 630 };
export const ogContentType = "image/png";

// Light-theme Expressive tokens (app/globals.css).
const color = { surface: "#fff8f6", primary: "#8b4f3b", onSurface: "#3e2f2a" };

const fontFile = (pkg: string, name: string) => join(process.cwd(), "node_modules", "@fontsource", pkg, "files", name);

// Read once per build process. Latin only: Satori does not shape Bengali conjuncts, so cards are always English (see ogCard).
const fonts = Promise.all([
  readFile(fontFile("inter", "inter-latin-400-normal.woff")),
  readFile(fontFile("inter", "inter-latin-700-normal.woff")),
]);

/**
 * Social card shared by the site and doc pages. `eyebrow` is the small line above the title.
 * Callers must pass Latin text: Satori renders Bengali conjuncts broken (checked on the
 * tutorial pages), so bn pages get English cards (spec section 4 fallback).
 */
export async function ogCard({ title, eyebrow }: { title: string; eyebrow: string; locale: Locale }) {
  const [i400, i700] = await fonts;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: color.surface,
          color: color.onSurface,
          padding: 80,
          borderLeft: `24px solid ${color.primary}`,
          fontFamily: "Inter",
        }}
      >
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: color.primary }}>{eyebrow}</div>
        <div style={{ display: "flex", fontSize: title.length > 60 ? 60 : 76, fontWeight: 700, lineHeight: 1.25 }}>{title}</div>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 400 }}>{site.name}</div>
      </div>
    ),
    {
      ...ogSize,
      fonts: [
        { name: "Inter", data: i400, weight: 400, style: "normal" },
        { name: "Inter", data: i700, weight: 700, style: "normal" },
      ],
    },
  );
}
