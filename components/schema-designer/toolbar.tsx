"use client";

import * as React from "react";
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  CaretDownIcon,
  CloudCheckIcon,
  DotsThreeVerticalIcon,
  DownloadSimpleIcon,
  GraphIcon,
  InfoIcon,
  PlusIcon,
  SquaresFourIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react";

import { Button } from "@/components/expressive/button";
import { IconButton } from "@/components/expressive/icon-button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/expressive/menu";
import { Tooltip } from "@/components/expressive/tooltip";
import { cn } from "@/lib/expressive/utils";
import type { Dict } from "@/lib/i18n";
import { templates } from "@/lib/schema-designer/templates";
import type { Locale } from "@/lib/site";
import { countLabel, templateTableCounts } from "./tables-rail";

/** A text button in the toolbar: 40px, pill, no container. */
export const TOOL =
  "state-layer focus-ring inline-flex h-10 shrink-0 items-center gap-2 rounded-pill px-3 text-label-large text-on-surface [--ex-control-height:2.5rem] disabled:opacity-(--ex-disabled-content) [&_svg]:size-5 [&_svg]:shrink-0";

/**
 * The one-row bar over the canvas: title, the "Saved in this browser" badge and an ⓘ with the lead on the
 * left; Add table · Templates · Auto layout · undo/redo · More on the right. Labels give way to icons as the
 * canvas column narrows (container queries on the column), and the row wraps on small screens.
 */
export function HeaderBar({
  locale,
  dict,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAddTable,
  onLoadTemplate,
  onAutoLayout,
  onImport,
  onExport,
}: {
  locale: Locale;
  dict: Dict;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAddTable: () => void;
  onLoadTemplate: (id: string) => void;
  onAutoLayout: () => void;
  onImport: (file: File) => void;
  onExport: () => void;
}) {
  const d = dict.sd;
  const fileInput = React.useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-outline-variant/60 px-3 py-2 sm:px-4 lg:py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <h1 className="truncate text-title-large text-on-surface @max-4xl:text-title-medium">{d.title}</h1>
        <span
          className="inline-flex shrink-0 items-center gap-1.5 rounded-pill bg-surface-container-high px-2 py-1 text-label-medium text-on-surface-variant @5xl:px-2.5 @5xl:py-0.5"
          title={d.saved}
        >
          <CloudCheckIcon aria-hidden="true" className="size-4" />
          <span className="max-sm:sr-only lg:@max-5xl:sr-only">{d.saved}</span>
        </span>
        <Tooltip content={d.lead} className="max-w-80">
          <IconButton size="xs" aria-label={d.about} aria-description={d.lead} className="[&_svg]:size-4.5">
            <InfoIcon />
          </IconButton>
        </Tooltip>
      </div>

      <div role="toolbar" aria-label={d.title} className="ms-auto flex flex-wrap items-center gap-0.5 @md:gap-1">
        <Tooltip content={d.addTable}>
          <Button icon={<PlusIcon />} onClick={onAddTable} aria-label={d.addTable} className="@max-3xl:px-2.5">
            <span className="@max-3xl:sr-only">{d.addTable}</span>
          </Button>
        </Tooltip>

        <Menu>
          <MenuTrigger className={cn(TOOL, "data-popup-open:bg-secondary-container data-popup-open:text-on-secondary-container")}>
            <SquaresFourIcon aria-hidden="true" className="@max-md:hidden" />
            {d.templates}
            <CaretDownIcon aria-hidden="true" className="size-4!" />
          </MenuTrigger>
          <MenuContent align="end" className="min-w-56">
            {templates.map((tpl) => (
              <MenuItem
                key={tpl.id}
                onClick={() => onLoadTemplate(tpl.id)}
                supportingText={countLabel(templateTableCounts[tpl.id] ?? 0, d.tableCountOne, d.tableCount)}
              >
                {tpl.title[locale]}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>

        <Tooltip content={d.autoLayout}>
          <button type="button" className={TOOL} onClick={onAutoLayout} aria-label={d.autoLayout}>
            <GraphIcon aria-hidden="true" />
            <span className="@max-4xl:hidden">{d.autoLayout}</span>
          </button>
        </Tooltip>

        <div role="group" aria-label={d.historyGroup} className="flex items-center rounded-pill bg-surface-container-low">
          <Tooltip content={`${d.undo} (Ctrl+Z)`}>
            <IconButton aria-label={d.undo} aria-keyshortcuts="Control+Z Meta+Z" disabled={!canUndo} onClick={onUndo} className="[&_svg]:size-5">
              <ArrowCounterClockwiseIcon />
            </IconButton>
          </Tooltip>
          <Tooltip content={`${d.redo} (Ctrl+Shift+Z)`}>
            <IconButton aria-label={d.redo} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z" disabled={!canRedo} onClick={onRedo} className="[&_svg]:size-5">
              <ArrowClockwiseIcon />
            </IconButton>
          </Tooltip>
        </div>

        <Menu>
          <MenuTrigger
            aria-label={d.more}
            title={d.more}
            className={cn(TOOL, "w-10 justify-center px-0 data-popup-open:bg-secondary-container data-popup-open:text-on-secondary-container")}
          >
            <DotsThreeVerticalIcon aria-hidden="true" weight="bold" />
          </MenuTrigger>
          <MenuContent align="end" className="min-w-48">
            <MenuItem icon={<UploadSimpleIcon />} onClick={() => fileInput.current?.click()}>
              {d.importJson}
            </MenuItem>
            <MenuItem icon={<DownloadSimpleIcon />} onClick={onExport}>
              {d.exportJson}
            </MenuItem>
          </MenuContent>
        </Menu>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImport(f);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
