"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { EVERY_ICON } from "../QuotePaper";
import { MENU, MENU_ROW } from "../CellPicker";
import { Floating } from "../Floating";
import { AlignLeft, ArrowDown, ArrowUp, Bookmark, Check, CircleDashed, Dollar, Gauge, MoreHorizontal, Package, Plus, Trash } from "../Icons";
import { Menu } from "../RecordBits";
import { Badge, Button, Input, quiet, Section, useApp } from "../ui";
import { notify } from "../Undo";
import { formatMoney, fromMinor, toMinor } from "@/lib/books/money";
import { BOX, box, MAX_LINES, MAX_QTY, MOST, newLine, offerOf, rateProblem, type Every, type Line, type Rate, roomOf, EVERIES, SHORT, EVERY_VERB } from "@/lib/quotes";
import { newRate, ruleOf } from "@/lib/rates";
import { attempt } from "./quoteBits";
import { RateFields } from "./RateFields";

export type Service = { id: string; name: string; description: string; price: number; every: Every; /** A variable price. `price` is then the monthly minimum. */ rate?: Rate | null };

/** An amount: formatted while it's read, plain digits while it's typed. Kept in cents. `strict` reports something that
 *  isn't an amount as -1, where keeping the last good one could move the wrong money. */
export function MoneyInput({ value, currency, label, plain = false, strict = false, onChange }: { value: number; currency: string; label: string; plain?: boolean; strict?: boolean; onChange: (cents: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const untouched = useRef(false);
  const typed = text === null ? value : toMinor(text || "0", currency);
  const bad = typed === null || typed < 0 || typed > MOST;
  const props = {
    "aria-label": label,
    "aria-invalid": bad || undefined,
    title: bad ? `Maximum ${formatMoney(MOST, currency)}` : undefined,
    inputMode: "decimal" as const,
    placeholder: formatMoney(0, currency),
    value: text ?? (value > 0 ? formatMoney(value, currency) : ""),
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      const el = e.currentTarget;
      untouched.current = true;
      flushSync(() => setText(value ? fromMinor(value, currency) : ""));
      // Typing replaces the old amount, instead of adding to its end. A click drops the selection, so once more after it,
      // unless there's already something typed, which the next key would then replace.
      el.select();
      requestAnimationFrame(() => untouched.current && el.select());
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      untouched.current = false;
      setText(e.target.value);
      const n = toMinor(e.target.value || "0", currency);
      if (n !== null && n >= 0 && n <= MOST) onChange(n);
      else if (strict) onChange(-1);
    },
    onBlur: () => {
      untouched.current = false;
      setText(null);
    },
  };
  return plain ? <input {...props} className={`${quiet} text-right tabular-nums`} /> : <Input {...props} className="tabular-nums" />;
}

/** The services billed one way, with their total. */
export function QuoteLines({ every, lines, within, currency, taxBp, services, setLines, onSavedService, invoice = false }: { /** A package: only its own lines. Null: the ones in every package. */ within?: string | null; /** An invoice's one list: any service fits, and none is optional. */ invoice?: boolean; every: Every; lines: Line[]; currency: string; taxBp: number; services: Service[]; setLines: (l: Line[]) => void; onSavedService: () => void }) {
  const all = within === undefined ? lines : offerOf(lines, within ?? undefined);
  const mine = all.filter((l) => l.every === every && (!within || lines.some((x) => x.id === l.id && x.package === within)));
  const sum = box(mine, every, taxBp);
  const room = every === "month" ? roomOf(mine, taxBp) : 0;
  const money = (n: number) => formatMoney(n, currency);
  // The line just added takes the cursor.
  const [fresh, setFresh] = useState("");
  const change = (id: string, part: Partial<Line>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...part } : l)));
  const move = (id: string, by: number) => {
    const [me, other] = [id, mine[mine.findIndex((l) => l.id === id) + by]!.id].map((x) => lines.find((l) => l.id === x)!) as [Line, Line];
    setLines(lines.map((l) => (l.id === id ? other : l.id === other.id ? me : l)));
  };
  const add = (from?: Pick<Service, "name" | "description" | "price" | "rate">) => {
    const made = newLine(every, { ...(within ? { package: within, optional: true } : {}), ...(from ? { name: from.name, description: from.description, price: from.price, rate: from.rate } : {}) });
    setFresh(made.id);
    setLines([...lines, made]);
  };
  return (
    <Section icon={EVERY_ICON[every]} label={invoice ? "Services" : BOX[every].title}>
      <ul className="mt-1 divide-y divide-line-light">
        {mine.map((l, i) => (
          <LineRow key={l.id} line={l} currency={currency} focus={fresh === l.id} up={i > 0 ? () => move(l.id, -1) : undefined} down={i < mine.length - 1 ? () => move(l.id, 1) : undefined} change={(part) => change(l.id, part)} remove={() => setLines(lines.filter((x) => x.id !== l.id))} known={services.some((s) => s.name === l.name.trim() && (invoice || s.every === every))} onSavedService={onSavedService} optional={!invoice && !within} />
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line pt-2">
        <span className="flex flex-wrap items-center gap-x-3">
          <AddService services={invoice ? services : services.filter((s) => s.every === every)} currency={currency} disabled={lines.length >= MAX_LINES} onAdd={add} />
          {every === "month" && !invoice ? (
            <Button variant="plain" disabled={lines.length >= MAX_LINES} onClick={() => add({ name: "", description: "", price: 0, rate: newRate("unit") })}>
              <Gauge size={14} /> Add variable price
            </Button>
          ) : null}
        </span>
        {mine.length ? (
          <p className="ml-auto flex flex-wrap items-baseline justify-end gap-x-3 pr-11 tabular-nums">
            {sum.tax ? <span className="text-muted">Tax {money(sum.tax)}</span> : null}
            <span className="text-[14px] font-semibold">
              {room ? <span className="font-medium">From </span> : null}
              {money(sum.total)}
              {invoice ? "" : SHORT[every]}
            </span>
            {room ? <span className="text-muted">up to {money(sum.total + room)}</span> : null}
          </p>
        ) : null}
      </div>
    </Section>
  );
}

function LineRow({ line: l, currency, focus, up, down, change, remove, known, onSavedService, optional }: { optional: boolean; line: Line; currency: string; focus: boolean; up?: () => void; down?: () => void; change: (part: Partial<Line>) => void; remove: () => void; known: boolean; onSavedService: () => void }) {
  const { sb, ws } = useApp();
  const [more, setMore] = useState(Boolean(l.description));
  const [qty, setQty] = useState<string | null>(null);
  async function keep() {
    if (await attempt(() => sb.from("services").insert({ workspace_id: ws.id, name: l.name.trim(), description: l.description, price: l.price, every: l.every, ...(l.rate ? { rate: l.rate } : {}) }).select("id"), "Couldn't save the service")) {
      notify(`${l.name.trim()} saved to services`);
      onSavedService();
    }
  }
  return (
    <li className="py-1.5">
      <div className="flex flex-wrap items-center gap-x-1">
        <textarea autoFocus={focus} aria-label="Service" placeholder="Service name" rows={1} maxLength={200} className={`${quiet} -ml-2 min-w-40 flex-[1_1_160px] !py-1.5 resize-none field-sizing-content font-medium wrap-anywhere`} value={l.name} onChange={(e) => change({ name: e.target.value.replace(/\s*\n\s*/g, " ") })} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
        <span className="ml-auto flex items-center gap-1">
          {l.optional ? <Badge>Optional</Badge> : null}
          {l.rate ? null : (<>
          <input
            aria-label="Quantity"
            title="Quantity"
            inputMode="numeric"
            className={`${quiet} !w-11 text-right tabular-nums`}
            aria-invalid={qty !== null && !(Number(qty) >= 1 && Number(qty) <= MAX_QTY) ? true : undefined}
            value={qty ?? l.qty}
            onChange={(e) => {
              const text = e.target.value.replace(/\D/g, "").slice(0, 4);
              setQty(text);
              if (Number(text) >= 1) change({ qty: Number(text) });
            }}
            onBlur={() => setQty(null)}
          />
          <span aria-hidden className="text-faint">×</span>
          <span className="w-28">
            <MoneyInput plain label="Price" value={l.price} currency={currency} onChange={(price) => change({ price })} />
          </span>
          </>)}
          <Menu
            label={`${l.name || "Service"} actions`}
            icon={<MoreHorizontal size={15} />}
            items={[
              ...(optional ? [{ label: l.optional ? "Set as included" : "Set as optional", icon: l.optional ? <Check size={14} /> : <CircleDashed size={14} />, onClick: () => change({ optional: !l.optional, picked: false }) }] : []),
              ...(optional && !l.rate ? EVERIES.filter((e) => e !== l.every).map((e) => ({ label: EVERY_VERB[e], icon: EVERY_ICON[e], onClick: () => change({ every: e }) })) : []),
              ...(l.every === "month" && !l.rate ? [{ label: "Use variable price", icon: <Gauge size={14} />, onClick: () => change({ qty: 1, rate: newRate("unit") }) }] : []),
              ...(l.rate ? [{ label: "Use fixed price", icon: <Dollar size={14} />, onClick: () => change({ rate: undefined }) }] : []),
              ...(more ? [] : [{ label: "Add description", icon: <AlignLeft size={14} />, onClick: () => setMore(true) }]),
              ...(ws.role !== "member" && l.name.trim() && l.price && !rateProblem(l) && !known ? [{ label: "Save to services", icon: <Bookmark size={14} />, onClick: () => void keep() }] : []),
              ...(up ? [{ label: "Move up", icon: <ArrowUp size={14} />, onClick: up }] : []),
              ...(down ? [{ label: "Move down", icon: <ArrowDown size={14} />, onClick: down }] : []),
              { label: "Remove", icon: <Trash size={14} />, danger: true, onClick: remove },
            ]}
          />
        </span>
      </div>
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
function AddService({ services, currency, disabled, onAdd }: { services: Service[]; currency: string; disabled: boolean; onAdd: (s?: Service) => void }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  const pick = (s?: Service) => {
    setOpen(false);
    onAdd(s);
  };
  return (
    <span ref={at} className="-ml-2">
      <Button variant="plain" disabled={disabled} aria-haspopup={services.length ? "menu" : undefined} aria-expanded={services.length ? open : undefined} onClick={() => (services.length ? setOpen(!open) : pick())}>
        <Plus size={14} /> Add service
      </Button>
      {open ? (
        <Floating anchor={at} onClose={() => setOpen(false)} role="menu" aria-label="Services" maxHeight={320} className={`${MENU} min-w-60`}>
          {services.map((s) => (
            <button key={s.id} type="button" role="menuitem" onClick={() => pick(s)} className={`${MENU_ROW} hover:bg-hover`}>
              <Package size={14} className="text-faint" />
              <span className="min-w-0 flex-1 wrap-anywhere">{s.name}</span>
              <span className="shrink-0 text-muted tabular-nums">{s.rate ? ruleOf(s.rate, currency) : formatMoney(s.price, currency)}</span>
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
