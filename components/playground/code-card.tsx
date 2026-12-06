"use client";

import * as React from "react";
import { CheckIcon, CopyIcon } from "@phosphor-icons/react";

import { IconButton } from "@/components/expressive/icon-button";
import { cn } from "@/lib/expressive/utils";

/**
 * The SQL and SeaORM panes: a framed card with a 40px header (name, a muted label, extra `actions`, then
 * Copy) and a body that fills the rest. Both cards use it, so they look and size the same.
 */
export function CodeCard({
  title,
  label,
  actions,
  copyText,
  copyLabel,
  copiedLabel,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  title: string;
  /** Short muted text after the name, e.g. "editable". */
  label: string;
  /** Shown before Copy, e.g. an ⓘ. */
  actions?: React.ReactNode;
  /** What Copy puts on the clipboard; no Copy button when undefined. */
  copyText?: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  return (
    <section
      data-pg-card
      className={cn("flex min-h-0 flex-col overflow-hidden rounded-shape-large border border-outline-variant/60 bg-surface-container-low", className)}
      {...props}
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-outline-variant/60 ps-4 pe-1 text-label-large">
        <h2 className="shrink-0 font-semibold text-on-surface">{title}</h2>
        <span className="min-w-0 truncate text-on-surface-variant">{label}</span>
        <span className="ms-auto flex shrink-0 items-center">
          {actions}
          {copyText !== undefined && <CopyButton text={copyText} label={copyLabel} copiedLabel={copiedLabel} />}
        </span>
      </div>
      {children}
    </section>
  );
}

export function CopyButton({ text, label, copiedLabel }: { text: string; label: string; copiedLabel: string }) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Clipboard can be unavailable (insecure context, permissions); leave the button as is.
    }
  };
  return (
    <>
      <IconButton size="xs" aria-label={copied ? copiedLabel : label} title={label} onClick={copy} className="[&_svg]:size-4.5">
        {copied ? <CheckIcon className="text-primary" /> : <CopyIcon />}
      </IconButton>
      <span aria-live="polite" className="sr-only">
        {copied ? copiedLabel : ""}
      </span>
    </>
  );
}
