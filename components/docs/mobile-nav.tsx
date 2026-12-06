"use client";

import * as React from "react";
import { ListIcon } from "@phosphor-icons/react/ssr";

import { IconButton } from "@/components/expressive/icon-button";
import type { MobileNavLabels } from "./mobile-nav-drawer";
import { lazyLoader, useLazyDialog } from "./use-lazy-dialog";
import type { Locale } from "@/lib/site";

// The drawer (Base UI Dialog + the sidebar list) is fetched on first hover/focus of
// the menu button, or on open, so it stays out of the page's initial JS.
const loadDrawer = lazyLoader(() => import("./mobile-nav-drawer").then((m) => m.MobileNavDrawer));

/** Below `lg` the sidebar becomes a modal drawer (focus-trapped, Esc to close). */
export function MobileNav({ locale, labels }: { locale: Locale; labels: MobileNavLabels }) {
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  // Once loaded, the drawer stays mounted so the exit transition plays.
  const { Dialog: MobileNavDrawer, open, setOpen, show, preload } = useLazyDialog(loadDrawer, triggerRef);
  return (
    <>
      <IconButton
        ref={triggerRef}
        aria-label={labels.open}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="lg:hidden"
        onClick={show}
        onPointerEnter={preload}
        onFocus={preload}
      >
        <ListIcon />
      </IconButton>
      {MobileNavDrawer && (
        <MobileNavDrawer locale={locale} labels={labels} open={open} onOpenChange={setOpen} finalFocus={triggerRef} />
      )}
    </>
  );
}
