"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Branded } from "./Branded";
import { Check } from "./Icons";
import { STYLES, type Look, type Style } from "@/lib/brand";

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

/** The three styles side by side, each drawn in the agency's own brand. */
export function StylePicker({ look, onPick, ratio, children }: { look: Look; onPick?: (s: Style) => void; ratio?: string; children: React.ReactNode }) {
  return (
    <div role="radiogroup" aria-label="Style" className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
      {STYLES.map((s) => {
        const on = s.value === look.style;
        return (
          <button key={s.value} type="button" role="radio" aria-checked={on} aria-label={s.label} disabled={!onPick} onClick={() => !on && onPick?.(s.value)} className="group min-w-0 rounded-lg text-left disabled:cursor-default">
            <span className={`block rounded-lg outline-offset-2 ${on ? "outline-2 outline-ink" : "group-enabled:group-hover:outline-2 group-enabled:group-hover:outline-line-strong"}`}>
              <Thumb ratio={ratio}><Branded look={{ ...look, style: s.value }}>{children}</Branded></Thumb>
            </span>
            <span className={`mt-2 flex min-h-5 items-center gap-1.5 ${on ? "font-medium" : "text-muted"}`}>{s.label} {on ? <Check size={14} /> : null}</span>
          </button>
        );
      })}
    </div>
  );
}
