"use client";

import { CardFace, type Face } from "./BoardView";
import type { Column } from "./ListTools";

// Every record as a card, side by side, in the view's own order.

export function GalleryView<T extends { id: string }>({ rows, columns, shown, card, onOpen, onContext, openId }: { rows: T[]; columns: Column<T>[]; shown: Column<T>[]; card?: Face<T>; onOpen: (r: T) => void; onContext?: (e: React.MouseEvent, r: T) => void; openId?: string | null }) {
  if (!rows.length) return <p className="px-4 py-16 text-center text-[13px] text-muted">No matches</p>;
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3 px-(--gutter) py-4">
      {rows.map((r) => (
        <li key={r.id} className="min-w-0 [contain-intrinsic-size:auto_110px] [content-visibility:auto]">
          <button type="button" onClick={() => onOpen(r)} onContextMenu={(e) => onContext?.(e, r)} aria-current={openId === r.id || undefined} className={`flex h-full w-full flex-col items-stretch justify-start rounded-lg border px-3.5 py-3 text-left outline-none transition-colors duration-[var(--duration-fast)] focus-visible:border-signal ${openId === r.id ? "border-signal bg-signal-pale" : "border-line bg-panel hover:bg-hover"}`}>
            <span className="block w-full"><CardFace<T> r={r} face={card} columns={columns} shown={shown} skip="" /></span>
          </button>
        </li>
      ))}
    </ul>
  );
}
