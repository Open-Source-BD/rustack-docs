"use client";

import * as React from "react";
import Link from "next/link";
import { CaretDownIcon, CheckIcon, CopyIcon, DownloadSimpleIcon, PlayIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import { Tab, Tabs, TabsList } from "@/components/expressive/tabs";
import { Tooltip } from "@/components/expressive/tooltip";
import { cn } from "@/lib/expressive/utils";
import type { Dict } from "@/lib/i18n";
import type { toEntities } from "@/lib/schema-designer/generate";
import { clampDrawer, DRAWER_DEFAULT_SHARE, drawerKeyHeight } from "@/lib/schema-designer/workbench";
import type { Locale } from "@/lib/site";
import { CodeView, type CodeLanguage } from "./code-view";
import { setDrawerHeight, storedDrawerHeight } from "./use-sd-panels";

export type OutputTab = "sql" | "migration" | "entities" | "json";

export function downloadFile(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function base64url(text: string) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Height of the area holding the canvas and the drawer (the drawer's containing block). */
const workbenchHeight = (drawer: HTMLElement | null) => drawer?.parentElement?.getBoundingClientRect().height ?? 0;

/** The drawer height in force: the stored one, else the 40% default, clamped to the workbench. */
function currentHeight(drawer: HTMLElement | null) {
  const workbench = workbenchHeight(drawer);
  return clampDrawer(storedDrawerHeight() ?? workbench * DRAWER_DEFAULT_SHARE, workbench);
}

/**
 * Generated code. From `lg` it is a bottom drawer in the canvas column: a resize handle (`role="separator"`,
 * arrows ±24px, Home/End = min/max, or drag), a header row with the tabs, actions and a collapse chevron, then the
 * code. Its height is the `--sd-drawer` variable on `<html>` (stored; set before first paint), clamped by CSS to
 * 160px…60% of the workbench; collapsed (`<html data-sd-drawer=collapsed>`) it is just the 48px header row (plus 8px below it).
 * Below `lg` it is the Code tab's panel and fills it.
 */
export function CodeDrawer({
  id,
  locale,
  dict,
  sql,
  migration,
  entities,
  json,
  hasErrors,
  collapsed,
  onCollapsedChange,
  mobile,
  tabPanelOf,
  className,
}: {
  id?: string;
  locale: Locale;
  dict: Dict;
  sql: string;
  migration: string;
  entities: ReturnType<typeof toEntities>;
  json: string;
  hasErrors: boolean;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  /** Below lg: the Code tab's panel (no handle, no collapse). */
  mobile: boolean;
  /** Below lg: the id of the tab this drawer is the panel of. */
  tabPanelOf?: string;
  className?: string;
}) {
  const d = dict.sd;
  const [tab, setTab] = React.useState<OutputTab>("sql");
  const [entityFile, setEntityFile] = React.useState(0);
  const [copied, setCopied] = React.useState(false);
  const section = React.useRef<HTMLElement>(null);
  const [height, setHeight] = React.useState<{ now: number; max: number }>({ now: 0, max: 0 });
  const folded = collapsed && !mobile;

  // The handle's aria-valuenow/max follow the height in force (it changes with the window, too).
  const measure = React.useCallback(() => {
    const el = section.current;
    if (!el) return;
    const workbench = workbenchHeight(el);
    setHeight((cur) => {
      const next = { now: currentHeight(el), max: clampDrawer(workbench, workbench) };
      return cur.now === next.now && cur.max === next.max ? cur : next;
    });
  }, []);
  React.useEffect(() => {
    const parent = section.current?.parentElement;
    if (!parent || mobile) return;
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [measure, mobile]);

  const resize = (px: number, persist: boolean) => {
    setDrawerHeight(px, persist);
    measure();
  };

  const onHandleKey = (e: React.KeyboardEvent) => {
    const next = drawerKeyHeight(e.key, currentHeight(section.current), workbenchHeight(section.current));
    if (next === null) return;
    e.preventDefault();
    document.documentElement.dataset.sdAnimate = "";
    resize(next, true);
  };

  const onHandlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    handle.focus();
    const root = document.documentElement;
    root.dataset.sdDragging = "";
    const parent = section.current?.parentElement;
    const at = (clientY: number) => {
      const box = parent!.getBoundingClientRect();
      return clampDrawer(box.bottom - clientY, box.height);
    };
    const move = (ev: PointerEvent) => resize(at(ev.clientY), false);
    const end = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      delete root.dataset.sdDragging;
      resize(at(ev.clientY), true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };

  const file = entities[Math.min(entityFile, entities.length - 1)];
  const output: { code: string; language: CodeLanguage; filename: string } =
    tab === "sql"
      ? { code: sql, language: "sql", filename: "schema.sql" }
      : tab === "migration"
        ? { code: migration, language: "rust", filename: "m20260101_000001_create_schema.rs" }
        : tab === "entities"
          ? { code: file?.content ?? "", language: "rust", filename: file?.path.split("/").pop() ?? "mod.rs" }
          : { code: json, language: "json", filename: "schema.json" };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <section
      ref={section}
      id={id}
      role={tabPanelOf ? "tabpanel" : undefined}
      aria-labelledby={tabPanelOf ?? "sd-output"}
      data-sd-drawer
      className={cn(
        // `nokey`: Backspace / Delete on a focused tab or button here never deletes the selected table.
        "nokey relative flex min-h-0 flex-col bg-surface",
        mobile
          ? "flex-1"
          : [
              "shrink-0 border-t border-outline-variant/60",
              "h-[clamp(160px,var(--sd-drawer,40%),60%)]",
              // Collapsed: the 1px top border + the 48px header row + 8px below it, so the tabs' underline and the
              // chevron's state layer sit inside the drawer and nothing overflows it (an overflow would make the
              // workbench scrollable). Keep in step with the header row's h-12.
              "[[data-sd-drawer=collapsed]_&]:h-[calc(3.5rem+1px)]",
              // Height animates after a user action only (never on load), and never while dragging.
              "motion-safe:[[data-sd-animate]_&]:[transition:height_200ms_cubic-bezier(.2,0,0,1)] [[data-sd-dragging]_&]:transition-none!",
            ],
        className,
      )}
    >
      <h2 id="sd-output" className="sr-only">
        {d.output}
      </h2>
      {!mobile && !folded && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={d.resizeCode}
          aria-controls="sd-output-body"
          aria-valuemin={160}
          aria-valuemax={height.max || undefined}
          aria-valuenow={height.now || undefined}
          tabIndex={0}
          onKeyDown={onHandleKey}
          onPointerDown={onHandlePointerDown}
          onFocus={measure}
          className="group/handle focus-ring absolute inset-x-0 -top-1.5 z-10 flex h-3 cursor-row-resize touch-none items-center justify-center outline-none"
        >
          <span aria-hidden="true" className="h-1 w-10 rounded-pill bg-outline-variant motion-safe:transition-colors group-hover/handle:bg-outline group-focus-visible/handle:bg-primary" />
        </div>
      )}

      {/* Header row: tabs, actions, collapse chevron (48px; all that shows while collapsed). */}
      <div className={cn("flex h-12 shrink-0 items-center gap-1 ps-2 pe-2", mobile && "ps-0 pe-0")}>
        <div className="min-w-0 flex-1">
          {/* Choosing a tab (click or arrow keys) opens a collapsed drawer; the onClicks cover the tab already chosen. */}
          <Tabs
            value={tab}
            onValueChange={(v) => {
              setTab(v as OutputTab);
              if (folded) onCollapsedChange(false);
            }}
          >
            <TabsList aria-label={d.output} variant="secondary" scrollable className="border-b-0 [&>[data-slot=tab]]:h-12 [&>[data-slot=tab]]:px-3">
              <Tab value="sql" onClick={() => folded && onCollapsedChange(false)}>
                {d.sql}
              </Tab>
              <Tab value="migration" onClick={() => folded && onCollapsedChange(false)}>
                {d.migration}
              </Tab>
              <Tab value="entities" onClick={() => folded && onCollapsedChange(false)}>
                {d.entities}
              </Tab>
              <Tab value="json" onClick={() => folded && onCollapsedChange(false)}>
                {d.json}
              </Tab>
            </TabsList>
          </Tabs>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {tab === "sql" && (
            <Link
              href={`/${locale}/playground/#empty=1&sql=${base64url(sql)}`}
              aria-disabled={hasErrors}
              title={d.openInPlayground}
              className={cn(
                "state-layer focus-ring me-1 inline-flex h-9 items-center gap-2 rounded-pill bg-secondary-container px-3.5 text-label-large text-on-secondary-container [--ex-control-height:2.25rem]",
                hasErrors && "pointer-events-none opacity-(--ex-disabled-content)",
              )}
            >
              <PlayIcon aria-hidden="true" weight="fill" className="size-4" />
              <span className="@max-3xl:sr-only">{d.openInPlayground}</span>
            </Link>
          )}
          <Tooltip content={copied ? d.copied : d.copy}>
            <IconButton aria-label={copied ? d.copied : d.copy} onClick={copy} className="[&_svg]:size-5">
              {copied ? <CheckIcon /> : <CopyIcon />}
            </IconButton>
          </Tooltip>
          <Tooltip content={d.download}>
            <IconButton aria-label={d.download} onClick={() => downloadFile(output.filename, output.code)} className="[&_svg]:size-5">
              <DownloadSimpleIcon />
            </IconButton>
          </Tooltip>
          {!mobile && (
            <Tooltip content={folded ? d.expandCode : d.collapseCode}>
              <IconButton
                aria-label={folded ? d.expandCode : d.collapseCode}
                aria-expanded={!folded}
                aria-controls="sd-output-body"
                onClick={() => onCollapsedChange(!folded)}
                className="[&_svg]:size-5"
              >
                <CaretDownIcon className={cn("motion-safe:transition-transform motion-safe:duration-200", folded && "rotate-180")} />
              </IconButton>
            </Tooltip>
          )}
        </div>
      </div>

      <div
        id="sd-output-body"
        inert={folded}
        // clip: the body shrinks to nothing while the drawer folds; its padded content is cut off here, never spilling
        // below the drawer (an overflow would make the workbench scrollable).
        className={cn("flex min-h-0 flex-1 flex-col overflow-clip", folded && "invisible")}
      >
        {/* 10px under the tabs, 14px at the sides and bottom (the playground's output rhythm). */}
        <div className={cn("flex min-h-0 flex-1 flex-col gap-2 px-3.5 pt-2.5 pb-3.5", mobile && "px-0 pb-0")}>
          {tab === "entities" && entities.length > 0 && (
            <label className="flex items-center gap-2 text-label-medium text-on-surface-variant">
              {d.file}
              <select
                className="focus-ring h-9 min-w-0 rounded-shape-small border border-outline-variant bg-surface-container-low px-2 font-mono text-body-small text-on-surface"
                value={Math.min(entityFile, entities.length - 1)}
                onChange={(e) => setEntityFile(Number(e.target.value))}
              >
                {entities.map((f, i) => (
                  <option key={f.path} value={i}>
                    {f.path}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div data-sd-code-panel className="min-h-0 flex-1 overflow-hidden rounded-shape-large ring-1 ring-outline-variant/60">
            <CodeView code={output.code} language={output.language} label={`${d.output}: ${output.filename}`} />
          </div>
        </div>
      </div>
    </section>
  );
}
