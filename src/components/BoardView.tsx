"use client";

import { memo, useEffect, useRef, useState } from "react";
import { fmtNum } from "@/lib/format";
import type { FieldValue } from "@/lib/fieldTypes";
import { laneOrder, moveCard, moveFocus, placeCard, topOf, type Spot } from "@/lib/boardOrder";
import { Plus } from "./Icons";
import { Loader } from "./Loader";
import { OnTop } from "./Floating";
import { blank, details, label } from "./Layouts";
import type { Column } from "./ListTools";
import { hue, IconButton } from "./ui";

// The board, like Twenty's record board (twenty-lessons 25): lanes by a choice field, cards in the order people put
// them (each record keeps a board position, 135), a + in each lane header that adds a card there, what the lane adds
// up to (the amount of its deals), arrow keys between cards, and moving a card by mouse, touch or keyboard.
// Keyboard: arrows move focus; Space picks the card up, arrows move it, Space or Enter drops it, Escape puts it back.
// Touch: press and hold a card, then drag it.

type Props<T> = {
  columns: Column<T>[];
  shown: Column<T>[];
  rows: T[];
  by: Column<T> | null;
  onOpen: (r: T) => void;
  onError?: (m: string, retry?: () => void) => void;
  tag?: (r: T) => React.ReactNode;
  /** A card's saved place in its lane, when the list keeps manual order. */
  positionOf?: (r: T) => number | null;
  /** Saves new places; shows them at once and throws when the save fails after its retries. */
  onPlace?: (saves: { id: string; position: number }[]) => Promise<void>;
  /** What a lane's header adds up, like the amount of its deals. */
  laneTotal?: (rows: T[]) => React.ReactNode;
  /** Right-click on a card: the same actions as the bulk bar and ⌘K. */
  onContext?: (e: React.MouseEvent, r: T) => void;
  openId?: string | null;
  /** More records than are loaded: each lane asks for the next page when its end comes into view. */
  more?: { loading: boolean; load: () => void };
  /** Makes a card in a lane from one typed value: at the top from the lane's +, at the end from the line under its cards. */
  onAdd?: (lane: string, text: string) => Promise<string | void>;
  addLabel?: string;
  /** What a card is, like "task". */
  noun?: string;
  /** What a card opens with instead of the name, and the columns that covers. */
  card?: { draw: (r: T) => React.ReactNode; covers: string[] };
};

type Drag = { id: string; x: number; y: number; dx: number; dy: number; w: number; h: number; spot: Spot | null };
const HOLD = 300;

export function Board<T extends { id: string }>({ columns, shown, rows, by, onOpen, onError, tag, positionOf, onPlace, laneTotal, onContext, openId, more, onAdd, addLabel = "Name", noun = "card", card: face }: Props<T>) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const [lift, setLift] = useState<{ id: string; spot: Spot } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [adding, setAdding] = useState<{ lane: string; text: string; busy: boolean; end: boolean } | null>(null);
  const [say, setSay] = useState("");
  const boardEl = useRef<HTMLDivElement>(null);
  const laneEls = useRef(new Map<number, HTMLElement>());
  const cardEls = useRef(new Map<string, HTMLElement>());
  const press = useRef<{ id: string; x: number; y: number; touch: boolean; timer: number | null; el: HTMLElement } | null>(null);
  const dragging = useRef<Drag | null>(null);
  const swallowClick = useRef(false);

  // While a card is dragged by touch, the page doesn't scroll under the finger.
  useEffect(() => {
    const stop = (e: TouchEvent) => {
      if (dragging.current) e.preventDefault();
    };
    window.addEventListener("touchmove", stop, { passive: false });
    return () => window.removeEventListener("touchmove", stop);
  }, []);
  // A picked-up card keeps focus as it moves between lanes.
  useEffect(() => {
    const id = lift?.id ?? focusId;
    if (id) cardEls.current.get(id)?.focus({ preventScroll: false });
  }, [lift, focusId]);
  // The end of each lane asks for the next page of records.
  useEffect(() => {
    if (!more) return;
    const io = new IntersectionObserver((seen) => seen.some((x) => x.isIntersecting) && !more.loading && more.load(), { rootMargin: "400px" });
    boardEl.current?.querySelectorAll("[data-lane-end]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  });

  if (!by) return <p className="px-4 py-16 text-center text-[13px] text-muted">Add a choice field to see a board.</p>;
  const lanes = [...(by.options ?? [])];
  for (const r of rows) {
    const k = label(by.get(r));
    if (k && !lanes.includes(k)) lanes.push(k);
  }
  if (rows.some((r) => blank(by.get(r)))) lanes.push("");
  const edit = by.edit;
  const ordered = (list: T[]) => (positionOf ? laneOrder(list, positionOf) : list);
  const laneCards = lanes.map((lane) => ordered(rows.filter((r) => label(by.get(r)) === lane)));
  const first = columns.find((c) => c.first) ?? columns[0]!;
  const nameOf = (r: T) => label(first.get(r)) || "Untitled";
  const laneName = (i: number) => lanes[i] || `No ${by.label.toLowerCase()}`;
  // Cards move between lanes when the lane's field can be edited, and within a lane when the list keeps order.
  const across = !!edit;
  const within = !!onPlace && !!positionOf;
  const movable = across || within;

  const moving = lift?.id ?? drag?.id ?? null;
  const spot = lift?.spot ?? drag?.spot ?? null;
  const without = laneCards.map((cards) => (moving ? cards.filter((c) => c.id !== moving) : cards));
  const sizes = without.map((c) => c.length);
  const homeOf = (id: string): Spot => {
    const lane = laneCards.findIndex((cards) => cards.some((c) => c.id === id));
    return { lane, index: laneCards[lane]?.findIndex((c) => c.id === id) ?? 0 };
  };

  async function commit(id: string, to: Spot) {
    const r = rows.find((x) => x.id === id);
    const from = homeOf(id);
    if (!r || (to.lane === from.lane && to.index === from.index)) return;
    const lane = lanes[to.lane] ?? "";
    const jobs: Promise<unknown>[] = [];
    if (within && positionOf) jobs.push(onPlace!(placeCard(without[to.lane]!.map((c) => ({ id: c.id, position: positionOf(c) })), id, to.index)));
    if (to.lane !== from.lane && edit) jobs.push(edit.save(r, (lane || null) as FieldValue));
    const failed = (await Promise.allSettled(jobs)).find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
    if (failed) onError?.(failed.reason instanceof Error ? failed.reason.message : String(failed.reason), () => void commit(id, to));
  }

  /** Where a card dragged to this point would land: the lane under it, and the place among that lane's cards. */
  function spotAt(x: number, y: number, id: string): Spot | null {
    const home = homeOf(id);
    let lane = -1;
    let best = Infinity;
    laneEls.current.forEach((el, i) => {
      const b = el.getBoundingClientRect();
      const d = x < b.left ? b.left - x : x > b.right ? x - b.right : 0;
      if (d < best) {
        best = d;
        lane = i;
      }
    });
    if (lane < 0) return null;
    if (lane !== home.lane && !across) lane = home.lane;
    if (lane === home.lane && !within && !across) return null;
    if (!within) return { lane, index: lane === home.lane ? home.index : sizes[lane] ?? 0 };
    const cards = without[lane] ?? [];
    let index = 0;
    for (const c of cards) {
      const b = cardEls.current.get(c.id)?.getBoundingClientRect();
      if (b && y > b.top + b.height / 2) index++;
    }
    return { lane, index };
  }

  const end = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    if (press.current?.timer) clearTimeout(press.current.timer);
    press.current = null;
  };
  const begin = (x: number, y: number) => {
    const p = press.current;
    if (!p) return;
    const b = p.el.getBoundingClientRect();
    const d: Drag = { id: p.id, x, y, dx: x - b.left, dy: y - b.top, w: b.width, h: b.height, spot: null };
    d.spot = spotAt(x, y, p.id);
    dragging.current = d;
    setDrag(d);
  };
  function onMove(e: PointerEvent) {
    const p = press.current;
    if (!p) return;
    if (!dragging.current) {
      const far = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      // A finger that moves before the hold is a scroll; a mouse that moves a few pixels is a drag.
      if (p.touch) {
        if (far > 8) end();
        return;
      }
      if (far < 5) return;
      begin(e.clientX, e.clientY);
    }
    const d = { ...dragging.current!, x: e.clientX, y: e.clientY, spot: spotAt(e.clientX, e.clientY, dragging.current!.id) };
    dragging.current = d;
    setDrag(d);
    // Near an edge, the board and the lane scroll along.
    const box = boardEl.current?.getBoundingClientRect();
    if (box && boardEl.current) {
      if (e.clientX < box.left + 48) boardEl.current.scrollLeft -= 16;
      else if (e.clientX > box.right - 48) boardEl.current.scrollLeft += 16;
    }
    const laneBox = d.spot ? laneEls.current.get(d.spot.lane) : null;
    const lb = laneBox?.getBoundingClientRect();
    if (laneBox && lb) {
      if (e.clientY < lb.top + 40) laneBox.scrollTop -= 12;
      else if (e.clientY > lb.bottom - 40) laneBox.scrollTop += 12;
    }
  }
  function onUp() {
    const d = dragging.current;
    end();
    dragging.current = null;
    setDrag(null);
    if (!d) return;
    swallowClick.current = true;
    setTimeout(() => (swallowClick.current = false), 0);
    if (d.spot) void commit(d.id, d.spot);
  }
  function onCancel() {
    end();
    dragging.current = null;
    setDrag(null);
  }
  const onDown = (e: React.PointerEvent<HTMLElement>, r: T) => {
    if (!movable || e.button !== 0 || lift) return;
    const touch = e.pointerType === "touch";
    press.current = { id: r.id, x: e.clientX, y: e.clientY, touch, timer: null, el: e.currentTarget };
    if (touch) press.current.timer = window.setTimeout(() => begin(press.current?.x ?? e.clientX, press.current?.y ?? e.clientY), HOLD);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const onKey = (e: React.KeyboardEvent, r: T, at: Spot) => {
    const arrow = e.key.startsWith("Arrow");
    if (lift) {
      e.preventDefault();
      if (arrow) {
        const sideways = e.key === "ArrowLeft" || e.key === "ArrowRight";
        if ((sideways && !across) || (!sideways && !within)) return;
        const next = moveCard(sizes, lift.spot, e.key);
        if (!next) return;
        setLift({ ...lift, spot: next });
        setSay(`${laneName(next.lane)}, ${next.index + 1} of ${(sizes[next.lane] ?? 0) + 1}`);
      } else if (e.key === " " || e.key === "Enter") {
        const to = lift.spot;
        setLift(null);
        setSay(`Dropped in ${laneName(to.lane)}`);
        void commit(r.id, to);
      } else if (e.key === "Escape") {
        setLift(null);
        setSay("Move cancelled");
      }
      return;
    }
    if (arrow) {
      const next = moveFocus(laneCards.map((c) => c.length), at, e.key);
      if (!next) return;
      e.preventDefault();
      setFocusId(laneCards[next.lane]![next.index]!.id);
    } else if (e.key === " " && movable) {
      e.preventDefault();
      setLift({ id: r.id, spot: at });
      setSay(`Picked up ${nameOf(r)}. Arrow keys move it, Space drops it, Escape cancels.`);
    }
  };

  async function add(lane: string, text: string, end: boolean) {
    const t = text.trim();
    if (!onAdd || !t) return;
    setAdding({ lane, text, end, busy: true });
    try {
      const id = await onAdd(lane, t);
      const i = lanes.indexOf(lane);
      if (typeof id === "string" && onPlace && positionOf) {
        const there = (laneCards[i] ?? []).map((c) => ({ id: c.id, position: positionOf(c) }));
        await onPlace(end ? placeCard(there, id, there.length) : [{ id, position: topOf(there) }]).catch(() => {});
      }
      setAdding(null);
    } catch (e) {
      // The typed value stays, and Retry tries it again.
      setAdding({ lane, text, end, busy: false });
      onError?.(e instanceof Error ? e.message : String(e), () => void add(lane, text, end));
    }
  }

  // Drawn again only when the list itself changes: a drag moves cards, and a lane can hold hundreds.
  const cardBody = (r: T) => <CardFace<T> r={r} draw={face?.draw} covers={face?.covers} tag={tag} columns={columns} shown={shown} by={by} />;
  const tabbable = focusId && rows.some((r) => r.id === focusId) ? focusId : (laneCards.find((c) => c.length)?.[0]?.id ?? null);
  const dragged = drag ? rows.find((r) => r.id === drag.id) : null;

  return (
    <div ref={boardEl} className="flex h-full min-h-0 gap-3 overflow-x-auto px-[var(--gutter)] py-3">
      {/* The refs in here are only read in event handlers and ref callbacks, never while drawing. The rule can't tell,
          because `card` is a function called while drawing. */}
      {/* eslint-disable-next-line react-hooks/refs */}
      {lanes.map((lane, li) => {
        const cards = laneCards[li]!;
        const list = without[li]!;
        const here = spot && spot.lane === li ? spot.index : -1;
        const sum = laneTotal?.(cards);
        // A lane wears its choice's color: a light fill, an edge, and a solid name.
        const color = hue(by?.tones?.[lane] ?? "gray");
        const over = here >= 0 && !!drag;
        const form = adding?.lane === lane ? (
          <form
            className="rounded-lg bg-panel p-1.5 shadow-card"
            onSubmit={(e) => {
              e.preventDefault();
              void add(lane, adding.text, adding.end);
            }}
          >
            <span className="flex items-center gap-2">
              {adding.busy ? <Loader size={3} className="shrink-0 text-faint" /> : null}
              <input
                autoFocus
                value={adding.text}
                disabled={adding.busy}
                onChange={(e) => setAdding({ ...adding, text: e.target.value })}
                onKeyDown={(e) => e.key === "Escape" && setAdding(null)}
                onBlur={() => !adding.text.trim() && !adding.busy && setAdding(null)}
                placeholder={addLabel}
                aria-label={`New card in ${laneName(li)}`}
                className="h-8 min-w-0 flex-1 rounded-md bg-panel px-2 text-[13px] shadow-input outline-none focus:shadow-focus"
              />
            </span>
          </form>
        ) : null;
        const card = (r: T, at: Spot, lifted = false) => (
          <button
            key={r.id}
            ref={(el) => {
              if (el) cardEls.current.set(r.id, el);
              else cardEls.current.delete(r.id);
            }}
            type="button"
            tabIndex={lifted || r.id === tabbable ? 0 : -1}
            aria-current={openId === r.id || undefined}
            aria-roledescription={movable ? "Movable card" : undefined}
            onPointerDown={(e) => onDown(e, r)}
            onContextMenu={(e) => {
              // On touch, press and hold drags the card instead.
              if (press.current?.touch || dragging.current) return e.preventDefault();
              onContext?.(e, r);
            }}
            onFocus={() => !lift && setFocusId(r.id)}
            onKeyDown={(e) => onKey(e, r, at)}
            onKeyUp={(e) => e.key === " " && e.preventDefault()}
            onClick={() => {
              if (swallowClick.current || lift) return;
              onOpen(r);
            }}
            style={lifted ? undefined : { contentVisibility: "auto", containIntrinsicSize: "auto 72px" }}
            className={`block w-full touch-manipulation rounded-lg px-3 py-2.5 text-left select-none transition-[box-shadow,transform,opacity,background-color] duration-[var(--duration-fast)] active:scale-[0.98] ${lifted ? "bg-panel shadow-pop scale-[1.02]" : openId === r.id ? "bg-signal-pale shadow-picked" : "bg-panel shadow-card hover:shadow-hover"} ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
          >
            {cardBody(r)}
          </button>
        );
        const gap = drag ? <div key="gap" aria-hidden className="rounded-lg bg-signal-pale shadow-picked" style={{ height: drag.h }} /> : null;
        const items: React.ReactNode[] = list.map((r, i) => card(r, { lane: li, index: cards.indexOf(r) >= 0 ? cards.indexOf(r) : i }));
        if (here >= 0) {
          const liftedRow = lift ? rows.find((r) => r.id === lift.id) : null;
          items.splice(here, 0, liftedRow ? card(liftedRow, lift!.spot, true) : gap);
        }
        return (
          <section
            key={lane || "none"}
            aria-label={laneName(li)}
            style={{ backgroundColor: `color-mix(in oklab, var(--${color}-3) ${over ? 100 : 50}%, var(--color-panel))`, borderColor: `color-mix(in oklab, var(--${color}-9) ${over ? 70 : 28}%, transparent)` }}
            className="flex w-72 shrink-0 flex-col rounded-xl border transition-colors duration-[var(--duration-fast)]"
          >
            <header className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 pt-1.5 pr-1.5 pl-2">
              <span className="min-w-0 rounded-md px-2 py-0.5 wrap-anywhere text-[13px] font-medium text-inverted" style={{ backgroundColor: `var(--${color}-11)` }}>{laneName(li)}</span>
              <span className="text-[12px] text-muted tabular-nums">{fmtNum(cards.length)}</span>
              {sum !== null && sum !== undefined && sum !== "" ? <span className="text-[12px] text-muted tabular-nums">{sum}</span> : null}
              {onAdd ? (
                <IconButton label={`Add to ${laneName(li)}`} align="end" className="ml-auto size-7" onClick={() => setAdding({ lane, text: "", busy: false, end: false })}>
                  <Plus size={14} />
                </IconButton>
              ) : null}
            </header>
            <div
              ref={(el) => {
                if (el) laneEls.current.set(li, el);
                else laneEls.current.delete(li);
              }}
              className="min-h-3 space-y-2 overflow-y-auto px-2 pt-1 pb-2"
            >
              {adding?.end ? null : form}
              {items}
              {adding?.end ? form : null}
              {more ? (
                <div aria-hidden data-lane-end className="flex h-6 items-center justify-center">
                  {more.loading ? <Loader size={3} className="text-faint" /> : null}
                </div>
              ) : null}
            </div>
            {onAdd && adding?.lane !== lane ? (
              <button type="button" onClick={() => setAdding({ lane, text: "", busy: false, end: true })} className="mx-2 mb-2 flex min-h-8 shrink-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] text-muted outline-none hover:bg-panel hover:text-ink focus-visible:shadow-focus">
                <Plus size={14} className="shrink-0" /> Add {noun}
              </button>
            ) : null}
          </section>
        );
      })}
      {dragged && drag ? (
        <OnTop>
          <div aria-hidden className="pointer-events-none fixed z-[70] rotate-1 rounded-lg bg-panel px-3 py-2.5 shadow-pop" style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }}>
            {cardBody(dragged)}
          </div>
        </OnTop>
      ) : null}
      <p aria-live="assertive" className="sr-only">
        {say}
      </p>
    </div>
  );
}

/** What a card says. */
function Face<T extends { id: string }>({ r, draw, covers, tag, columns, shown, by }: { r: T; draw?: (r: T) => React.ReactNode; covers?: string[]; tag?: (r: T) => React.ReactNode; columns: Column<T>[]; shown: Column<T>[]; by: Column<T> }) {
  const first = columns.find((c) => c.first) ?? columns[0]!;
  const fields = details(columns, shown, by.key).filter((c) => !covers?.includes(c.key));
  return (
    <>
      {draw ? draw(r) : <span className="block wrap-anywhere text-[13px] font-medium">{first.render(r)}</span>}
      {tag?.(r) ? <span className="mt-1.5 flex min-w-0 flex-wrap">{tag(r)}</span> : null}
      {fields.filter((c) => c.get(r) != null && c.get(r) !== "").map((c) => (
        <span key={c.key} className="mt-1.5 flex min-w-0 items-center gap-2 text-[12px] text-body">
          <span className="shrink-0 text-faint">{c.icon}</span>
          <span className="min-w-0 wrap-anywhere">{c.render(r)}</span>
        </span>
      ))}
    </>
  );
}
const CardFace = memo(Face) as typeof Face;
