"use client";

import { memo, useRef, useState } from "react";
import { addDays, dayOf, isoDay, monthGrid } from "@/lib/calendarGrid";
import { firstDayOfWeek, fmtDate, fmtParts, weekdayNames } from "@/lib/format";
import { OnTop } from "./Floating";
import { ChevronRight, Plus } from "./Icons";
import { label } from "./lanes";
import type { Column, Value } from "./ListTools";
import { followPointer, wasDrag } from "./pointer";
import { IconButton, Segmented } from "./ui";

// Days with each record on the day of its date field, a month or a week at a time. A record is dragged to another day.

const FEW = 4;
const dayKey = (v: Value) => { const s = String(v ?? ""); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const d = new Date(s); return s && Number.isFinite(d.getTime()) ? isoDay(d) : null; };

export function CalendarView<T extends { id: string }>({ columns, rows, by, onOpen, onError, onAdd, openId, week, weekends, onWeek, look, noun = "record" }: {
  columns: Column<T>[]; rows: T[]; by: Column<T> | null; onOpen: (r: T) => void; onError?: (m: string, retry?: () => void) => void; openId?: string | null;
  /** Makes a record on a day. */
  onAdd?: (day: string, text: string) => Promise<string | void>;
  week: boolean; weekends: boolean; onWeek: (on: boolean) => void;
  /** What a record shows. */
  look?: (r: T) => React.ReactNode;
  noun?: string;
}) {
  const [day, setDay] = useState(() => isoDay(new Date()));
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ day: string; text: string; busy: boolean } | null>(null);
  const [drag, setDrag] = useState<{ r: T; x: number; y: number; to: string | null } | null>(null);
  const cells = useRef(new Map<string, HTMLElement>());
  const now = useRef<typeof drag>(null);
  if (!by) return <p className="px-4 py-16 text-center text-[13px] text-muted">Add a date field to see a calendar.</p>;
  const first = columns.find((c) => c.first) ?? columns[0]!;
  const start = firstDayOfWeek();
  const at = dayOf(day)!;
  const today = isoDay(new Date());
  const from = addDays(at, -((at.getDay() - start + 7) % 7));
  const days = (week ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : monthGrid(at.getFullYear(), at.getMonth(), start).flat()).filter((d) => weekends || (d.getDay() !== 0 && d.getDay() !== 6));
  const cols = weekends ? 7 : 5;
  const names = weekdayNames().filter((_, i) => weekends || ![0, 6].includes((start + i) % 7));
  const on = new Map<string, T[]>();
  for (const r of rows) { const k = dayKey(by.get(r)); if (k) on.set(k, [...(on.get(k) ?? []), r]); }
  const step = (n: number) => setDay(isoDay(week ? addDays(at, n * 7) : new Date(at.getFullYear(), at.getMonth() + n, 1, 12)));
  const edit = by.edit?.type === "date" ? by.edit : null;
  const move = (r: T, to: string): void => void edit!.save(r, to).catch((e) => onError?.(e instanceof Error ? e.message : String(e), () => move(r, to)));
  const put = (d: typeof drag) => { now.current = d; setDrag(d); };
  const dayAt = (x: number, y: number) => { for (const [k, el] of cells.current) { const b = el.getBoundingClientRect(); if (x >= b.left && x < b.right && y >= b.top && y < b.bottom) return k; } return null; };
  const down = (e: React.PointerEvent<HTMLElement>, r: T) =>
    followPointer(e, {
      start: (x, y) => put({ r, x, y, to: dayAt(x, y) }),
      move: (x, y) => put({ r, x, y, to: dayAt(x, y) }),
      end: () => { const d = now.current; put(null); if (d?.to && d.to !== dayKey(by.get(r))) move(r, d.to); },
      cancel: () => put(null),
      inside: () => cells.current.values().next().value,
    });
  async function add() {
    if (!adding?.text.trim() || adding.busy || !onAdd) return;
    const { day: d, text } = adding;
    setAdding({ ...adding, busy: true });
    try { await onAdd(d, text.trim()); setAdding(null); } catch (e) { setAdding({ day: d, text, busy: false }); onError?.(e instanceof Error ? e.message : String(e)); }
  }
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-1 border-b border-line px-4 py-1.5">
        <span className="mr-2 text-[13px] font-medium">{week ? `${fmtDate(days[0]!)} – ${fmtDate(days.at(-1)!, { year: true })}` : fmtParts(at, { month: "long", year: "numeric" })}</span>
        <IconButton label={week ? "Last week" : "Last month"} className="size-7" onClick={() => step(-1)}><ChevronRight size={14} className="rotate-180" /></IconButton>
        <IconButton label={week ? "Next week" : "Next month"} className="size-7" onClick={() => step(1)}><ChevronRight size={14} /></IconButton>
        <button type="button" onClick={() => setDay(today)} className="ml-1 h-7 rounded-md px-2 text-[12px] text-muted outline-none hover:bg-hover hover:text-ink focus-visible:shadow-focus">Today</button>
        <span className="ml-auto text-[12px] text-faint">{by.label}</span>
        <Segmented value={week ? "week" : "month"} onChange={(v) => onWeek(v === "week")} options={[{ value: "month", label: "Month" }, { value: "week", label: "Week" }]} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className={`flex min-h-full flex-col ${week ? "min-w-[640px]" : "min-w-[480px]"}`}>
          <div className="sticky top-0 z-[5] grid shrink-0 border-b border-line bg-canvas" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {names.map((d) => <span key={d} className="px-2 py-1.5 text-[12px] text-muted">{d}</span>)}
          </div>
          <div className="grid flex-1 auto-rows-[minmax(6rem,auto)]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {days.map((d) => {
              const k = isoDay(d);
              const all = on.get(k) ?? [];
              const few = week || open === k || all.length <= FEW + 1 ? all : all.slice(0, FEW);
              const inMonth = week || d.getMonth() === at.getMonth();
              return (
                <div key={k} ref={(el) => { if (el) cells.current.set(k, el); else cells.current.delete(k); }} role="group" aria-label={fmtDate(d, { year: true, weekday: "long" })} className={`group/day min-w-0 border-r border-b border-line p-1.5 ${drag?.to === k ? "bg-signal-pale" : inMonth ? "" : "bg-canvas"}`}>
                  <div className="flex min-h-6 items-center justify-between">
                    <span className={`inline-flex size-5 items-center justify-center rounded text-[12px] tabular-nums ${k === today ? "bg-ink text-white" : inMonth ? "text-body" : "text-faint"}`}>{d.getDate()}</span>
                    {onAdd ? <IconButton label={`New ${noun} on ${fmtDate(d)}`} align="end" className="size-6 opacity-0 group-hover/day:opacity-100 focus-visible:opacity-100" onClick={() => setAdding({ day: k, text: "", busy: false })}><Plus size={13} /></IconButton> : null}
                  </div>
                  <div className="mt-0.5 space-y-0.5">
                    {few.map((r) => (
                      <button key={r.id} type="button" onPointerDown={edit ? (e) => down(e, r) : undefined} onClick={() => { if (!wasDrag()) onOpen(r); }} aria-current={openId === r.id || undefined} className={`block w-full touch-manipulation rounded-md border px-1.5 py-0.5 text-left text-[12px] wrap-anywhere select-none outline-none hover:border-line-strong focus-visible:shadow-focus ${openId === r.id ? "border-line-strong bg-signal-pale" : "border-line bg-panel"} ${drag?.r.id === r.id ? "opacity-40" : ""}`}>
                        <Entry r={r} look={look} first={first} />
                      </button>
                    ))}
                    {few.length < all.length ? <button type="button" onClick={() => setOpen(k)} className="block w-full rounded-md px-1.5 py-0.5 text-left text-[12px] text-muted outline-none hover:bg-hover hover:text-ink focus-visible:shadow-focus">{all.length - few.length} more</button> : null}
                    {open === k && all.length > FEW + 1 ? <button type="button" onClick={() => setOpen(null)} className="block w-full rounded-md px-1.5 py-0.5 text-left text-[12px] text-muted outline-none hover:bg-hover hover:text-ink focus-visible:shadow-focus">Show fewer</button> : null}
                    {adding?.day === k ? (
                      <form onSubmit={(e) => { e.preventDefault(); void add(); }}>
                        <input autoFocus value={adding.text} disabled={adding.busy} maxLength={300} onChange={(e) => setAdding({ ...adding, text: e.target.value })} onKeyDown={(e) => e.key === "Escape" && setAdding(null)} onBlur={() => !adding.text.trim() && setAdding(null)} aria-label={`New ${noun} on ${fmtDate(d)}`} placeholder="Name" className="h-7 w-full rounded-md bg-panel px-1.5 text-[12px] shadow-input outline-none focus:shadow-focus" />
                      </form>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {drag ? <OnTop><div aria-hidden className="pointer-events-none fixed z-[70] max-w-52 rounded-md bg-panel px-2 py-1 text-[12px] shadow-pop" style={{ left: drag.x + 8, top: drag.y + 8 }}>{label(first.get(drag.r)) || "Untitled"}</div></OnTop> : null}
    </div>
  );
}
function One<T>({ r, look, first }: { r: T; look?: (r: T) => React.ReactNode; first: Column<T> }) { return look ? look(r) : label(first.get(r)) || "Untitled"; }
const Entry = memo(One) as typeof One;
