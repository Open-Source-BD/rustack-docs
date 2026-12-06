"use client";

import dynamic from "next/dynamic";

import type { Dict } from "@/lib/i18n";
import type { Locale } from "@/lib/site";

/**
 * The designer reads the saved schema from localStorage on first render, so it
 * renders only in the browser (no server HTML to mismatch).
 */
const SchemaDesigner = dynamic(() => import("./designer").then((m) => m.SchemaDesigner), {
  ssr: false,
  // Same height as the workbench, so nothing shifts when it arrives.
  loading: () => <div className="grid h-[calc(100dvh-4rem-1px)] place-items-center text-body-medium text-on-surface-variant">…</div>,
});

export function DesignerLoader(props: { locale: Locale; dict: Dict }) {
  return <SchemaDesigner {...props} />;
}
