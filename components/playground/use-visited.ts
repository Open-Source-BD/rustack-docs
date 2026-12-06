"use client";

import * as React from "react";

import { VISITED_KEY } from "@/lib/playground/workbench";

const EMPTY: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
let cache: { raw: string | null; set: ReadonlySet<string> } | undefined;

function read(): string | null {
  try {
    return localStorage.getItem(VISITED_KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): ReadonlySet<string> {
  if (!raw) return EMPTY;
  try {
    const data: unknown = JSON.parse(raw);
    return Array.isArray(data) ? new Set(data.filter((v): v is string => typeof v === "string")) : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** Same Set for the same stored string, as useSyncExternalStore requires. */
function snapshot(): ReadonlySet<string> {
  const raw = read();
  if (cache?.raw !== raw) cache = { raw, set: parse(raw) };
  return cache.set;
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // Other tabs.
  const onStorage = (e: StorageEvent) => e.key === VISITED_KEY && onChange();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function markVisited(id: string) {
  const current = snapshot();
  if (current.has(id)) return;
  try {
    localStorage.setItem(VISITED_KEY, JSON.stringify([...current, id]));
  } catch {
    return;
  }
  listeners.forEach((l) => l());
}

/** Examples the learner has opened, kept in localStorage. Empty on the server and during hydration. */
export function useVisited(): { visited: ReadonlySet<string>; markVisited(id: string): void } {
  const visited = React.useSyncExternalStore(subscribe, snapshot, () => EMPTY);
  return { visited, markVisited };
}
