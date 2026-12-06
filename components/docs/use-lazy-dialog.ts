"use client";

import * as React from "react";

/**
 * Wraps a dynamic `import()` so concurrent calls share one request and a failed
 * request (offline, stale chunks after a redeploy) is forgotten: the next call retries.
 */
export function lazyLoader<T>(load: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  return () =>
    (pending ??= load().catch((error: unknown) => {
      pending = undefined;
      throw error;
    }));
}

/**
 * Open state for a dialog whose code is loaded on first interaction.
 *
 * `show()` opens it, loading the component first if needed. The component is only
 * rendered once its module has resolved (no Suspense, nothing throws during render),
 * so a failed load leaves the page intact: the dialog stays closed, focus goes back to
 * `restoreFocus`, and the next `show()` retries the import. `preload()` warms the
 * request on hover/focus.
 */
export function useLazyDialog<C>(load: () => Promise<C>, restoreFocus: React.RefObject<HTMLElement | null>) {
  const [Dialog, setDialog] = React.useState<C | null>(null);
  const [open, setOpen] = React.useState(false);

  const show = React.useCallback(() => {
    setOpen(true);
    load().then(
      (component) => setDialog(() => component),
      (error: unknown) => {
        console.error("Failed to load dialog; it will retry on the next open.", error);
        setOpen(false);
        restoreFocus.current?.focus();
      },
    );
  }, [load, restoreFocus]);

  const preload = React.useCallback(() => {
    load().catch(() => {}); // a failed preload is retried on open
  }, [load]);

  return { Dialog, open, setOpen, show, preload };
}
