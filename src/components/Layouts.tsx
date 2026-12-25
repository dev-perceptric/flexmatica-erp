"use client";

import { firstDayOfWeek, fmtParts, weekdayNames } from "@/lib/format";
import { useState } from "react";
import { monthGrid, sameDay } from "@/lib/calendarGrid";
import { ChevronRight } from "./Icons";
import type { Column, Value } from "./ListTools";
import { IconButton } from "./ui";

// The other ways a view can show its rows: a board of lanes, a month calendar, or a plain list. The table lives in
// ListTools. Each takes the same columns, so a view keeps its filters and sorting whichever way it's shown.

export const blank = (v: Value) => v === null || v === undefined || v === "";
export const label = (v: Value) => (blank(v) ? "" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));

/** The few fields a card shows under the name: the view's shown columns, minus the name and the lane's own. */
export function details<T>(columns: Column<T>[], shown: Column<T>[], skip?: string) {
  return shown.filter((c) => !c.first && c.key !== skip).slice(0, 4).filter((c) => columns.includes(c));
}


/** A month of days, with each row on the day of its date field. */
export function CalendarGrid<T extends { id: string }>({ columns, rows, by, onOpen }: { columns: Column<T>[]; rows: T[]; by: Column<T> | null; onOpen: (r: T) => void }) {
  const today = new Date();
  const [month, setMonth] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const first = columns.find((c) => c.first) ?? columns[0]!;
  if (!by) return <p className="px-4 py-16 text-center text-[13px] text-muted">Add a date field to see a calendar.</p>;
  const weeks = monthGrid(month.y, month.m, firstDayOfWeek());
  const on = (d: Date) => rows.filter((r) => sameDay(by.get(r), d));
  const shift = (n: number) => setMonth(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-4">
        <span className="mr-2 text-[13px] font-medium">{fmtParts(new Date(month.y, month.m, 1), { month: "long", year: "numeric" })}</span>
        <IconButton label="Last month" className="size-7" onClick={() => shift(-1)}>
          <ChevronRight size={14} className="rotate-180" />
        </IconButton>
        <IconButton label="Next month" className="size-7" onClick={() => shift(1)}>
          <ChevronRight size={14} />
        </IconButton>
        <button type="button" onClick={() => setMonth({ y: today.getFullYear(), m: today.getMonth() })} className="ml-1 h-7 rounded-md px-2 text-[12px] text-muted hover:bg-hover hover:text-ink">
          Today
        </button>
        <span className="ml-auto text-[12px] text-faint">{by.label}</span>
      </div>
      <div className="grid shrink-0 grid-cols-7 border-b border-line bg-canvas">
        {weekdayNames().map((d) => (
          <span key={d} className="px-2 py-1.5 text-[12px] text-muted">
            {d}
          </span>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 overflow-y-auto">
        {weeks.flat().map((d) => {
          const items = on(d);
          const inMonth = d.getMonth() === month.m;
          const isToday = sameDay(d.toISOString(), today);
          return (
            <div key={d.toISOString()} className={`min-h-24 border-r border-b border-line p-1.5 ${inMonth ? "" : "bg-canvas"}`}>
              <span className={`inline-flex size-5 items-center justify-center text-[12px] tabular-nums ${isToday ? "bg-ink text-white" : inMonth ? "text-body" : "text-faint"}`}>{d.getDate()}</span>
              <div className="mt-1 space-y-0.5">
                {items.map((r) => (
                  <button key={r.id} type="button" onClick={() => onOpen(r)} className="block w-full wrap-anywhere rounded-sm border border-line bg-panel px-1.5 py-0.5 text-left text-[12px] hover:border-line-strong">
                    {label(first.get(r)) || "Untitled"}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** One line per row: the name, then the view's shown fields. */
export function ListRows<T extends { id: string }>({ columns, shown, rows, onOpen, openId }: { columns: Column<T>[]; shown: Column<T>[]; rows: T[]; onOpen: (r: T) => void; openId?: string | null }) {
  const first = columns.find((c) => c.first) ?? columns[0]!;
  const fields = details(columns, shown);
  if (!rows.length) return <p className="px-4 py-16 text-center text-[13px] text-muted">No matches</p>;
  return (
    <ul className="divide-y divide-line bg-panel">
      {rows.map((r) => (
        <li key={r.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_40px]">
          <button type="button" onClick={() => onOpen(r)} aria-current={openId === r.id || undefined} className={`flex min-h-10 w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 text-left active:bg-pressed ${openId === r.id ? "bg-signal-pale" : "hover:bg-hover"}`}>
            <span className="w-64 shrink-0 wrap-anywhere text-[13px] font-medium">{first.render(r)}</span>
            {fields.map((c) => (
              <span key={c.key} className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted">
                <span className="shrink-0 text-faint">{c.icon}</span>
                <span className="min-w-0 wrap-anywhere">{c.render(r)}</span>
              </span>
            ))}
          </button>
        </li>
      ))}
    </ul>
  );
}
