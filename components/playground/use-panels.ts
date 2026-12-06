"use client";

import * as React from "react";

import { PANELS_KEY, parsePanels, type PanelState } from "@/lib/playground/workbench";

type Panel = "examples" | "schema";

/** `<html data-pg-examples>` / `data-pg-schema`, set before first paint by panelPrefsScript(). */
const ATTR: Record<Panel, "pgExamples" | "pgSchema"> = { examples: "pgExamples", schema: "pgSchema" };

/** The schema panel is open by default from `xl` (80rem), matching the CSS defaults. */
const WIDE_QUERY = "(min-width: 80rem)";

function subscribePanels(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-pg-examples", "data-pg-schema"] });
  return () => observer.disconnect();
}

function readPanel(panel: Panel): PanelState | undefined {
  const value = document.documentElement.dataset[ATTR[panel]];
  return value === "open" || value === "closed" ? value : undefined;
}

/** Below `lg` (64rem) the workbench is the tabbed small-screen layout. */
const NARROW_QUERY = "(width < 64rem)";

function subscribeWide(onChange: () => void) {
  const query = matchMedia(WIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function subscribeNarrow(onChange: () => void) {
  const query = matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** True from `xl` up, false on the server and during hydration. */
export function useWideScreen(): boolean {
  return React.useSyncExternalStore(subscribeWide, () => matchMedia(WIDE_QUERY).matches, () => false);
}

/** True below `lg`, false on the server and during hydration. */
export function useNarrowScreen(): boolean {
  return React.useSyncExternalStore(subscribeNarrow, () => matchMedia(NARROW_QUERY).matches, () => false);
}

/**
 * Panel open/closed choices. `undefined` means no stored choice: the CSS default applies
 * (examples open; schema open from `xl`). `toggle` writes the `<html>` attribute, which
 * the layout's CSS reads, and remembers the choice in localStorage.
 */
export function usePanels(): {
  examples: PanelState | undefined;
  schema: PanelState | undefined;
  toggle(panel: Panel): void;
} {
  const examples = React.useSyncExternalStore(subscribePanels, () => readPanel("examples"), () => undefined);
  const schema = React.useSyncExternalStore(subscribePanels, () => readPanel("schema"), () => undefined);

  // The inline script only runs on a full page load; after a client-side navigation apply stored prefs here.
  React.useEffect(() => {
    if (readPanel("examples") || readPanel("schema")) return;
    let stored: ReturnType<typeof parsePanels> = {};
    try {
      stored = parsePanels(localStorage.getItem(PANELS_KEY));
    } catch {}
    const data = document.documentElement.dataset;
    if (stored.examples) data.pgExamples = stored.examples;
    if (stored.schema) data.pgSchema = stored.schema;
  }, []);

  // `data-pg-animate` turns the rails' width transition on; only a toggle sets it, so a stored state never animates in.
  React.useEffect(() => () => void delete document.documentElement.dataset.pgAnimate, []);

  const toggle = React.useCallback((panel: Panel) => {
    const current = readPanel(panel) ?? (panel === "schema" && !matchMedia(WIDE_QUERY).matches ? "closed" : "open");
    const next: PanelState = current === "open" ? "closed" : "open";
    document.documentElement.dataset.pgAnimate = "";
    document.documentElement.dataset[ATTR[panel]] = next;
    try {
      const stored = parsePanels(localStorage.getItem(PANELS_KEY));
      localStorage.setItem(PANELS_KEY, JSON.stringify({ ...stored, [panel]: next }));
    } catch {}
  }, []);

  return { examples, schema, toggle };
}
