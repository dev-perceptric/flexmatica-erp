"use client";

import { useSyncExternalStore } from "react";

// One switch for everything that moves on the page. People who ask their device for less motion start with it off.
let paused: boolean | null = null;
const listeners = new Set<() => void>();
const now = () => (paused ??= window.matchMedia("(prefers-reduced-motion: reduce)").matches);

export function setPaused(on: boolean) {
  paused = on;
  listeners.forEach((l) => l());
}
export const usePaused = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, now, () => false);
