"use client";

import * as React from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { ListIcon, XIcon } from "@phosphor-icons/react/ssr";

import { IconButton } from "@/components/expressive/icon-button";
import { Sidebar } from "./sidebar";
import type { Locale } from "@/lib/site";

/** Below `lg` the sidebar becomes a modal drawer (focus-trapped, Esc to close). */
export function MobileNav({ locale, labels }: { locale: Locale; labels: { open: string; close: string; title: string } }) {
  const [open, setOpen] = React.useState(false);
  return (
    <BaseDialog.Root open={open} onOpenChange={setOpen}>
      <BaseDialog.Trigger render={<IconButton aria-label={labels.open} className="lg:hidden" />}>
        <ListIcon />
      </BaseDialog.Trigger>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-scrim/32 transition-opacity spring-effects-default data-starting-style:opacity-0 data-ending-style:opacity-0" />
        <BaseDialog.Popup className="fixed inset-y-0 start-0 z-50 flex w-80 max-w-[85vw] flex-col overflow-y-auto rounded-e-shape-large bg-surface-container-low p-3 transition-transform spring-spatial-default data-starting-style:-translate-x-full data-ending-style:-translate-x-full">
          <div className="flex items-center justify-between ps-3 pb-4">
            <BaseDialog.Title className="text-title-large text-on-surface">{labels.title}</BaseDialog.Title>
            <BaseDialog.Close render={<IconButton aria-label={labels.close} />}>
              <XIcon />
            </BaseDialog.Close>
          </div>
          <Sidebar locale={locale} onNavigate={() => setOpen(false)} />
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
