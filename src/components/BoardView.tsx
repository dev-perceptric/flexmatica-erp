"use client";

import { memo, useEffect, useRef, useState } from "react";
import { fmtNum } from "@/lib/format";
import { laneOrder, placeCard, topOf, type Spot } from "@/lib/boardOrder";
import { ChevronRight, Plus } from "./Icons";
import { Loader } from "./Loader";
import { details, label, laneNames, laneTitle, type Lane } from "./lanes";
import type { Column } from "./ListTools";
import { hue, IconButton } from "./ui";
import { useMoves } from "./useMoves";

// The board: lanes by a choice field, cards in the order people put them, a + in each lane header that adds a card there, what the lane adds
// up to, and moving a card by mouse, touch or keyboard (useMoves). With `rows`, a second field splits it across too.

export type Face<T> = { draw: (r: T, shown: (key: string) => boolean) => React.ReactNode; covers: string[]; /** Only the first few fields, like views saved before fields could be picked. */ few?: boolean };
export type Adding = { cell: number; text: string; busy: boolean; end: boolean };
/** What a board and a grouped list share: moving, adding and opening. */
export type GroupProps<T> = {
  columns: Column<T>[];
  shown: Column<T>[];
  rows: T[];
  onOpen: (r: T) => void;
  onError?: (m: string, retry?: () => void) => void;
  /** A record's saved place, when the list keeps the order people drag. */
  positionOf?: (r: T) => number | null;
  /** Saves new places; shows them at once and throws when the save fails after its retries. */
  onPlace?: (saves: { id: string; position: number }[]) => Promise<void>;
  /** A sort is on: records go from group to group, and the sort says where they show. */
  sorted?: boolean;
  /** Right-click: the same actions as the bulk bar and ⌘K. */
  onContext?: (e: React.MouseEvent, r: T) => void;
  openId?: string | null;
  /** Makes a record in these groups from one typed value: at the top from a group's +, at the end from the line under it. */
  onAdd?: (groups: { lane: Lane<T>; name: string }[], text: string) => Promise<string | void>;
  addLabel?: string;
  /** What a record is, like "task". */
  noun?: string;
  /** Show groups without records. */
  empty?: boolean;
  /** What a card opens with instead of the name, and the columns that covers. */
  card?: Face<T>;
  laneTotal?: (rows: T[]) => React.ReactNode;
};
type Props<T> = GroupProps<T> & {
  by: Lane<T> | null;
  /** The field that splits the board across. */
  across?: Lane<T> | null;
  tag?: (r: T) => React.ReactNode;
  /** More records than are loaded: each lane asks for the next page when its end comes into view. */
  more?: { loading: boolean; load: () => void };
};

/** Saves a move: the new place, and the groups it went from and to. */
export function useDrops<T extends { id: string }>({ positionOf, onPlace, onError }: Pick<GroupProps<T>, "positionOf" | "onPlace" | "onError">) {
  return async function go(r: T, moves: { lane: Lane<T>; from: string; to: string }[], others: T[], index: number | null) {
    const jobs: Promise<unknown>[] = [];
    if (index !== null && onPlace && positionOf) jobs.push(onPlace(placeCard(others.map((c) => ({ id: c.id, position: positionOf(c) })), r.id, index)));
    for (const m of moves) if (m.from !== m.to) jobs.push(m.lane.move!(r, m.from, m.to));
    const failed = (await Promise.allSettled(jobs)).find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
    if (failed) onError?.(failed.reason instanceof Error ? failed.reason.message : String(failed.reason), () => void go(r, moves, others, index));
  };
}

/** The box that makes a record in a group, and what happens with what's typed. */
export function useAdder<T extends { id: string }>({ cells, groupsOf, onAdd, positionOf, onPlace, onError }: { cells: T[][]; groupsOf: (cell: number) => { lane: Lane<T>; name: string }[] } & Pick<GroupProps<T>, "onAdd" | "positionOf" | "onPlace" | "onError">) {
  const [adding, setAdding] = useState<Adding | null>(null);
  async function add(cell: number, text: string, end: boolean) {
    const t = text.trim();
    if (!onAdd || !t) return;
    setAdding({ cell, text, end, busy: true });
    try {
      const id = await onAdd(groupsOf(cell), t);
      if (typeof id === "string" && onPlace && positionOf) {
        const there = (cells[cell] ?? []).map((c) => ({ id: c.id, position: positionOf(c) }));
        await onPlace(end ? placeCard(there, id, there.length) : [{ id, position: topOf(there) }]).catch(() => {});
      }
      setAdding(null);
    } catch (e) {
      // The typed value stays, and Retry tries it again.
      setAdding({ cell, text, end, busy: false });
      onError?.(e instanceof Error ? e.message : String(e), () => void add(cell, text, end));
    }
  }
  return { adding, start: (cell: number, end: boolean) => setAdding({ cell, text: "", busy: false, end }), stop: () => setAdding(null), type: (text: string) => setAdding((a) => a && { ...a, text }), add };
}
export function AddForm({ state, label: name, placeholder, onType, onStop, onAdd }: { state: Adding; label: string; placeholder: string; onType: (t: string) => void; onStop: () => void; onAdd: () => void }) {
  return (
    <form className="rounded-lg bg-panel p-1.5 shadow-card" onSubmit={(e) => { e.preventDefault(); onAdd(); }}>
      <span className="flex items-center gap-2">
        {state.busy ? <Loader size={3} className="shrink-0 text-faint" /> : null}
        <input autoFocus value={state.text} disabled={state.busy} onChange={(e) => onType(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onStop()} onBlur={() => !state.text.trim() && !state.busy && onStop()} placeholder={placeholder} aria-label={name} className="h-8 min-w-0 flex-1 rounded-md bg-panel px-2 text-[13px] shadow-input outline-none focus:shadow-focus" />
      </span>
    </form>
  );
}

const NONE = [""];
export function Board<T extends { id: string }>({ columns, shown, rows, by, across, onOpen, onError, tag, positionOf, onPlace, sorted = false, laneTotal, onContext, openId, more, onAdd, addLabel = "Name", noun = "card", empty = true, card: face }: Props<T>) {
  const boardEl = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState<string[]>([]);
  // The end of each lane asks for the next page of records.
  useEffect(() => {
    if (!more) return;
    const io = new IntersectionObserver((seen) => seen.some((x) => x.isIntersecting) && !more.loading && more.load(), { rootMargin: "400px" });
    boardEl.current?.querySelectorAll("[data-lane-end]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  });

  const lanes = by ? laneNames(by, rows, empty && (!by.many || by.options.length <= 12)) : [];
  const bands = across ? laneNames(across, rows, false) : NONE;
  const cols = lanes.length;
  const within = !!onPlace && !!positionOf && !sorted;
  const ordered = (list: T[]) => (positionOf && !sorted ? laneOrder(list, positionOf) : list);
  const cells: T[][] = Array.from({ length: cols * bands.length }, () => []);
  if (by) {
    const at = new Map(lanes.map((l, i) => [l, i]));
    const down = new Map(bands.map((b, i) => [b, i]));
    for (const r of rows) for (const b of across ? across.of(r) : NONE) for (const l of by.of(r)) cells[down.get(b)! * cols + (at.get(l) ?? 0)]!.push(r);
  }
  const placed = cells.map(ordered);
  const laneOfCell = (cell: number) => lanes[cell % cols] ?? "";
  const bandOf = (cell: number) => bands[Math.floor(cell / cols)] ?? "";
  const cellName = (cell: number) => (by ? [across ? laneTitle(across, bandOf(cell)) : null, laneTitle(by, laneOfCell(cell))].filter(Boolean).join(", ") : "");
  const go = useDrops({ positionOf, onPlace, onError });
  const first = columns.find((c) => c.first) ?? columns[0]!;
  const moves = useMoves<T>({
    cells: placed, cols: Math.max(cols, 1), within, cellName, onOpen, onContext,
    nameOf: (r) => label(first.get(r)) || "Untitled",
    // Cards move between lanes when the lane's field can be edited, and between rows when the row's can.
    across: (from, to) => (laneOfCell(from) === laneOfCell(to) || !!by?.move) && (bandOf(from) === bandOf(to) || !!across?.move),
    onDrop: (r: T, from: Spot, to: Spot, others: T[]) => void go(r, [{ lane: by!, from: laneOfCell(from.lane), to: laneOfCell(to.lane) }, ...(across ? [{ lane: across, from: bandOf(from.lane), to: bandOf(to.lane) }] : [])], others, within ? to.index : null),
  });
  const adder = useAdder<T>({ cells: placed, groupsOf: (cell) => [{ lane: by!, name: laneOfCell(cell) }, ...(across ? [{ lane: across, name: bandOf(cell) }] : [])], onAdd, positionOf: within ? positionOf : undefined, onPlace, onError });
  if (!by) return <p className="px-4 py-16 text-center text-[13px] text-muted">Add a choice field to see a board.</p>;

  // Drawn again only when the list itself changes: a drag moves cards, and a lane can hold hundreds.
  const cardBody = (r: T) => <CardFace<T> r={r} face={face} tag={tag} columns={columns} shown={shown} skip={by.key} skip2={across?.key} />;
  const { adding } = adder;
  const canDrag = within || !!by.move || !!across?.move;
  const form = (cell: number) => (adding?.cell === cell ? <AddForm state={adding} label={`New card in ${cellName(cell)}`} placeholder={addLabel} onType={adder.type} onStop={adder.stop} onAdd={() => void adder.add(cell, adding.text, adding.end)} /> : null);
  const cards = (cell: number) =>
    moves.items(cell).map((it) =>
      "gap" in it ? <div key="gap" aria-hidden className="rounded-lg bg-signal-pale shadow-picked" style={{ height: it.gap }} /> : (
        <button
          key={it.key}
          type="button"
          {...moves.card(it.row, it.key, it.at, it.lifted)}
          aria-current={openId === it.row.id || undefined}
          style={it.lifted ? undefined : { contentVisibility: "auto", containIntrinsicSize: "auto 72px" }}
          className={`block w-full touch-manipulation rounded-lg px-3 py-2.5 text-left select-none transition-[box-shadow,transform,opacity,background-color] duration-[var(--duration-fast)] active:scale-[0.98] ${it.lifted ? "bg-panel shadow-pop scale-[1.02]" : openId === it.row.id ? "bg-signal-pale shadow-picked" : "bg-panel shadow-card hover:shadow-hover"} ${canDrag ? "cursor-grab active:cursor-grabbing" : ""}`}
        >
          {cardBody(it.row)}
        </button>
      ),
    );
  const inLane = (li: number) => bands.reduce((n, _, b) => n + placed[b * cols + li]!.length, 0);
  // A lane wears its choice's color: a light fill, an edge, and a solid name.
  const wear = (lane: string, over: boolean) => { const c = hue(by.tones?.[lane] ?? "gray"); return { backgroundColor: `color-mix(in oklab, var(--${c}-3) ${over ? 100 : 50}%, var(--color-panel))`, borderColor: `color-mix(in oklab, var(--${c}-9) ${over ? 70 : 28}%, transparent)` }; };
  const head = (lane: string, li: number, cell: number | null) => {
    const sum = laneTotal?.(cell === null ? rows.filter((r) => by.of(r).includes(lane)) : placed[cell]!);
    return (
      <>
        <span className="min-w-0 rounded-md px-2 py-0.5 wrap-anywhere text-[13px] font-medium text-inverted" style={{ backgroundColor: `var(--${hue(by.tones?.[lane] ?? "gray")}-11)` }}>{laneTitle(by, lane)}</span>
        <span className="text-[12px] text-muted tabular-nums">{fmtNum(cell === null ? inLane(li) : placed[cell]!.length)}</span>
        {sum !== null && sum !== undefined && sum !== "" ? <span className="text-[12px] text-muted tabular-nums">{sum}</span> : null}
      </>
    );
  };

  if (across)
    return (
      <div ref={boardEl} className="h-full min-h-0 overflow-auto">
        <div className="min-w-max px-[var(--gutter)] pb-6">
          <div className="sticky top-0 z-10 flex gap-3 bg-panel pt-3 pb-2">
            {lanes.map((lane, li) => <div key={lane || "none"} style={wear(lane, false)} className="flex min-h-10 w-72 shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border px-2 py-1">{head(lane, li, null)}</div>)}
          </div>
          {bands.map((band, bi) => {
            const shut = folded.includes(band);
            const count = new Set(lanes.flatMap((_, li) => placed[bi * cols + li]!.map((r) => r.id))).size;
            return (
              <section key={band || "none"} aria-label={laneTitle(across, band)} className="border-t border-line-light first-of-type:border-t-0">
                <h3 className="sticky left-[var(--gutter)] w-fit max-w-[calc(100vw-2*var(--gutter))]">
                  <button type="button" aria-expanded={!shut} onClick={() => setFolded(shut ? folded.filter((f) => f !== band) : [...folded, band])} className="flex min-h-9 items-center gap-2 rounded-md pr-2 text-left text-[13px] font-medium outline-none hover:bg-hover focus-visible:shadow-focus">
                    <ChevronRight size={14} className={`shrink-0 text-faint transition-transform duration-[var(--duration-fast)] ${shut ? "" : "rotate-90"}`} />
                    <span className="wrap-anywhere">{laneTitle(across, band)}</span>
                    <span className="font-normal text-muted tabular-nums">{fmtNum(count)}</span>
                  </button>
                </h3>
                {shut ? null : (
                  <div className="flex gap-3 pb-3">
                    {lanes.map((lane, li) => {
                      const cell = bi * cols + li;
                      return (
                        <div key={lane || "none"} ref={moves.cell(cell)} role="group" aria-label={cellName(cell)} style={wear(lane, moves.over(cell))} className="group/cell flex w-72 shrink-0 flex-col gap-2 rounded-xl border p-2 transition-colors duration-[var(--duration-fast)]">
                          {cards(cell)}
                          {form(cell)}
                          {onAdd && adding?.cell !== cell ? (
                            <button type="button" aria-label={`Add to ${cellName(cell)}`} onClick={() => adder.start(cell, true)} className="flex min-h-8 items-center gap-2 rounded-lg px-2 text-left text-[13px] text-muted outline-none hover:bg-panel hover:text-ink focus-visible:shadow-focus">
                              <Plus size={14} className="shrink-0" /> Add {noun}
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
        {moves.ghost(cardBody, "px-3 py-2.5")}
        {moves.say}
      </div>
    );

  return (
    <div ref={boardEl} className="flex h-full min-h-0 gap-3 overflow-x-auto px-[var(--gutter)] py-3">
      {lanes.map((lane, li) => (
        <section key={lane || "none"} aria-label={laneTitle(by, lane)} style={wear(lane, moves.over(li))} className="flex w-72 shrink-0 flex-col rounded-xl border transition-colors duration-[var(--duration-fast)]">
          <header className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 pt-1.5 pr-1.5 pl-2">
            {head(lane, li, li)}
            {onAdd ? <IconButton label={`Add to ${laneTitle(by, lane)}`} align="end" className="ml-auto size-7" onClick={() => adder.start(li, false)}><Plus size={14} /></IconButton> : null}
          </header>
          <div ref={moves.cell(li)} className="min-h-3 space-y-2 overflow-y-auto px-2 pt-1 pb-2">
            {adding?.end ? null : form(li)}
            {cards(li)}
            {adding?.end ? form(li) : null}
            {more ? <div aria-hidden data-lane-end className="flex h-6 items-center justify-center">{more.loading ? <Loader size={3} className="text-faint" /> : null}</div> : null}
          </div>
          {onAdd && adding?.cell !== li ? (
            <button type="button" onClick={() => adder.start(li, true)} className="mx-2 mb-2 flex min-h-8 shrink-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] text-muted outline-none hover:bg-panel hover:text-ink focus-visible:shadow-focus">
              <Plus size={14} className="shrink-0" /> Add {noun}
            </button>
          ) : null}
        </section>
      ))}
      {moves.ghost(cardBody, "px-3 py-2.5")}
      {moves.say}
    </div>
  );
}

/** What a card says. */
function Say<T extends { id: string }>({ r, face, tag, columns, shown, skip, skip2 }: { r: T; face?: Face<T>; tag?: (r: T) => React.ReactNode; columns: Column<T>[]; shown: Column<T>[]; skip: string; skip2?: string }) {
  const first = columns.find((c) => c.first) ?? columns[0]!;
  const fields = details(columns, shown, skip, !!face && !face.few).filter((c) => c.key !== skip2 && !face?.covers.includes(c.key));
  return (
    <>
      {face ? face.draw(r, (key) => shown.some((c) => c.key === key)) : <span className="block wrap-anywhere text-[13px] font-medium">{first.render(r)}</span>}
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
export const CardFace = memo(Say) as typeof Say;
