"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { firstDayOfWeek, fmtDate, fmtParts } from "@/lib/format";
import { drag as dragTo, fromDay, room, shift, toDay, weekdayOf, type Grip, type Span, type Tie, type TieKind } from "@/lib/schedule";
import { isoDay } from "@/lib/calendarGrid";
import { Floating, OnTop } from "./Floating";
import { X } from "./Icons";
import { label } from "./lanes";
import type { Column } from "./ListTools";
import { followPointer, wasDrag } from "./pointer";
import { hue, Segmented, type Tone } from "./ui";

// Bars from start to due date, one row per record. Only what's on screen is drawn, so a thousand rows scroll like ten.
// A bar is dragged to move it and by its ends to resize it, and what's linked to it is pushed along (lib/schedule). Dragging across an empty row gives it dates.

export type Zoom = "week" | "month" | "quarter";
export type Moved = { id: string; start_on: string | null; due_at: string | null; /** The dates it was moved from. It's only saved while they're still the same. */ from: { start_on: string | null; due_at: string | null } };
export type TimelineTools<T> = {
  /** Every record links can push, also those the filters leave out. */
  all: T[];
  dates: (r: T) => { start: string | null; end: string | null };
  /** Links between bars. Without them, bars can't be linked. */
  ties?: Tie[];
  tone: (r: T) => Tone;
  done: (r: T) => boolean;
  onMove: (items: Moved[]) => Promise<void>;
  onTie?: (a: string, b: string, kind: TieKind) => Promise<void>;
  onUntie?: (id: string) => Promise<void>;
};
const PX: Record<Zoom, number> = { week: 44, month: 18, quarter: 7 };
/** Empty days on both sides of the dates there are. */
const PAD: Record<Zoom, number> = { week: 45, month: 120, quarter: 300 };
const ROW = 36;
const HEAD = 44;
const NO_TIES: Tie[] = [];
const FAR = 7300;
const SAY: Record<TieKind, string> = { blocks: "Finish to start", starts: "Start to start", finishes: "Finish to finish" };
const RULE: Record<TieKind, string> = { blocks: "can start once this is finished:", starts: "can start once this has started:", finishes: "can finish once this is finished:" };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
type Bar = { from: number; to: number };
const TODAY = () => toDay(isoDay(new Date()))!;
/** Where a bar is drawn. A year typed wrong is drawn at the edge, and keeps its real date. */
const barOf = (s: Span | undefined): Bar | null => {
  if (!s || (s.start === null && s.end === null)) return null;
  const [lo, hi] = [TODAY() - FAR, TODAY() + FAR];
  return { from: clamp(s.start ?? s.end!, lo, hi), to: clamp(s.end ?? s.start!, lo, hi) };
};
type Act =
  | { kind: "bar"; id: string; grip: Grip; x: number; y: number; days: number }
  | { kind: "draw"; id: string; from: number; to: number; x: number; y: number }
  | { kind: "tie"; id: string; end: boolean; /** Where the pointer is on the chart. */ px: number; py: number; to: { id: string; end: boolean } | null };

export function TimelineView<T extends { id: string }>({ columns, rows, tools, zoom, weekends, onZoom, onOpen, onContext, openId, noun }: {
  columns: Column<T>[]; rows: T[]; tools: TimelineTools<T>; zoom: Zoom; weekends: boolean; onZoom: (z: Zoom) => void; onOpen: (r: T) => void; onContext?: (e: React.MouseEvent, r: T) => void; openId?: string | null; noun: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const pin = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState({ top: 0, left: 0, w: 1200, h: 800 });
  const [act, setActNow] = useState<Act | null>(null);
  const now = useRef<Act | null>(null);
  const setAct = (a: Act | null) => { now.current = a; setActNow(a); };
  const [picked, setPicked] = useState<{ id: string; x: number; y: number } | null>(null);
  // Arrow keys move a bar a day at a time. It's saved once they rest.
  const [nudge, setNudge] = useState<{ id: string; grip: Grip; days: number } | null>(null);
  const today = toDay(isoDay(new Date()))!;
  const px = PX[zoom];
  const first = columns.find((c) => c.first) ?? columns[0]!;
  const nameOf = (r: T) => label(first.get(r)) || "Untitled";

  const spans = useMemo(() => new Map(tools.all.map((r) => { const d = tools.dates(r); return [r.id, { start: toDay(d.start), end: toDay(d.end) }] as const; })), [tools]);
  const [low, high] = useMemo(() => {
    let lo = today;
    let hi = today;
    for (const s of spans.values()) { const b = barOf(s); if (b) { lo = Math.min(lo, b.from, b.to); hi = Math.max(hi, b.from, b.to); } }
    return [lo, hi];
  }, [spans, today]);
  // The scale only grows while it's open: a bar dragged past an end never moves the days under the pointer.
  const [range, setRange] = useState({ zoom, from: low - PAD[zoom], to: high + PAD[zoom] });
  if (range.zoom !== zoom || low - range.from < 14 || range.to - high < 14)
    setRange({ zoom, from: range.zoom === zoom ? Math.min(range.from, low - PAD[zoom]) : low - PAD[zoom], to: range.zoom === zoom ? Math.max(range.to, high + PAD[zoom]) : high + PAD[zoom] });
  const x = (d: number) => (d - range.from) * px;
  const width = (range.to - range.from + 1) * px;

  const change = act?.kind === "bar" ? act : nudge;
  const ties = tools.ties ?? NO_TIES;
  const moved = change && spans.has(change.id) ? shift(spans, ties, change.id, dragTo(spans.get(change.id)!, change.grip, change.days)) : null;
  const spanOf = (id: string): Span | undefined => (act?.kind === "draw" && act.id === id ? { start: Math.min(act.from, act.to), end: Math.max(act.from, act.to) } : (moved?.get(id) ?? spans.get(id)));
  const rowAt = useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows]);

  function save(m: Map<string, Span>) {
    const items = [...m].filter(([id, s]) => { const was = spans.get(id); return was?.start !== s.start || was?.end !== s.end; }).map(([id, s]) => { const was = spans.get(id); return { id, start_on: fromDay(s.start), due_at: fromDay(s.end), from: { start_on: fromDay(was?.start ?? null), due_at: fromDay(was?.end ?? null) } }; });
    if (items.length) void tools.onMove(items);
  }
  const pending = useRef<{ timer: number; run: () => void } | null>(null);
  const flush = () => { const p = pending.current; pending.current = null; if (p) { clearTimeout(p.timer); p.run(); } };
  // Leaving the page saves what the keys moved.
  const flushNow = useRef(flush);
  useEffect(() => { flushNow.current = flush; });
  useEffect(() => () => flushNow.current(), []);
  function press(id: string, grip: Grip, by: number) {
    const same = nudge?.id === id && nudge.grip === grip;
    if (!same) flush();
    const next = { id, grip, days: (same ? nudge.days : 0) + by };
    setNudge(next);
    if (pending.current) clearTimeout(pending.current.timer);
    const run = () => { setNudge(null); const l = live.current; l.save(shift(l.spans, ties, id, dragTo(l.spans.get(id)!, grip, next.days))); };
    pending.current = { run, timer: window.setTimeout(() => flushNow.current(), 700) };
  }

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSeen({ top: el.scrollTop, left: el.scrollLeft, w: el.clientWidth, h: el.clientHeight });
    let frame = 0;
    const on = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(read); };
    el.addEventListener("scroll", on, { passive: true });
    const size = new ResizeObserver(on);
    size.observe(el);
    return () => { cancelAnimationFrame(frame); el.removeEventListener("scroll", on); size.disconnect(); };
  }, []);
  const side = seen.w < 640 ? 128 : 264;
  const show = (day: number, smooth = false) => box.current?.scrollTo({ left: x(day) - (box.current.clientWidth - side) / 3, behavior: smooth ? "smooth" : "auto" });
  // Opens on today, and keeps the day in the middle when the scale changes.
  const middle = useRef<number | null>(null);
  const was = useRef(range);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const old = was.current;
    was.current = range;
    if (middle.current === null) { middle.current = today; show(today); }
    else if (old.zoom !== range.zoom) show(old.from + (el.scrollLeft + (el.clientWidth - side) / 3) / PX[old.zoom]);
    else if (old.from !== range.from) el.scrollLeft += (old.from - range.from) * px;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  /** The day under the pointer, and the row. */
  const at = (cx: number, cy: number) => {
    const b = box.current!.getBoundingClientRect();
    const day = Math.floor((cx - b.left - side + box.current!.scrollLeft) / px) + range.from;
    return { day, row: rows[Math.floor((cy - b.top - HEAD + box.current!.scrollTop) / ROW)] };
  };
  const live = useRef({ at, save, spans, rowAt });
  useEffect(() => { live.current = { at, save, spans, rowAt }; });

  function grab(e: React.PointerEvent<HTMLElement>, id: string, grip: Grip) {
    e.stopPropagation();
    flush();
    const from = at(e.clientX, e.clientY).day;
    followPointer(e, {
      now: grip !== "move",
      inside: () => box.current,
      start: (cx, cy) => setAct({ kind: "bar", id, grip, x: cx, y: cy, days: 0 }),
      move: (cx, cy) => setAct({ kind: "bar", id, grip, x: cx, y: cy, days: live.current.at(cx, cy).day - from }),
      end: () => { const a = now.current; setAct(null); if (a?.kind === "bar") live.current.save(shift(live.current.spans, ties, id, dragTo(live.current.spans.get(id)!, grip, a.days))); },
      cancel: () => setAct(null),
    });
  }
  function draw(e: React.PointerEvent<HTMLElement>, id: string) {
    const from = at(e.clientX, e.clientY).day;
    followPointer(e, {
      inside: () => box.current,
      start: (cx, cy) => setAct({ kind: "draw", id, from, to: from, x: cx, y: cy }),
      move: (cx, cy) => setAct({ kind: "draw", id, from, to: live.current.at(cx, cy).day, x: cx, y: cy }),
      end: () => { const a = now.current; setAct(null); if (a?.kind === "draw") live.current.save(new Map([[id, { start: Math.min(a.from, a.to), end: Math.max(a.from, a.to) }]])); },
      cancel: () => setAct(null),
    });
  }
  function link(e: React.PointerEvent<HTMLElement>, id: string, end: boolean) {
    e.stopPropagation();
    const spot = (cx: number, cy: number) => { const el = box.current!; const r = el.getBoundingClientRect(); return { px: cx - r.left - side + el.scrollLeft, py: cy - r.top - HEAD + el.scrollTop }; };
    followPointer(e, {
      now: true,
      inside: () => box.current,
      start: (cx, cy) => setAct({ kind: "tie", id, end, ...spot(cx, cy), to: null }),
      move: (cx, cy) => {
        const { day, row } = live.current.at(cx, cy);
        const b = row && row.id !== id ? barOf(live.current.spans.get(row.id)) : null;
        setAct({ kind: "tie", id, end, ...spot(cx, cy), to: b && day >= b.from - 1 && day <= b.to + 1 ? {
          id: row!.id,
          // One after the other is what's usually meant. The same ends only link when it's dropped right on that end.
          end: end ? b.to > b.from && day >= b.to : b.to === b.from || day > b.from,
        } : null });
      },
      end: () => {
        const a = now.current;
        setAct(null);
        if (a?.kind !== "tie" || !a.to) return;
        // From the end of one bar to the start of the other, or the same the other way around.
        const kind: TieKind = a.end === a.to.end ? (a.end ? "finishes" : "starts") : "blocks";
        const swap = kind === "blocks" && !a.end;
        void tools.onTie?.(swap ? a.to.id : a.id, swap ? a.id : a.to.id, kind);
      },
      cancel: () => setAct(null),
    });
  }

  // What's on screen, and a little around it.
  const topRow = clamp(Math.floor(seen.top / ROW) - 6, 0, rows.length);
  const endRow = clamp(Math.ceil((seen.top + seen.h) / ROW) + 6, 0, rows.length);
  const dayFrom = clamp(range.from + Math.floor(seen.left / px) - 7, range.from, range.to);
  const dayTo = clamp(range.from + Math.ceil((seen.left + seen.w) / px) + 7, range.from, range.to);
  const days = Array.from({ length: Math.max(dayTo - dayFrom + 1, 0) }, (_, i) => dayFrom + i);
  const dateOf = (d: number) => new Date(`${fromDay(d)}T12:00:00`);
  const weekStart = firstDayOfWeek();
  const isFirst = (d: number) => (zoom === "quarter" ? dateOf(d).getDate() === 1 && dateOf(d).getMonth() % 3 === 0 : dateOf(d).getDate() === 1);
  /** The months or quarters above the days, each from where it starts. */
  const tops = days.filter((d, i) => !i || isFirst(d)).map((d) => {
    const t = dateOf(d);
    const start = zoom === "quarter" ? new Date(t.getFullYear(), Math.floor(t.getMonth() / 3) * 3, 1, 12) : new Date(t.getFullYear(), t.getMonth(), 1, 12);
    const next = new Date(start.getFullYear(), start.getMonth() + (zoom === "quarter" ? 3 : 1), 1, 12);
    return { from: toDay(isoDay(start))!, to: toDay(isoDay(next))!, text: zoom === "quarter" ? `Q${Math.floor(start.getMonth() / 3) + 1} ${start.getFullYear()}` : fmtParts(start, { month: "long", year: "numeric" }) };
  });
  const marks = zoom === "quarter" ? days.filter((d) => dateOf(d).getDate() === 1).map((d) => ({ d, text: fmtParts(dateOf(d), { month: "short" }) })) : zoom === "month" ? days.filter((d) => weekdayOf(d) === weekStart).map((d) => ({ d, text: String(dateOf(d).getDate()) })) : days.map((d) => ({ d, text: `${fmtParts(dateOf(d), { weekday: "short" }).slice(0, 2)} ${dateOf(d).getDate()}` }));

  const lines = ties.flatMap((t) => {
    const [ra, rb] = [rowAt.get(t.a), rowAt.get(t.b)];
    if (ra === undefined || rb === undefined || Math.max(ra, rb) < topRow || Math.min(ra, rb) > endRow) return [];
    const [sa, sb] = [spanOf(t.a), spanOf(t.b)];
    const [a, b] = [barOf(sa), barOf(sb)];
    if (!a || !b) return [];
    const out = t.kind !== "starts";
    const into = t.kind === "finishes";
    const x1 = out ? x(a.to + 1) : x(a.from);
    const x2 = into ? x(b.to + 1) : x(b.from);
    const [y1, y2] = [ra * ROW + ROW / 2, rb * ROW + ROW / 2];
    const s1 = x1 + (out ? 10 : -10);
    const s2 = x2 + (into ? 10 : -10);
    const mid = y2 > y1 ? y2 - ROW / 2 : y2 + ROW / 2;
    const path = (out && !into && s1 <= s2) || out === into ? `M${x1} ${y1}H${out === into ? (out ? Math.max(s1, s2) : Math.min(s1, s2)) : s1}V${y2}H${x2}` : `M${x1} ${y1}H${s1}V${mid}H${s2}V${y2}H${x2}`;
    return [{ t, path, tip: { x: x2, y: y2, left: into }, bad: (room(t.kind, sa!, sb!) ?? 0) < 0 }];
  });
  const span = (s: Span | undefined) => {
    const [a, b] = [s?.start ?? s?.end ?? null, s?.end ?? s?.start ?? null];
    return a === null || b === null ? "" : a === b ? fmtDate(fromDay(a)!, { year: true }) : `${fmtDate(fromDay(a)!)} – ${fmtDate(fromDay(b)!, { year: true })}`;
  };
  const byId = (id: string) => tools.all.find((r) => r.id === id);
  const line = picked ? ties.find((t) => t.id === picked.id) : null;
  const pushed = moved ? [...moved.keys()].length - 1 : 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-line px-(--gutter) py-1.5">
        <Segmented value={zoom} onChange={onZoom} options={[{ value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "quarter", label: "Quarter" }]} />
        <button type="button" onClick={() => show(today, true)} className="h-7 rounded-md px-2 text-[12px] text-muted outline-none hover:bg-hover hover:text-ink focus-visible:shadow-focus">Today</button>
      </div>
      {!rows.length ? <p className="px-4 py-16 text-center text-[13px] text-muted">No matches</p> : (
        <div ref={box} role="region" aria-label="Timeline" className="relative min-h-0 flex-1 overflow-auto overscroll-x-contain">
          <div className="relative" style={{ width: side + width, height: HEAD + rows.length * ROW + 24 }}>
            <div className="sticky top-0 z-20 border-b border-line bg-canvas text-[12px]" style={{ height: HEAD }}>
              <span className="sticky left-0 z-10 flex items-center border-r border-line bg-canvas px-(--gutter) text-muted" style={{ width: side, height: HEAD - 1 }}>{first.label}</span>
              <div aria-hidden className="absolute top-0" style={{ left: side }}>
                {tops.map((m) => <span key={m.from} className="absolute top-0 h-[22px] overflow-clip border-l border-line" style={{ left: x(m.from), width: (m.to - m.from) * px }}><span className="sticky left-[calc(var(--side)+8px)] inline-block pl-2 leading-[22px] font-medium whitespace-nowrap" style={{ "--side": `${side}px` } as React.CSSProperties}>{m.text}</span></span>)}
                {marks.map((m) => <span key={m.d} className={`absolute top-[22px] h-[21px] leading-[20px] whitespace-nowrap tabular-nums ${m.d === today ? "font-medium text-signal-ink" : "text-muted"} ${zoom === "week" ? "text-center" : "pl-1"}`} style={{ left: x(m.d), width: zoom === "week" ? px : undefined }}>{m.text}</span>)}
              </div>
            </div>
            <div aria-hidden className="pointer-events-none absolute" style={{ left: side, top: HEAD, height: rows.length * ROW }}>
              {zoom !== "quarter" && weekends ? days.filter((d) => weekdayOf(d) % 6 === 0).map((d) => <span key={d} className="absolute inset-y-0 bg-canvas" style={{ left: x(d), width: px }} />) : null}
              {marks.map((m) => <span key={m.d} className="absolute inset-y-0 w-px bg-line-light" style={{ left: x(m.d) }} />)}
              <span className="absolute inset-y-0 w-0.5 bg-signal opacity-60" style={{ left: x(today) + px / 2 }} />
            </div>
            {rows.slice(topRow, endRow).map((r, k) => {
              const i = topRow + k;
              const s = spanOf(r.id);
              const b = barOf(s);
              const done = tools.done(r);
              const c = hue(tools.tone(r));
              const w = b ? (b.to - b.from + 1) * px : 0;
              const inside = w > 140;
              const lit = act?.kind === "tie" && act.to?.id === r.id;
              return (
                <div key={r.id} onContextMenu={onContext ? (e) => { if (!now.current) onContext(e, r); } : undefined} className={`group/line absolute left-0 flex border-b border-line-light ${openId === r.id ? "bg-signal-pale" : "hover:bg-hover"}`} style={{ top: HEAD + i * ROW, height: ROW, width: side + width }}>
                  <button type="button" onClick={() => onOpen(r)} title={nameOf(r)} className={`sticky left-0 z-10 shrink-0 truncate border-r border-line px-(--gutter) text-left text-[13px] outline-none focus-visible:shadow-focus ${openId === r.id ? "bg-signal-pale" : "bg-panel"} ${done ? "text-muted" : ""}`} style={{ width: side }}>{nameOf(r)}</button>
                  {b ? (
                    <div className="absolute top-1.5" style={{ left: side + x(b.from), width: w, height: ROW - 12 }}>
                      <button
                        type="button"
                        data-bar={r.id}
                        aria-label={`${nameOf(r)}, ${span(s)}`}
                        title={`${nameOf(r)}\n${span(s)}`}
                        onPointerDown={(e) => grab(e, r.id, "move")}
                        onClick={() => { if (!wasDrag()) onOpen(r); }}
                        onKeyDown={(e) => {
                          const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
                          if (by) { e.preventDefault(); press(r.id, e.shiftKey ? "end" : "move", by); }
                          else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                            const all = [...box.current!.querySelectorAll<HTMLElement>("[data-bar]")];
                            const next = all[all.indexOf(e.currentTarget) + (e.key === "ArrowDown" ? 1 : -1)];
                            if (next) { e.preventDefault(); next.focus(); }
                          }
                        }}
                        className={`relative flex h-full w-full touch-manipulation items-center rounded-md border text-left text-[12px] outline-none select-none focus-visible:shadow-focus ${act?.kind === "bar" && act.id === r.id ? "cursor-grabbing shadow-pop" : "cursor-grab"} ${lit ? "shadow-picked" : ""} ${done ? "opacity-60" : ""}`}
                        style={{ backgroundColor: `var(--${c}-3)`, borderColor: `color-mix(in oklab, var(--${c}-9) 55%, transparent)`, ...(s!.start === null || s!.end === null ? { borderStyle: "dashed" } : {}) }}
                      >
                        <span className={`truncate ${inside ? "px-2" : "pointer-events-none absolute left-full ml-4 whitespace-nowrap text-muted"}`}>{nameOf(r)}</span>
                      </button>
                      <span aria-hidden onPointerDown={(e) => grab(e, r.id, "start")} className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize touch-none rounded-l-md hover:bg-line-strong" />
                      <span aria-hidden onPointerDown={(e) => grab(e, r.id, "end")} className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize touch-none rounded-r-md hover:bg-line-strong" />
                      {(tools.onTie ? ([false, true] as const) : []).map((end) => <span key={String(end)} aria-hidden title="Drag to another bar to link them" data-link={end ? "end" : "start"} onPointerDown={(e) => link(e, r.id, end)} className={`absolute top-1/2 size-3 -translate-y-1/2 cursor-crosshair touch-none rounded-full border-2 border-panel opacity-0 group-hover/line:opacity-100 ${end ? "-right-3.5" : "-left-3.5"}`} style={{ backgroundColor: `var(--${c}-9)` }} />)}
                    </div>
                  ) : (
                    <div data-empty={r.id} onPointerDown={(e) => draw(e, r.id)} className="relative cursor-crosshair touch-manipulation" style={{ width }}>
                      <span className="pointer-events-none sticky inline-block pl-3 text-[12px] leading-9 text-faint opacity-0 group-hover/line:opacity-100" style={{ left: side }}>Drag to set dates</span>
                    </div>
                  )}
                </div>
              );
            })}
            <svg className="pointer-events-none absolute z-[5]" style={{ left: side, top: HEAD }} width={width} height={rows.length * ROW}>
              {lines.map(({ t, path, tip, bad }) => {
                const ink = bad ? "var(--color-danger)" : picked?.id === t.id ? "var(--color-ink)" : "var(--gray-9)";
                const [from, to] = [byId(t.a), byId(t.b)];
                const open = (cx: number, cy: number) => setPicked({ id: t.id, x: cx, y: cy });
                return (
                  <g key={t.id} role="button" tabIndex={0} aria-label={`${SAY[t.kind]}: ${from ? nameOf(from) : ""} to ${to ? nameOf(to) : ""}${bad ? ", dates don't fit" : ""}`} className="pointer-events-auto cursor-pointer outline-none [&:focus-visible>path]:stroke-[3]" onClick={(e) => open(e.clientX, e.clientY)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); open(b.left, b.top); } }}>
                    <path d={path} fill="none" stroke="transparent" strokeWidth={10} style={{ pointerEvents: "stroke" }} />
                    <path d={path} fill="none" stroke={ink} strokeWidth={1.5} strokeLinejoin="round" />
                    <path d={tip.left ? `M${tip.x} ${tip.y}l6 -4v8z` : `M${tip.x} ${tip.y}l-6 -4v8z`} fill={ink} />
                  </g>
                );
              })}
              {act?.kind === "tie" ? (() => {
                const b = barOf(spans.get(act.id))!;
                return <line x1={x(act.end ? b.to + 1 : b.from)} y1={(rowAt.get(act.id) ?? 0) * ROW + ROW / 2} x2={act.px} y2={act.py} stroke="var(--color-ink)" strokeWidth={1.5} strokeDasharray="4 3" />;
              })() : null}
            </svg>
          </div>
        </div>
      )}
      {act && act.kind !== "tie" ? <OnTop><div aria-hidden className="pointer-events-none fixed z-[70] rounded-md bg-ink px-2 py-1 text-[12px] whitespace-nowrap text-inverted" style={{ left: act.x + 12, top: act.y + 14 }}>{span(spanOf(act.id))}{pushed > 0 ? `, moves ${pushed} more` : ""}</div></OnTop> : null}
      {line && picked ? (
        <>
        <span ref={pin} aria-hidden className="fixed size-px" style={{ left: picked.x, top: picked.y }} />
        <Floating anchor={pin} gap={8} onClose={() => setPicked(null)} role="dialog" aria-label="Link between tasks" className="w-72 rounded-lg bg-panel p-3 text-[13px] shadow-pop">
          <p className="text-[12px] text-muted">{SAY[line.kind]}</p>
          <p className="mt-1 wrap-anywhere"><span className="font-medium">{byId(line.b) ? nameOf(byId(line.b)!) : `This ${noun}`}</span> {RULE[line.kind]} <span className="font-medium">{byId(line.a) ? nameOf(byId(line.a)!) : noun}</span></p>
          <button type="button" onClick={() => { setPicked(null); void tools.onUntie?.(line.id); }} className="mt-2 flex h-8 items-center gap-1.5 rounded-md px-2 text-danger outline-none hover:bg-hover focus-visible:shadow-focus"><X size={13} /> Remove link</button>
        </Floating>
        </>
      ) : null}
    </div>
  );
}
