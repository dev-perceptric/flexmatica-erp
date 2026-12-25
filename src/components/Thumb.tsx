"use client";

import { useLayoutEffect, useRef, useState } from "react";

/** A page drawn at its full size and shown small, to pick it by its looks. */
export function Thumb({ width = 880, ratio = "16 / 9", children }: { width?: number; ratio?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => setScale(el.clientWidth / width);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  return (
    <div ref={box} aria-hidden inert className="pointer-events-none relative w-full overflow-hidden rounded-lg bg-canvas text-left shadow-card" style={{ aspectRatio: ratio }}>
      <div className="absolute top-0 left-0 origin-top-left [&_.sheet]:!rounded-none [&_.sheet]:!shadow-none" style={{ width, transform: `scale(${scale})`, visibility: scale ? undefined : "hidden" }}>{children}</div>
    </div>
  );
}
