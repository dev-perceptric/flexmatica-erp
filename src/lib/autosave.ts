"use client";
import { useEffect, useRef, useState } from "react";

const PAUSE = 600;
export type SaveState = "" | "saving" | "saved" | "failed";
export const SAVE_WORDS: Record<SaveState, string> = { "": "", saving: "Saving", saved: "Saved", failed: "Not saved" };

/** Saves changes a moment after the last one, one save after another, and whatever is left when the screen closes. */
export function useAutosave<T extends object>(save: (part: Partial<T>) => Promise<boolean>) {
  const [state, setState] = useState<SaveState>("");
  const waiting = useRef<Partial<T>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const line = useRef<Promise<boolean>>(Promise.resolve(true));
  const run = useRef(save);
  useEffect(() => {
    run.current = save;
  });
  function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    line.current = line.current.then(async () => {
      const part = waiting.current;
      if (!Object.keys(part).length) return true;
      waiting.current = {};
      setState("saving");
      const ok = await run.current(part);
      // Newer changes win over what failed; both go with the next try.
      if (!ok) waiting.current = { ...part, ...waiting.current };
      setState(ok ? "saved" : "failed");
      return ok;
    });
    return line.current;
  }
  const latest = useRef(flush);
  useEffect(() => {
    latest.current = flush;
  });
  useEffect(() => {
    const leave = () => void latest.current();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  const push = (part: Partial<T>) => {
    waiting.current = { ...waiting.current, ...part };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void latest.current(), PAUSE);
  };
  return { state, push, flush, drop: () => { waiting.current = {}; } };
}
