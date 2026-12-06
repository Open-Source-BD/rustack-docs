"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { XIcon } from "@phosphor-icons/react/ssr";

import { IconButton } from "@/components/expressive/icon-button";
import { Sidebar } from "./sidebar";
import { useEnterTransition } from "./use-enter-transition";
import type { Locale } from "@/lib/site";

export type MobileNavLabels = { open: string; close: string; title: string };

/** The drawer itself (modal, focus-trapped, Esc to close); `MobileNav` loads this module on first interaction. */
export function MobileNavDrawer({
  locale,
  labels,
  open,
  onOpenChange,
  finalFocus,
}: {
  locale: Locale;
  labels: MobileNavLabels;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The menu button: focus returns there on close (there is no `Dialog.Trigger`). */
  finalFocus: React.RefObject<HTMLElement | null>;
}) {
  const shown = useEnterTransition(open);
  return (
    <BaseDialog.Root open={shown} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-scrim/32 transition-opacity spring-effects-default data-starting-style:opacity-0 data-ending-style:opacity-0" />
        <BaseDialog.Popup
          finalFocus={finalFocus}
          className="fixed inset-y-0 start-0 z-50 flex w-80 max-w-[85vw] flex-col overflow-y-auto rounded-e-shape-large bg-surface-container-low p-3 transition-transform spring-spatial-default data-starting-style:-translate-x-full data-ending-style:-translate-x-full"
        >
          <div className="flex items-center justify-between ps-3 pb-4">
            <BaseDialog.Title className="text-title-large text-on-surface">{labels.title}</BaseDialog.Title>
            <BaseDialog.Close render={<IconButton aria-label={labels.close} />}>
              <XIcon />
            </BaseDialog.Close>
          </div>
          <Sidebar locale={locale} onNavigate={() => onOpenChange(false)} />
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
