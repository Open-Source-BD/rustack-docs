"use client";

import type * as React from "react";
import { XIcon } from "@phosphor-icons/react";

import { DialogClose, Dialog, DialogContent, DialogTitle } from "@/components/expressive/dialog";
import { IconButton } from "@/components/expressive/icon-button";
import { useEnterTransition } from "@/components/docs/use-enter-transition";
import type { Dict } from "@/lib/i18n";
import type { Category } from "@/lib/playground/examples";
import type { Locale } from "@/lib/site";
import { ExampleGroups } from "./example-list";
import type { ExampleView } from "./playground";

/**
 * Below `lg`: all examples in a bottom sheet (modal, focus-trapped, Esc to close), focus starting on the
 * current one. The playground loads this module on first interaction with the ☰ button.
 */
export function ExampleSheet({
  open,
  onOpenChange,
  finalFocus,
  locale,
  examples,
  categories,
  current,
  visited,
  onChoose,
  dict,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The ☰ button: focus returns there on close (there is no `DialogTrigger`). */
  finalFocus: React.RefObject<HTMLElement | null>;
  locale: Locale;
  examples: ExampleView[];
  categories: { id: Category; title: Record<Locale, string> }[];
  current: string;
  visited: ReadonlySet<string>;
  /** Called with the chosen id; the caller closes the sheet. */
  onChoose: (id: string) => void;
  dict: Dict;
}) {
  const d = dict.pg;
  const shown = useEnterTransition(open);
  return (
    <Dialog open={shown} onOpenChange={onOpenChange}>
      <DialogContent
        finalFocus={finalFocus}
        initialFocus={() => document.querySelector<HTMLElement>('[data-slot="dialog"] [aria-current="true"]') ?? true}
        className="fixed inset-x-0 bottom-0 mx-auto max-h-[85dvh] w-full min-w-0 max-w-xl origin-bottom gap-0 rounded-b-none p-0 data-starting-style:translate-y-full data-starting-style:scale-y-100 data-ending-style:translate-y-full data-ending-style:scale-100"
      >
        <div className="flex items-center justify-between gap-2 ps-6 pe-3 pt-3 pb-2">
          <DialogTitle className="text-title-large">{d.openExamples}</DialogTitle>
          <DialogClose render={<IconButton aria-label={d.closeExamples} />}>
            <XIcon />
          </DialogClose>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <ExampleGroups idPrefix="pg-sheet" visitedLabel={d.visited} locale={locale} examples={examples} categories={categories} current={current} visited={visited} onChoose={onChoose} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
