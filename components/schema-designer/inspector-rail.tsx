"use client";

import { SidebarSimpleIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import { cn } from "@/lib/expressive/utils";
import type { Dict } from "@/lib/i18n";
import type { SdPanelState } from "@/lib/schema-designer/workbench";

const BODY_ID = "sd-inspector-body";

// Closed when <html data-sd-inspector=closed>, or below `xl` unless opened (the same rules as the workbench grid's
// --sd-inspector), so the CSS is right before React runs.
const CLOSED_FADE = "[[data-sd-inspector=closed]_&]:opacity-0 max-xl:[:root:not([data-sd-inspector=open])_&]:opacity-0";
const CLOSED_HIDDEN = "[[data-sd-inspector=closed]_&]:invisible max-xl:[:root:not([data-sd-inspector=open])_&]:invisible";

/**
 * Desktop right rail hosting the Inspector. Its width comes from the workbench grid (320px open, a 56px rail
 * closed; closed by default below `xl`; set by CSS before first paint); the body keeps its open width and fades, and is out of the focus
 * order while closed.
 */
export function InspectorRail({ state, onToggle, dict, children }: { state: SdPanelState; onToggle: () => void; dict: Dict; children: React.ReactNode }) {
  const d = dict.sd;
  const closed = state === "closed";
  return (
    <aside aria-labelledby="sd-inspector" className="nokey flex min-h-0 flex-col overflow-clip border-s border-outline-variant/60 bg-surface">
      {/* Closed (56px rail), the toggle sits centred: 10px start padding + 36px button. */}
      <div className="flex h-14 shrink-0 items-center gap-2 ps-2.5 pe-4">
        <IconButton
          size="xs"
          onClick={onToggle}
          aria-expanded={!closed}
          aria-controls={BODY_ID}
          aria-label={closed ? d.expandInspector : d.collapseInspector}
          title={closed ? d.expandInspector : d.collapseInspector}
          className="w-9 [--ex-control-height:2.25rem]"
        >
          <SidebarSimpleIcon className="-scale-x-100 rtl:scale-x-100" />
        </IconButton>
        <h2
          id="sd-inspector"
          className={cn("min-w-0 truncate text-title-small whitespace-nowrap text-on-surface motion-safe:transition-opacity motion-safe:duration-180", CLOSED_FADE)}
        >
          {d.inspector}
        </h2>
      </div>
      <div
        id={BODY_ID}
        inert={closed}
        className={cn(
          // `relative`: absolutely positioned descendants (sr-only text) are contained here, not by <body>, so they never
          // make the document scrollable.
          "relative min-h-0 min-w-[calc(20rem-1px)] flex-1 overflow-y-auto px-4 pt-1 pb-5",
          "motion-safe:[transition:opacity_180ms,visibility_180ms]",
          CLOSED_HIDDEN,
          CLOSED_FADE,
        )}
      >
        {children}
      </div>
    </aside>
  );
}
