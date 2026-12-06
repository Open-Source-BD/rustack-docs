"use client";

import * as React from "react";
import { MoonIcon, SunIcon } from "@phosphor-icons/react/ssr";

import { IconButton } from "@/components/expressive/icon-button";
import { Tooltip } from "@/components/expressive/tooltip";

const KEY = "color-scheme";
type Scheme = "light" | "dark";

function systemScheme(): Scheme {
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function stored(): Scheme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

function apply(value: Scheme | null) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = value ?? "light dark";
}

/**
 * Two-state toggle (system default ↔ opposite override), following the
 * "dark mode toggle" guidance: picking the scheme that matches the system
 * clears the override instead of pinning it.
 */
export function ThemeToggle({ labels }: { labels: { toLight: string; toDark: string } }) {
  const [rendered, setRendered] = React.useState<Scheme | null>(null);

  React.useEffect(() => {
    const sync = () => setRendered(stored() ?? systemScheme());
    sync();
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", sync);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      apply(stored());
      sync();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggle = () => {
    const current = stored() ?? systemScheme();
    const target: Scheme = current === "dark" ? "light" : "dark";
    try {
      if (target === systemScheme()) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, target);
    } catch {
      /* storage blocked: still apply for this page view */
    }
    apply(target === systemScheme() ? null : target);
    setRendered(target);
  };

  const label = rendered === "dark" ? labels.toLight : labels.toDark;
  return (
    <Tooltip content={label}>
      <IconButton aria-label={label} onClick={toggle}>
        {rendered === "dark" ? <SunIcon /> : <MoonIcon />}
      </IconButton>
    </Tooltip>
  );
}
