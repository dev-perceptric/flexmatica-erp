"use client";

import { useRef, useState } from "react";
import { DateMenu } from "../CellPicker";
import { Calendar, ListOrdered, MoreHorizontal, Plus, Templates, Trash } from "../Icons";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Button, Property, quiet } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { addPart, dayOf, dropPart, kindOf, KINDS, MOST_PARTS, planSums, share, starter, timed, type Kind, type Part, type Plan } from "@/lib/plans";
import { readNumber } from "@/lib/readNumber";
import { MoneyInput } from "./QuoteLines";

const DAYS = [7, 14, 30, 45, 60, 90];
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
type Unit = "percent" | "amount" | "share";

/** The payments of a plan: a name, how much and when, each in one row. `start` says when the first one is due. `first`: that
 *  day, when it's known, so the other times show as dates. `after`: the day every date has to be after, when that's another one. `of`: what the total is of. */
export function PlanEditor({ plan, total, currency, start, first, after = first, of, onChange }: { plan: Plan; total: number; currency: string; start: React.ReactNode; first?: string; after?: string; of?: string; onChange: (p: Plan) => void }) {
  const kind = kindOf(plan);
  const sums = planSums(plan, total);
  const [fresh, setFresh] = useState("");
  const change = (id: string, to: Part) => onChange(plan.map((p) => (p.id === id ? to : p)));
  const free = plan.filter((p) => p.percent === undefined && p.amount === undefined).length;
  return (
    <>
      <Property icon={<Templates />} label="Template">
        <Select<Kind | ""> className={quiet} ariaLabel="Template" placeholder="Custom" value={kind ?? ""} onChange={(k) => k && onChange(starter(k))} options={(Object.keys(KINDS) as Kind[]).map((k) => ({ value: k, label: KINDS[k] }))} />
      </Property>
      {kind === "monthly" ? (
        <Property icon={<ListOrdered />} label="Payments">
          <Select className={quiet} ariaLabel="Payments" value={plan.length} onChange={(n) => onChange(starter("monthly", n))} options={Array.from({ length: MOST_PARTS - 1 }, (_, i) => ({ value: i + 2, label: String(i + 2), hint: total ? formatMoney(planSums(starter("monthly", i + 2), total)[0]!, currency) : undefined }))} />
        </Property>
      ) : null}
      <div className="@container">
        <ul aria-label="Payment plan" className="mt-2 divide-y divide-line-light border-t border-line-light">
          {plan.map((p, i) => (
            <Row key={p.id} p={p} n={i + 1} last={i === plan.length - 1} alone={free === 1} sum={total ? sums[i]! : 0} currency={currency} start={i ? null : start} first={first} after={after} focus={fresh === p.id} change={(to) => change(p.id, to)} remove={i && plan.length > 2 ? () => onChange(dropPart(plan, p.id)) : undefined} />
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line pt-2">
          <Button variant="plain" className="-ml-2" disabled={plan.length >= MOST_PARTS} onClick={() => { const to = addPart(plan); setFresh(to.at(-1)!.id); onChange(to); }}>
            <Plus size={14} /> Add payment
          </Button>
          {total ? <p className="ml-auto flex flex-wrap justify-end gap-x-3 pr-11 text-[14px] font-semibold tabular-nums">{of ? <span className="font-normal wrap-anywhere text-muted">{of}</span> : null}{formatMoney(total, currency)}</p> : null}
        </div>
      </div>
    </>
  );
}

function Row({ p, n, last, alone, sum, currency, start, first, after, focus, change, remove }: { p: Part; n: number; last: boolean; /** The only one that takes what's left. */ alone: boolean; sum: number; currency: string; start: React.ReactNode | null; first?: string; after?: string; focus: boolean; change: (p: Part) => void; remove?: () => void }) {
  const [picking, setPicking] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const was = useRef(0);
  const whole = (t: string) => { const n = readNumber(t.replace("%", "")); return n !== null && Number.isInteger(n) && n >= 1 && n <= 99 ? n : null; };
  const date = useRef<HTMLButtonElement>(null);
  const name = p.name.trim() || `Payment ${n}`;
  const unit: Unit = p.percent !== undefined ? "percent" : p.amount !== undefined ? "amount" : "share";
  const rest = alone && (last || unit === "share") ? "Remainder" : "Equal share";
  const late = Boolean(after && p.when === "date" && p.on && p.on <= after);
  const on = (when: Part["when"], k: number) => (first ? fmtDay(dayOf({ ...p, when, n: k }, first), { year: true }) : undefined);
  const symbol = formatMoney(0, currency).replace(/[\d.,\s]/g, "") || currency;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-1 py-1.5 @xl:grid-cols-[minmax(0,1fr)_auto_104px_auto]">
      <input autoFocus={focus} aria-label={`Name of payment ${n}`} placeholder="Payment name" maxLength={60} className={`${quiet} -ml-2 font-medium`} value={p.name} onChange={(e) => change({ ...p, name: e.target.value })} />
      <span className="order-last col-span-full -ml-2 flex flex-wrap items-center gap-x-1 @xl:order-none @xl:col-span-1 @xl:ml-0">
        <span className="flex w-36 items-center @xl:justify-end">
          {last ? (
            <span className="px-2 text-muted">{rest}</span>
          ) : (
            <>
              {unit === "percent" ? (
                <input aria-label={`Percentage of ${name}`} inputMode="numeric" className={`${quiet} !w-10 tabular-nums @xl:text-right`} aria-invalid={text !== null && whole(text) === null ? true : undefined} value={text ?? p.percent} onFocus={(e) => { was.current = p.percent!; e.currentTarget.select(); }} onChange={(e) => { setText(e.target.value); const n = whole(e.target.value); if (n) change({ ...share(p), percent: n }); }} onBlur={() => { setText(null); if (text === null || !text.trim() || whole(text) !== null) return; change({ ...share(p), percent: was.current }); notify(`Percentages are whole numbers from 1 to 99. It is still ${was.current}%.`); }} />
              ) : unit === "amount" ? (
                <span className="w-24 @max-xl:[&_input]:text-left">
                  <MoneyInput plain label={`Amount of ${name}`} value={p.amount!} currency={currency} onChange={(amount) => change({ ...share(p), amount })} />
                </span>
              ) : null}
              <Select<Unit> className={`${quiet} !w-auto text-muted`} ariaLabel={`Share of ${name}`} value={unit} onChange={(u) => change(u === "percent" ? { ...share(p), percent: 50 } : u === "amount" ? { ...share(p), amount: Math.max(0, sum) } : share(p))} options={[{ value: "percent", label: "%", hint: "Percentage" }, { value: "amount", label: symbol, hint: "Fixed amount" }, { value: "share", label: "Equal share" }]} />
            </>
          )}
        </span>
        <span className="flex w-44 items-center">
          {start ?? (
            <Select
              className={quiet}
              ariaLabel={`Due time of ${name}`}
              value={p.when === "days" || p.when === "months" ? `${p.when}:${p.n}` : p.when}
              onChange={(v) => {
                const [when, k] = v.split(":") as [Part["when"], string?];
                change(timed(p, when, k ? { n: Number(k) } : when === "date" ? { on: null } : {}));
                if (when === "date") setPicking(true);
              }}
              options={[
                { value: "done", label: "On completion" },
                { value: "date", label: "On a date" },
                ...[...new Set([...DAYS, ...(p.when === "days" ? [p.n!] : [])])].sort((a, b) => a - b).map((k) => ({ value: `days:${k}`, label: `After ${k} days`, hint: on("days", k) })),
                ...[...new Set([...MONTHS, ...(p.when === "months" ? [p.n!] : [])])].sort((a, b) => a - b).map((k) => ({ value: `months:${k}`, label: `After ${k} month${k === 1 ? "" : "s"}`, hint: on("months", k) })),
              ]}
            />
          )}
        </span>
        {p.when === "date" ? (
          <span className="w-full @xl:ml-37">
            <button ref={date} type="button" aria-label={`Date of ${name}`} aria-haspopup="dialog" aria-expanded={picking} onClick={() => setPicking(true)} className={`${quiet} flex !w-auto items-center gap-1.5 ${late ? "text-danger" : p.on ? "" : "text-muted"}`}>
              <Calendar size={14} className="text-faint" /> {p.on ? fmtDay(p.on, { year: true }) : "Date"}
            </button>
            {late ? <span role="alert" className="block px-2 pb-1 text-[12px] text-danger">After {fmtDay(after, { year: true })}</span> : null}
            {picking ? <DateMenu anchor={date} label={`Date of ${name}`} value={p.on ?? null} onPick={(d) => { change({ ...p, on: d ? d.slice(0, 10) : null }); setPicking(false); }} onClose={() => setPicking(false)} onTab={() => setPicking(false)} /> : null}
          </span>
        ) : null}
      </span>
      <span className={`pr-2 text-right tabular-nums ${sum < 0 ? "text-danger" : ""}`}>{sum ? formatMoney(sum, currency) : null}</span>
      {remove ? <Menu label={`${name} actions`} icon={<MoreHorizontal size={15} />} items={[{ label: "Remove", icon: <Trash size={14} />, danger: true, onClick: remove }]} /> : <span className="w-8" />}
    </li>
  );
}
