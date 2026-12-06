"use client";

import * as React from "react";

import { SD_PANELS_KEY, parseSdPanels, type SdPanelState, type SdPanels } from "@/lib/schema-designer/workbench";

export type Rail = "tables" | "inspector";

/** `<html data-sd-tables>` / `data-sd-inspector`, set before first paint by sdPanelPrefsScript. */
const ATTR: Record<Rail, "sdTables" | "sdInspector"> = { tables: "sdTables", inspector: "sdInspector" };

/** The Inspector is open by default from `xl` (80rem), like the playground's schema rail; the CSS defaults match. */
const WIDE_QUERY = "(min-width: 80rem)";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-sd-tables", "data-sd-inspector", "data-sd-drawer"] });
  const wide = matchMedia(WIDE_QUERY);
  wide.addEventListener("change", onChange);
  return () => {
    observer.disconnect();
    wide.removeEventListener("change", onChange);
  };
}

/** The stored choice on `<html>`, or undefined when there is none (the CSS default applies). */
const storedRail = (rail: Rail): SdPanelState | undefined => {
  const value = document.documentElement.dataset[ATTR[rail]];
  return value === "open" || value === "closed" ? value : undefined;
};

/**
 * A rail's state: the stored choice, else the CSS default. Tables is open by default; the Inspector is open by
 * default only from `xl`, so a 1024–1279px window keeps a roomy canvas.
 */
function readRail(rail: Rail): SdPanelState {
  return storedRail(rail) ?? (rail === "inspector" && !matchMedia(WIDE_QUERY).matches ? "closed" : "open");
}

/** Rails opened by `reveal` (not stored). */
const revealed = new Set<Rail>();

const readCollapsed = () => document.documentElement.dataset.sdDrawer === "collapsed";

function store(patch: SdPanels) {
  try {
    const stored = parseSdPanels(localStorage.getItem(SD_PANELS_KEY));
    localStorage.setItem(SD_PANELS_KEY, JSON.stringify({ ...stored, ...patch }));
  } catch {}
}

/** Turns on the rails' and drawer's transitions; only a user action sets it, so stored state never animates in. */
const animate = () => (document.documentElement.dataset.sdAnimate = "");

/** The drawer height the user chose (px), or undefined for the CSS default (40% of the workbench). */
export function storedDrawerHeight(): number | undefined {
  const value = parseFloat(document.documentElement.style.getPropertyValue("--sd-drawer"));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Sets the drawer height variable on `<html>` (read by the drawer's CSS); `persist` also stores it. */
export function setDrawerHeight(px: number, persist: boolean) {
  document.documentElement.style.setProperty("--sd-drawer", `${Math.round(px)}px`);
  if (persist) store({ drawer: Math.round(px) });
}

/**
 * Rail open/closed choices and the drawer's collapsed state. They live on `<html>` (the workbench's CSS reads
 * them) and in localStorage, so a reload paints them before React runs.
 */
export function useSdPanels(): {
  tables: SdPanelState;
  inspector: SdPanelState;
  drawerCollapsed: boolean;
  toggle(rail: Rail): void;
  /**
   * Opens a rail that is closed only by default (no stored choice) for this page view, without storing it; returns
   * whether it opened. A rail the user closed stays closed.
   */
  reveal(rail: Rail): boolean;
  setDrawerCollapsed(collapsed: boolean): void;
} {
  const tables = React.useSyncExternalStore(subscribe, () => readRail("tables"), () => "open" as const);
  const inspector = React.useSyncExternalStore(subscribe, () => readRail("inspector"), () => "open" as const);
  const drawerCollapsed = React.useSyncExternalStore(subscribe, readCollapsed, () => false);

  // The inline script only runs on a full page load; after a client-side navigation apply stored prefs here.
  React.useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.sdTables || root.dataset.sdInspector || root.dataset.sdDrawer || storedDrawerHeight()) return;
    let stored: SdPanels = {};
    try {
      stored = parseSdPanels(localStorage.getItem(SD_PANELS_KEY));
    } catch {}
    if (stored.tables) root.dataset.sdTables = stored.tables;
    if (stored.inspector) root.dataset.sdInspector = stored.inspector;
    if (stored.drawerCollapsed) root.dataset.sdDrawer = "collapsed";
    if (stored.drawer) setDrawerHeight(stored.drawer, false);
  }, []);

  React.useEffect(
    () => () => {
      const root = document.documentElement;
      delete root.dataset.sdAnimate;
      // A rail revealed for this page view only goes back to its default (a later visit is roomy again).
      for (const rail of revealed) {
        let stored: SdPanels = {};
        try {
          stored = parseSdPanels(localStorage.getItem(SD_PANELS_KEY));
        } catch {}
        if (!stored[rail]) delete root.dataset[ATTR[rail]];
      }
      revealed.clear();
    },
    [],
  );

  const toggle = React.useCallback((rail: Rail) => {
    const next: SdPanelState = readRail(rail) === "open" ? "closed" : "open";
    animate();
    document.documentElement.dataset[ATTR[rail]] = next;
    revealed.delete(rail);
    store({ [rail]: next });
  }, []);

  const reveal = React.useCallback((rail: Rail) => {
    if (storedRail(rail) || readRail(rail) === "open") return false;
    animate();
    document.documentElement.dataset[ATTR[rail]] = "open";
    revealed.add(rail);
    return true;
  }, []);

  const setDrawerCollapsed = React.useCallback((collapsed: boolean) => {
    if (readCollapsed() === collapsed) return;
    animate();
    if (collapsed) document.documentElement.dataset.sdDrawer = "collapsed";
    else delete document.documentElement.dataset.sdDrawer;
    store({ drawerCollapsed: collapsed });
  }, []);

  return { tables, inspector, drawerCollapsed, toggle, reveal, setDrawerCollapsed };
}
