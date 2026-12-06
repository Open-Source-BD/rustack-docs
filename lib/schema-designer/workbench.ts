// Pure, DOM-free logic for the schema designer workbench (rails and code drawer).

export type SdPanelState = "open" | "closed";

export interface SdPanels {
  tables?: SdPanelState;
  inspector?: SdPanelState;
  /** Code drawer height in px (clamped against the workbench when applied). */
  drawer?: number;
  drawerCollapsed?: boolean;
}

export const SD_PANELS_KEY = "rustack.schemaDesigner.panels";

/** Smallest drawer height (px); its largest is this share of the workbench. */
export const DRAWER_MIN = 160;
export const DRAWER_MAX_SHARE = 0.6;
/** Default drawer height as a share of the workbench (CSS default, before any stored height). */
export const DRAWER_DEFAULT_SHARE = 0.4;
/** Keyboard step of the drawer's resize handle. */
export const DRAWER_STEP = 24;

/** Drawer height clamped to 160px … 60% of the workbench (the area holding the canvas and the drawer). */
export function clampDrawer(height: number, workbench: number): number {
  const max = Math.max(DRAWER_MIN, Math.round(workbench * DRAWER_MAX_SHARE));
  if (!Number.isFinite(height)) return DRAWER_MIN;
  return Math.min(max, Math.max(DRAWER_MIN, Math.round(height)));
}

/** The resize handle's keys: ArrowUp/ArrowDown ±24px, Home = min, End = max; null for any other key. */
export function drawerKeyHeight(key: string, height: number, workbench: number): number | null {
  switch (key) {
    case "ArrowUp":
      return clampDrawer(height + DRAWER_STEP, workbench);
    case "ArrowDown":
      return clampDrawer(height - DRAWER_STEP, workbench);
    case "Home":
      return clampDrawer(0, workbench);
    case "End":
      return clampDrawer(workbench, workbench);
    default:
      return null;
  }
}

export function parseSdPanels(raw: string | null): SdPanels {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const valid = (v: unknown): v is SdPanelState => v === "open" || v === "closed";
  const { tables, inspector, drawer, drawerCollapsed } = data as Record<string, unknown>;
  const out: SdPanels = {};
  if (valid(tables)) out.tables = tables;
  if (valid(inspector)) out.inspector = inspector;
  if (typeof drawer === "number" && Number.isFinite(drawer) && drawer > 0) out.drawer = drawer;
  if (typeof drawerCollapsed === "boolean") out.drawerCollapsed = drawerCollapsed;
  return out;
}

/**
 * Source of a self-contained IIFE (uses globals `document` and `localStorage`) applying stored prefs before first
 * paint: `<html data-sd-tables data-sd-inspector data-sd-drawer=collapsed>` and the `--sd-drawer` height variable.
 */
export const sdPanelPrefsScript = `(function(){try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(SD_PANELS_KEY)})||"{}");if(!p||typeof p!=="object")return;var e=document.documentElement,d=e.dataset;if(p.tables==="open"||p.tables==="closed")d.sdTables=p.tables;if(p.inspector==="open"||p.inspector==="closed")d.sdInspector=p.inspector;if(p.drawerCollapsed===true)d.sdDrawer="collapsed";if(typeof p.drawer==="number"&&isFinite(p.drawer)&&p.drawer>0)e.style.setProperty("--sd-drawer",Math.round(p.drawer)+"px");}catch(x){}})();`;
