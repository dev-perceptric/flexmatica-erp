"use client";

import { useRef, useState } from "react";
import { DateMenu } from "../CellPicker";
import { Calendar, Coins, Percent, Trending } from "../Icons";
import { Select, selectField } from "../Select";
import { Field, Input, Segmented } from "../ui";
import { formatMoney, fromMinor, toMinor } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { box, EVERIES, fromBp, REPEATING, toBp, type Line, type Repeat } from "@/lib/quotes";
import { raised, type Raise } from "@/lib/raises";

/** One running part of a client's billing: the services of one signed quote. */
export type RunningPart = { quote_id: string; lines: Line[]; tax_bp: number; pending: boolean; ended_on: string | null };
export const running = (parts: RunningPart[]) => parts.filter((p) => !p.ended_on && !p.pending);
/** What running parts come to for each way of billing. */
export const partTotals = (parts: Pick<RunningPart, "lines" | "tax_bp">[]) => EVERIES.flatMap((every) => { const total = parts.reduce((n, p) => n + box(p.lines, every, p.tax_bp).total, 0); return total ? [{ every, total }] : []; });
/** The same with days: a quarterly or yearly service keeps its own next day. */
export function partRepeats(parts: Pick<RunningPart, "lines" | "tax_bp">[], next: string): Repeat[] {
  return REPEATING.flatMap((every) => {
    const of = (l: Line) => (every === "month" ? next : (l.due ?? next));
    const days = [...new Set(parts.flatMap((p) => p.lines.filter((l) => l.every === every).map(of)))].sort();
    return days.map((on) => ({ every, on, amount: parts.reduce((n, p) => n + box(p.lines.filter((l) => of(l) === on), every, p.tax_bp).total, 0) }));
  });
}
export const NO_RAISE: Raise = { kind: "percent", value: 0, round: 100 };
/** Names one service of one client. Two quotes can both have a line "a". */
export const lineKey = (quote: string, line: string) => `${quote}:${line}`;
export const newPrice = (l: Line, key: string, r: Raise, own: Record<string, number>) => (l.rate ? l.price : (own[key] ?? raised(l.price, r)));

/** How much prices go up, and what they're rounded to. */
export function RaiseFields({ value: r, currency, onChange, children }: { value: Raise; currency: string; onChange: (r: Raise) => void; children?: React.ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  const read = (t: string, kind: Raise["kind"]) => (t.trim() ? (kind === "percent" ? toBp(t) : toMinor(t, currency)) : 0);
  const plain = r.value ? (r.kind === "percent" ? fromBp(r.value) : fromMinor(r.value, currency)) : "";
  const bad = text !== null && read(text, r.kind) === null;
  const unit = toMinor("1", currency) ?? 100;
  return (
    <div className="grid grid-cols-2 items-end gap-x-4 gap-y-3 sm:grid-cols-[auto_minmax(96px,1fr)_minmax(128px,1fr)_minmax(150px,1fr)]">
      <div className="max-sm:col-span-2"><Field label="Increase by" icon={<Trending />}>
        <Segmented<Raise["kind"]> value={r.kind} onChange={(kind) => { setText(null); onChange({ ...r, kind, value: 0 }); }} options={[{ value: "percent", label: "Percent" }, { value: "amount", label: "Amount" }]} />
      </Field></div>
      <Field label={r.kind === "percent" ? "Percentage" : "Amount per service"} icon={<Percent />} error={bad ? "Number required" : undefined}>
        <Input
          aria-label={r.kind === "percent" ? "Percentage" : "Amount per service"}
          inputMode="decimal"
          autoFocus
          aria-invalid={bad || undefined}
          className="tabular-nums"
          placeholder={r.kind === "percent" ? "5%" : formatMoney(5000, currency)}
          value={text ?? (r.value ? (r.kind === "percent" ? `${plain}%` : formatMoney(r.value, currency)) : "")}
          onFocus={() => setText(plain)}
          onBlur={() => setText(null)}
          onChange={(e) => {
            setText(e.target.value);
            const to = read(e.target.value, r.kind);
            if (to !== null && to >= 0) onChange({ ...r, value: to });
          }}
        />
      </Field>
      <Field label="Rounding" icon={<Coins />}>
        <Select className={selectField} ariaLabel="Rounding" value={r.round} onChange={(round) => onChange({ ...r, round })} options={[{ value: 0, label: "None" }, ...[1, 5, 10].map((n) => ({ value: n * unit, label: `Nearest ${formatMoney(n * unit, currency).replace(/\.0+$/, "")}` }))]} />
      </Field>
      {children ? <div className="max-sm:col-span-2">{children}</div> : null}
    </div>
  );
}

/** The first day new prices may count from. */
export function FromField({ label = "Effective from", value, min, error, onChange }: { label?: string; value: string | null; min: string; error?: string; onChange: (day: string) => void }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLButtonElement>(null);
  return (
    <Field icon={<Calendar />} label={label} error={error ?? (value && value < min ? "Date in the past" : undefined)}>
      <button ref={at} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={`${selectField} text-left`}>
        {value ? fmtDay(value, { year: true }) : <span className="text-faint">Date</span>}
      </button>
      {open ? <DateMenu anchor={at} label={label} value={value} onPick={(d) => { if (d) onChange(d.slice(0, 10)); setOpen(false); }} onClose={() => setOpen(false)} onTab={() => setOpen(false)} /> : null}
    </Field>
  );
}
