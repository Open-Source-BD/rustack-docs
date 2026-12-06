"use client";

import * as React from "react";

/**
 * Base UI skips the enter transition of a popup that is already open when it
 * mounts. Lazily loaded dialogs mount at the moment they open, so hold `open`
 * back for one frame: the popup mounts closed, then opens with its transition.
 */
export function useEnterTransition(open: boolean) {
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return open && ready;
}
