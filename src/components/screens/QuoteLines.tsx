"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { MENU, MENU_ROW } from "../CellPicker";
import { Floating } from "../Floating";
import { AlignLeft, ArrowDown, ArrowUp, Bookmark, Check, CircleDashed, Dollar, MoreHorizontal, Package, Plus, Trash } from "../Icons";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Badge, Button, Input, quiet, Section, useApp } from "../ui";
import { notify } from "../Undo";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { readMoney } from "@/lib/readMoney";
import { readNumber } from "@/lib/readNumber";
import { BOX, box, MAX_LINES, MAX_QTY, MOST, newLine, offerOf, rateProblem, serviceLine, type Every, type Line, type Rate, roomOf, EVERIES, EVERY_LABEL, SHORT } from "@/lib/quotes";
import { newRate, ruleOf } from "@/lib/rates";
import { attempt } from "./quoteBits";
import { RateFields } from "./RateFields";

import type { ServiceSeed } from "@/lib/planning";
export type Service = { id: string; name: string; description: string; price: number; every: Every; /** A variable price. `price` is then the monthly minimum. */ rate?: Rate | null; /** What it brings to a project once it's paid. */ tasks?: ServiceSeed[] };

/** An amount: formatted while it's read, and read in any way people write one while it's typed. Kept in cents. Something that
 *  isn't an amount gives the old one back and says so. `strict` reports it as -1 instead, where keeping the last good one
 *  could move the wrong money. */
export function MoneyInput({ value, currency, label, plain = false, strict = false, onChange }: { value: number; currency: string; label: string; plain?: boolean; strict?: boolean; onChange: (cents: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const untouched = useRef(false);
  const before = useRef(0);
  const typed = text === null ? value : readMoney(text || "0", currency);
  const bad = typed === null || typed < 0 || typed > MOST;
  const why = typed === null ? "Amount not recognized" : `Maximum ${formatMoney(MOST, currency)}`;
  const props = {
    "aria-label": label,
    "aria-invalid": bad || undefined,
    title: bad ? why : undefined,
    inputMode: "decimal" as const,
    placeholder: formatMoney(0, currency),
    value: text ?? (value > 0 ? formatMoney(value, currency) : ""),
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      const el = e.currentTarget;
      untouched.current = true;
      before.current = value;
      flushSync(() => setText(value ? fromMinor(value, currency) : ""));
      // Typing replaces the old amount, instead of adding to its end. A click drops the selection, so once more after it,
      // unless there's already something typed, which the next key would then replace.
      el.select();
      requestAnimationFrame(() => untouched.current && el.select());
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      untouched.current = false;
      setText(e.target.value);
      const n = readMoney(e.target.value || "0", currency);
      if (n !== null && n >= 0 && n <= MOST) onChange(n);
      else if (strict) onChange(-1);
    },
    onBlur: () => {
      untouched.current = false;
      setText(null);
      if (!bad || strict || text === null) return;
      onChange(before.current);
      notify(`${why}. ${label} is still ${formatMoney(before.current, currency)}.`);
    },
  };
  return plain ? <input {...props} className={`${quiet} text-right tabular-nums`} /> : <Input {...props} className="tabular-nums" />;
}

/** How a line is billed, in one choice: a variable price is always by the month. */
type Billing = Every | "variable";
const BILLING = [...EVERIES.map((value) => ({ value: value as Billing, label: EVERY_LABEL[value] })), { value: "variable" as Billing, label: "Variable" }];

const ROW = "grid items-center gap-x-1";
/** Phones and narrow columns take two lines: the name and its menu, then what it costs. */
const COLS = { quote: `${ROW} grid-cols-[44px_10px_minmax(0,1fr)_112px] @min-[460px]:grid-cols-[minmax(0,1fr)_44px_10px_104px_112px_28px]`, invoice: `${ROW} grid-cols-[44px_10px_minmax(0,1fr)] @min-[460px]:grid-cols-[minmax(0,1fr)_44px_10px_112px_28px]` };

/** The services of a quote, a package or an invoice in one list, with what they come to. */
export function QuoteLines({ lines, within, currency, taxBp, services, setLines, onSavedService, invoice = false, actions, error }: { /** A package: only its own lines. Null: the ones in every package. */ within?: string | null; /** An invoice's list: billed once, and none is optional. */ invoice?: boolean; lines: Line[]; currency: string; taxBp: number; services: Service[]; setLines: (l: Line[]) => void; onSavedService: () => void; actions?: React.ReactNode; error?: string }) {
  const all = within === undefined ? lines : offerOf(lines, within ?? undefined);
  const mine = all.filter((l) => !within || lines.some((x) => x.id === l.id && x.package === within));
  const money = (n: number) => formatMoney(n, currency);
  // The line just added takes the cursor.
  const [fresh, setFresh] = useState("");
  const change = (id: string, part: Partial<Line>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...part } : l)));
  const move = (id: string, by: number) => {
    const [me, other] = [id, mine[mine.findIndex((l) => l.id === id) + by]!.id].map((x) => lines.find((l) => l.id === x)!) as [Line, Line];
    setLines(lines.map((l) => (l.id === id ? other : l.id === other.id ? me : l)));
  };
  const add = (from?: Service) => {
    const own = within ? { package: within, optional: true } : {};
    const made = !from ? newLine(invoice ? "once" : "month", own) : invoice ? newLine("once", { name: from.name, description: from.description, price: from.price, rate: from.rate }) : serviceLine(from, own);
    setFresh(made.id);
    setLines([...lines, made]);
  };
  const cols = COLS[invoice ? "invoice" : "quote"];
  return (
    <Section icon={<Package />} label="Services" actions={actions}>
      <div className="@container">
        {mine.length ? (
          <>
            <div aria-hidden className={`${cols} mt-1 border-b border-line pb-1 text-[12px] text-muted @max-[460px]:hidden`}>
              <span>Name</span>
              <span className="px-2 text-right">Qty</span>
              <span />
              <span className="px-2 text-right">Price</span>
              {invoice ? null : <span className="px-2">Billing</span>}
              <span />
            </div>
            <ul className="divide-y divide-line-light border-b border-line">
              {mine.map((l, i) => (
                <LineRow key={l.id} cols={cols} line={l} currency={currency} focus={fresh === l.id} up={i > 0 ? () => move(l.id, -1) : undefined} down={i < mine.length - 1 ? () => move(l.id, 1) : undefined} change={(part) => change(l.id, part)} remove={() => setLines(lines.filter((x) => x.id !== l.id))} known={services.some((s) => s.name === l.name.trim() && (invoice || s.every === l.every))} onSavedService={onSavedService} optional={!invoice && !within} invoice={invoice} />
              ))}
            </ul>
          </>
        ) : null}
        <div data-need className="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div>
            <AddService boxed={!mine.length} services={services} currency={currency} billed={!invoice} disabled={lines.length >= MAX_LINES} onAdd={add} />
            {error ? <p role="alert" className="mt-1.5 text-[12px] text-danger">{error}</p> : null}
          </div>
          {mine.length ? (
            <dl className="ml-auto min-w-52 space-y-1 py-1.5 pr-2 tabular-nums">
              {(invoice ? (["once"] as const) : EVERIES).filter((e) => mine.some((l) => l.every === e)).map((e) => {
                const own = mine.filter((l) => l.every === e);
                const sum = box(own, e, taxBp);
                const room = e === "month" ? roomOf(own, taxBp) : 0;
                return (
                  <div key={e} className="space-y-1">
                    {sum.tax ? <Total label="Tax" value={money(sum.tax)} /> : null}
                    <Total strong label={invoice ? "Total" : room ? "Monthly minimum" : BOX[e].total} value={money(sum.total)} />
                    {room ? <Total label="Monthly maximum" value={money(sum.total + room)} /> : null}
                  </div>
                );
              })}
            </dl>
          ) : null}
        </div>
      </div>
    </Section>
  );
}

const Total = ({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) => (
  <div className="flex items-baseline justify-between gap-x-6">
    <dt className={strong ? "" : "text-muted"}>{label}</dt>
    <dd className={strong ? "text-[14px] font-semibold" : "text-muted"}>{value}</dd>
  </div>
);

function LineRow({ line: l, cols, currency, focus, up, down, change, remove, known, onSavedService, optional, invoice }: { cols: string; optional: boolean; invoice: boolean; line: Line; currency: string; focus: boolean; up?: () => void; down?: () => void; change: (part: Partial<Line>) => void; remove: () => void; known: boolean; onSavedService: () => void }) {
  const { sb, ws } = useApp();
  const [more, setMore] = useState(Boolean(l.description));
  const [qty, setQty] = useState<string | null>(null);
  const was = useRef(1);
  // Every total counts whole numbers, from the quote to the last invoice, so a half isn't quietly made into something else.
  const whole = (t: string) => { const n = readNumber(t); return n !== null && Number.isInteger(n) && n >= 1 && n <= MAX_QTY ? n : null; };
  const wrong = qty !== null && qty.trim() !== "" && whole(qty) === null;
  async function keep() {
    if (await attempt(() => sb.from("services").insert({ workspace_id: ws.id, name: l.name.trim(), description: l.description, price: l.price, every: l.every, ...(l.rate ? { rate: l.rate } : {}) }).select("id"), "Couldn't save the service")) {
      notify(`${l.name.trim()} saved to services`);
      onSavedService();
    }
  }
  return (
    <li className="py-1.5">
      <div className={`relative ${cols}`}>
        <span className="col-span-full flex min-w-0 items-center gap-1 pr-8 @min-[460px]:col-span-1 @min-[460px]:pr-0">
          <textarea autoFocus={focus} aria-label="Service" placeholder="Service name" rows={1} maxLength={200} className={`${quiet} -ml-2 min-w-0 flex-1 !py-1.5 resize-none field-sizing-content font-medium wrap-anywhere`} value={l.name} onChange={(e) => change({ name: e.target.value.replace(/\s*\n\s*/g, " ") })} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
          {l.optional ? <Badge>Optional</Badge> : null}
        </span>
        {l.rate ? (
          <span className="col-span-3 px-2 text-right text-muted tabular-nums">{l.price ? `From ${formatMoney(l.price, currency)}` : null}</span>
        ) : (
          <>
            <input
              aria-label="Quantity"
              title="Quantity"
              inputMode="numeric"
              className={`${quiet} text-right tabular-nums`}
              aria-invalid={qty !== null && whole(qty) === null ? true : undefined}
              value={qty ?? l.qty}
              onFocus={() => { was.current = l.qty; }}
              onChange={(e) => {
                setQty(e.target.value);
                const n = whole(e.target.value);
                if (n) change({ qty: n });
              }}
              onBlur={() => {
                setQty(null);
                if (!wrong) return;
                change({ qty: was.current });
                notify(`Quantity is a whole number up to ${MAX_QTY.toLocaleString("en-US")}. It is still ${was.current}.`);
              }}
            />
            <span aria-hidden className="text-center text-faint">×</span>
            <MoneyInput plain label="Price" value={l.price} currency={currency} onChange={(price) => change({ price })} />
          </>
        )}
        {invoice ? null : (
          <Select<Billing> className={quiet} ariaLabel="Billing" value={l.rate ? "variable" : l.every} options={BILLING} onChange={(v) => change(v === "variable" ? { every: "month", qty: 1, rate: l.rate ?? newRate("unit") } : { every: v, rate: undefined })} />
        )}
        <span className="absolute top-0.5 right-0 @min-[460px]:static">
        <Menu
          label={`${l.name || "Service"} actions`}
          icon={<MoreHorizontal size={15} />}
          items={[
            ...(optional ? [{ label: l.optional ? "Set as included" : "Set as optional", icon: l.optional ? <Check size={14} /> : <CircleDashed size={14} />, onClick: () => change({ optional: !l.optional, picked: false }) }] : []),
            ...(invoice && l.rate ? [{ label: "Use fixed price", icon: <Dollar size={14} />, onClick: () => change({ rate: undefined }) }] : []),
            ...(more ? [] : [{ label: "Add description", icon: <AlignLeft size={14} />, onClick: () => setMore(true) }]),
            ...(ws.role !== "member" && l.name.trim() && l.price && !rateProblem(l) && !known ? [{ label: "Save to services", icon: <Bookmark size={14} />, onClick: () => void keep() }] : []),
            ...(up ? [{ label: "Move up", icon: <ArrowUp size={14} />, onClick: up }] : []),
            ...(down ? [{ label: "Move down", icon: <ArrowDown size={14} />, onClick: down }] : []),
            { label: "Remove", icon: <Trash size={14} />, danger: true, onClick: remove },
          ]}
        />
        </span>
      </div>
      {wrong ? <p role="alert" className="py-1 text-[12px] text-danger">Whole number from 1 to {MAX_QTY.toLocaleString("en-US")}. Use the price for a part of it.</p> : null}
      {l.rate ? (
        <div className="my-1.5 rounded-lg bg-gray-soft p-3">
          <RateFields price={l.price} rate={l.rate} currency={currency} onChange={(v) => change(v)} />
        </div>
      ) : null}
      {more ? <textarea aria-label="Description" placeholder="Description" rows={1} maxLength={4000} className={`${quiet} -ml-2 block field-sizing-content resize-none leading-relaxed text-muted`} value={l.description} onChange={(e) => change({ description: e.target.value })} /> : null}
    </li>
  );
}

/** Adds one of the agency's services, or an empty line. With no services saved yet it adds the empty line at once. */
function AddService({ services, currency, billed, boxed, disabled, onAdd }: { /** Says how each one is billed. */ billed: boolean; /** Nothing on the list yet, so it stands out. */ boxed: boolean; services: Service[]; currency: string; disabled: boolean; onAdd: (s?: Service) => void }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  const pick = (s?: Service) => {
    setOpen(false);
    onAdd(s);
  };
  return (
    <span ref={at} className={`inline-block ${boxed ? "" : "-ml-2"}`}>
      <Button variant={boxed ? "ghost" : "plain"} disabled={disabled} aria-haspopup={services.length ? "menu" : undefined} aria-expanded={services.length ? open : undefined} onClick={() => (services.length ? setOpen(!open) : pick())}>
        <Plus size={14} /> Add service
      </Button>
      {open ? (
        <Floating anchor={at} onClose={() => setOpen(false)} role="menu" aria-label="Services" maxHeight={320} className={`${MENU} min-w-60`}>
          {services.map((s) => (
            <button key={s.id} type="button" role="menuitem" onClick={() => pick(s)} className={`${MENU_ROW} hover:bg-hover`}>
              <Package size={14} className="text-faint" />
              <span className="min-w-0 flex-1 wrap-anywhere">{s.name}</span>
              <span className="shrink-0 text-muted tabular-nums">{s.rate ? ruleOf(s.rate, currency) : `${formatMoney(s.price, currency)}${billed ? SHORT[s.every] : ""}`}</span>
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => pick()} className={`${MENU_ROW} mt-1 border-t border-line hover:bg-hover`}>
            <Plus size={14} className="text-faint" /> Custom service
          </button>
        </Floating>
      ) : null}
    </span>
  );
}
