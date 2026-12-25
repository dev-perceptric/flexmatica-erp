"use client";

import { useRef, useState } from "react";
import { Loader } from "./Loader";

/** The same time as .hold-fill in globals.css. */
const HOLD = 1200;

/** For what must not happen by accident: it runs only after being held down, with a finger, a mouse, Space or Enter. */
export function HoldButton({ busy, onDone, children }: { busy: boolean; onDone: () => void; children: React.ReactNode }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [holding, setHolding] = useState(false);
  const start = () => {
    if (busy || holding) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false);
      onDone();
    }, HOLD);
  };
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  const isKey = (e: React.KeyboardEvent) => e.key === " " || e.key === "Enter";
  return (
    <button
      type="button"
      data-kind="hold"
      data-holding={holding || undefined}
      aria-busy={busy || undefined}
      disabled={busy}
      onPointerDown={(e) => e.button === 0 && start()}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onBlur={stop}
      onKeyDown={(e) => {
        if (!isKey(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) start();
      }}
      onKeyUp={(e) => isKey(e) && stop()}
      className="relative h-8 touch-none overflow-hidden rounded-md bg-danger-soft px-3 text-[13px] font-medium text-danger select-none disabled:opacity-60"
    >
      <span className="flex items-center justify-center gap-1.5 whitespace-nowrap">
        {busy ? <Loader size={4} className="" /> : null}
        {children}
      </span>
      <span aria-hidden className="hold-fill absolute inset-0 flex items-center justify-center gap-1.5 bg-[var(--red-9)] whitespace-nowrap text-white">
        {children}
      </span>
    </button>
  );
}
