"use client";

import { useEffect, useRef, useState } from "react";
import { moveCard, moveFocus, type Spot } from "@/lib/boardOrder";
import { OnTop } from "./Floating";
import { followPointer, wasDrag } from "./pointer";

// Moving records between groups by mouse, touch or keyboard, for the board and the grouped list. Groups are cells, row by row, `cols` to a row.
// Keyboard: arrows move focus; Space picks a record up, arrows move it, Space or Enter drops it, Escape puts it back.
// Touch: press and hold, then drag. A record can be in several cells, so what moves is the one in that cell.

type Drag = { key: string; id: string; from: number; x: number; y: number; dx: number; dy: number; w: number; h: number; spot: Spot | null };
export type Item<T> = { gap: number } | { row: T; key: string; at: Spot; lifted: boolean };
const keyOf = (cell: number, id: string) => `${cell}:${id}`;

export function useMoves<T extends { id: string }>({ cells, cols, within, across, nameOf, cellName, onOpen, onContext, onDrop }: {
  cells: T[][];
  cols: number;
  /** The order inside a cell is kept. */
  within: boolean;
  /** Records go from one cell to another. */
  across: (from: number, to: number) => boolean;
  nameOf: (r: T) => string;
  cellName: (cell: number) => string;
  onOpen: (r: T) => void;
  onContext?: (e: React.MouseEvent, r: T) => void;
  /** `others`: the cell it lands in, without it. */
  onDrop: (r: T, from: Spot, to: Spot, others: T[]) => void;
}) {
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [lift, setLift] = useState<{ key: string; id: string; from: number; spot: Spot } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [say, setSay] = useState("");
  const cellEls = useRef(new Map<number, HTMLElement>());
  const cardEls = useRef(new Map<string, HTMLElement>());
  const dragging = useRef<Drag | null>(null);

  const moving = lift ?? drag;
  const spot = lift?.spot ?? drag?.spot ?? null;
  // Where it came from it's gone. Where it's already there, it's still there once.
  const without = moving ? cells.map((cards, i) => (i === moving.from || i === spot?.lane ? cards.filter((c) => c.id !== moving.id) : cards)) : cells;
  const sizes = without.map((c) => c.length);
  const canMove = (cell: number) => within || cells.some((_, i) => i !== cell && across(cell, i));

  // What's picked up keeps focus as it moves between cells.
  const spotKey = lift ? keyOf(lift.spot.lane, lift.id) : focusKey;
  useEffect(() => {
    if (spotKey) cardEls.current.get(spotKey)?.focus({ preventScroll: false });
  }, [spotKey, lift]);

  function drop(id: string, from: number, to: Spot) {
    const index = cells[from]?.findIndex((c) => c.id === id) ?? -1;
    const r = cells[from]?.[index];
    if (!r || (to.lane === from && to.index === index)) return;
    onDrop(r, { lane: from, index }, to, (cells[to.lane] ?? []).filter((c) => c.id !== id));
  }

  /** Where a record dragged to this point would land: the row under it, the cell of that row, and the place among its cards. */
  function spotAt(x: number, y: number, id: string, from: number): Spot | null {
    const rows = Math.ceil(cells.length / cols);
    const far = (v: number, lo: number, hi: number) => (v < lo ? lo - v : v > hi ? v - hi : 0);
    let row = 0;
    let best = Infinity;
    if (rows > 1)
      for (let r = 0; r < rows; r++) {
        let el: HTMLElement | undefined;
        for (let c = 0; c < cols && !el; c++) el = cellEls.current.get(r * cols + c);
        const b = el?.getBoundingClientRect();
        const d = b ? far(y, b.top, b.bottom) : Infinity;
        if (d < best) { best = d; row = r; }
      }
    let cell = -1;
    best = Infinity;
    for (let c = 0; c < cols; c++) {
      const b = cellEls.current.get(row * cols + c)?.getBoundingClientRect();
      const d = b ? far(x, b.left, b.right) : Infinity;
      if (d < best) { best = d; cell = row * cols + c; }
    }
    if (cell < 0) return null;
    if (cell !== from && !across(from, cell)) cell = from;
    const home = cells[from]?.findIndex((c) => c.id === id) ?? 0;
    const cards = (cells[cell] ?? []).filter((c) => c.id !== id);
    if (!within) return { lane: cell, index: cell === from ? home : cards.length };
    // The first card whose middle is under the pointer. They're in order, so halving finds it in a long list too.
    let lo = 0;
    let hi = cards.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const b = cardEls.current.get(keyOf(cell, cards[mid]!.id))?.getBoundingClientRect();
      if (b && y > b.top + b.height / 2) lo = mid + 1;
      else hi = mid;
    }
    return { lane: cell, index: lo };
  }

  // What the pointer calls while it moves is always the newest.
  const live = useRef({ spotAt, drop });
  useEffect(() => { live.current = { spotAt, drop }; });
  function onDown(e: React.PointerEvent<HTMLElement>, id: string, cell: number) {
    if (lift || !canMove(cell)) return;
    const b = e.currentTarget.getBoundingClientRect();
    const put = (d: Drag | null) => { dragging.current = d; setDrag(d); };
    followPointer(e, {
      start: (x, y) => put({ key: keyOf(cell, id), id, from: cell, x, y, dx: x - b.left, dy: y - b.top, w: b.width, h: b.height, spot: live.current.spotAt(x, y, id, cell) }),
      move: (x, y) => { const d = dragging.current; if (d) put({ ...d, x, y, spot: live.current.spotAt(x, y, d.id, d.from) }); },
      end: () => { const d = dragging.current; put(null); if (d?.spot) live.current.drop(d.id, d.from, d.spot); },
      cancel: () => put(null),
      inside: () => cellEls.current.get(dragging.current?.spot?.lane ?? cell),
    });
  }

  function onKey(e: React.KeyboardEvent, r: T, at: Spot) {
    const arrow = e.key.startsWith("Arrow");
    if (lift) {
      e.preventDefault();
      e.stopPropagation();
      if (arrow) {
        let next = moveCard(sizes, lift.spot, e.key, cols);
        // Cells it can't go to are passed over.
        while (next && next.lane !== lift.from && !across(lift.from, next.lane)) next = moveCard(sizes, { lane: next.lane, index: e.key === "ArrowUp" ? 0 : (sizes[next.lane] ?? 0) }, e.key, cols);
        if (!next || (next.lane === lift.spot.lane && !within)) return;
        setLift({ ...lift, spot: next });
        setSay(`${cellName(next.lane)}, ${next.index + 1} of ${(sizes[next.lane] ?? 0) + 1}`);
      } else if (e.key === " " || e.key === "Enter") {
        const { id, from, spot: to } = lift;
        setLift(null);
        setFocusKey(keyOf(to.lane, id));
        setSay(`Dropped in ${cellName(to.lane)}`);
        drop(id, from, to);
      } else if (e.key === "Escape") {
        setLift(null);
        setSay("Move cancelled");
      }
      return;
    }
    if (arrow) {
      const next = moveFocus(cells.map((c) => c.length), at, e.key, cols);
      if (!next) return;
      e.preventDefault();
      setFocusKey(keyOf(next.lane, cells[next.lane]![next.index]!.id));
    } else if (e.key === " " && canMove(at.lane)) {
      e.preventDefault();
      setLift({ key: keyOf(at.lane, r.id), id: r.id, from: at.lane, spot: at });
      setSay(`Picked up ${nameOf(r)}. Arrow keys move it, Space drops it, Escape cancels.`);
    }
  }

  const firstCell = cells.findIndex((c) => c.length);
  const held = focusKey && cells.some((cards, i) => focusKey.startsWith(`${i}:`) && cards.some((c) => keyOf(i, c.id) === focusKey)) ? focusKey : firstCell < 0 ? null : keyOf(firstCell, cells[firstCell]![0]!.id);
  const taken = moving ? cells[moving.from]?.find((c) => c.id === moving.id) : undefined;

  return {
    drag,
    say: <p aria-live="assertive" className="sr-only">{say}</p>,
    /** Whether something hangs over this cell. */
    over: (cell: number) => !!drag && spot?.lane === cell && cell !== drag.from,
    cell: (cell: number) => (el: HTMLElement | null) => { if (el) cellEls.current.set(cell, el); else cellEls.current.delete(cell); },
    /** What a cell shows now: its records, and the gap or the lifted one where it would land. */
    items: (cell: number): Item<T>[] => {
      const out: Item<T>[] = without[cell]!.map((row, index) => ({ row, key: keyOf(cell, row.id), at: { lane: cell, index: moving ? Math.max(cells[cell]!.indexOf(row), 0) : index }, lifted: false }));
      if (spot?.lane === cell && taken) out.splice(spot.index, 0, lift ? { row: taken, key: keyOf(cell, taken.id), at: lift.spot, lifted: true } : { gap: drag!.h });
      return out;
    },
    card: (row: T, key: string, at: Spot, lifted: boolean) => ({
      ref: (el: HTMLElement | null) => { if (el) cardEls.current.set(key, el); else cardEls.current.delete(key); },
      tabIndex: lifted || key === held ? 0 : -1,
      "aria-roledescription": canMove(at.lane) ? "Movable card" : undefined,
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => onDown(e, row.id, at.lane),
      onContextMenu: (e: React.MouseEvent) => { if (!dragging.current) onContext?.(e, row); },
      onFocus: () => { if (!lift) setFocusKey(key); },
      onKeyDown: (e: React.KeyboardEvent) => onKey(e, row, at),
      onKeyUp: (e: React.KeyboardEvent) => { if (e.key === " ") e.preventDefault(); },
      onClick: () => { if (!wasDrag() && !lift) onOpen(row); },
    }),
    ghost: (body: (r: T) => React.ReactNode, className = "") =>
      drag && taken ? (
        <OnTop>
          <div aria-hidden className={`pointer-events-none fixed z-[70] rotate-1 rounded-lg bg-panel shadow-pop ${className}`} style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }}>{body(taken)}</div>
        </OnTop>
      ) : null,
  };
}
