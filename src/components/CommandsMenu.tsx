"use client";

import { useRef } from "react";
import { Floating, OnTop } from "./Floating";
import { MENU_ROW } from "./CellPicker";
import type { Command } from "@/lib/commands";

/**
 * The right-click menu on a row or card: the same actions as the bulk bar and ⌘K (lib/commands), on the floating
 * layer at the pointer, so no table or lane can cut it off. Arrow keys move through it and Escape closes it.
 */
export function CommandsAt({ at, label, commands, onPick, onClose }: { at: { x: number; y: number }; label: string; commands: Command<React.ReactNode>[]; onPick: (c: Command<React.ReactNode>) => void; onClose: () => void }) {
  const spot = useRef<HTMLSpanElement>(null);
  if (!commands.length) return null;
  return (
    <>
      <OnTop>
        <span ref={spot} aria-hidden className="pointer-events-none fixed size-0" style={{ left: at.x, top: at.y }} />
      </OnTop>
      <Floating anchor={spot} placement="bottom-start" gap={2} onClose={onClose} role="menu" aria-label={`Actions for ${label}`} className="w-max min-w-48 max-w-[min(22.5rem,calc(100vw-16px))] rounded-lg bg-panel p-1 shadow-pop">
        <p className="px-2 pt-1.5 pb-1 text-[12px] wrap-anywhere text-faint">{label}</p>
        {commands.map((c, i) => (
          <div key={c.id}>
            {c.danger && i > 0 && !commands[i - 1]!.danger ? <div aria-hidden className="-mx-1 my-1 h-px bg-line" /> : null}
            <button
              type="button"
              role="menuitem"
              onClick={() => onPick(c)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                e.preventDefault();
                const items = [...(e.currentTarget.closest("[role=menu]")?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
                const j = items.indexOf(e.currentTarget);
                items[(j + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
              }}
              className={`${MENU_ROW} hover:bg-hover focus-visible:bg-hover ${c.danger ? "text-danger" : ""}`}
            >
              <span className={`shrink-0 ${c.danger ? "" : "text-faint"}`}>{c.icon}</span>
              <span className="min-w-0 flex-1 wrap-anywhere">{c.label}</span>
            </button>
          </div>
        ))}
      </Floating>
    </>
  );
}
