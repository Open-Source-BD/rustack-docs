"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { ListIcon } from "@phosphor-icons/react/ssr";

import { IconButton } from "@/components/expressive/icon-button";
import type { MobileNavLabels } from "./mobile-nav-drawer";
import type { Locale } from "@/lib/site";

// The drawer (Base UI Dialog + the sidebar list) is fetched on first hover/focus of
// the menu button, or on open, so it stays out of the page's initial JS.
const loadDrawer = () => import("./mobile-nav-drawer");
const MobileNavDrawer = dynamic(() => loadDrawer().then((m) => m.MobileNavDrawer), { ssr: false });
const preload = () => void loadDrawer().catch(() => {}); // a failed preload retries on open

/** Below `lg` the sidebar becomes a modal drawer (focus-trapped, Esc to close). */
export function MobileNav({ locale, labels }: { locale: Locale; labels: MobileNavLabels }) {
  const [open, setOpen] = React.useState(false);
  // Mount the drawer on first open and keep it mounted so the exit transition plays.
  const [mounted, setMounted] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  return (
    <>
      <IconButton
        ref={triggerRef}
        aria-label={labels.open}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="lg:hidden"
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
        onPointerEnter={preload}
        onFocus={preload}
      >
        <ListIcon />
      </IconButton>
      {mounted && (
        <MobileNavDrawer locale={locale} labels={labels} open={open} onOpenChange={setOpen} finalFocus={triggerRef} />
      )}
    </>
  );
}
