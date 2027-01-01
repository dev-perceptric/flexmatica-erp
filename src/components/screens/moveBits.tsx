"use client";

import { useState } from "react";
import { Building, Mail, Message, Percent, Plus, Repeat, Trash, Unlink, User } from "../Icons";
import { Modal } from "../Overlay";
import { Select, selectField } from "../Select";
import { Button, ErrorNote, Field, IconButton, Input, Property, quiet, useApp, type Tone } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { monthlyOf, MOST_ITEMS, problemOf, type Draft, type Item, type MoveState } from "@/lib/moves";
import type { Move } from "@/lib/openQuote";
import { fromBp, toBp, todayIn } from "@/lib/quotes";
import { MoneyInput } from "./QuoteLines";
import { FromField } from "./raiseBits";

export const STATES: Record<MoveState, { label: string; tone: Tone }> = {
  sent: { label: "Invited", tone: "sky" },
  viewed: { label: "Viewed", tone: "violet" },
  changes: { label: "Change requested", tone: "red" },
  confirmed: { label: "Payment method missing", tone: "amber" },
  ready: { label: "Confirmed", tone: "green" },
  expired: { label: "Expired", tone: "gray" },
  closed: { label: "Withdrawn", tone: "gray" },
};
export const moveLink = (token: string) => `${window.location.origin}/q/${token}`;

/** Who ends the payment these clients make today. */
export function StopField({ value, onChange }: { value: Move["stop"]; onChange: (v: Move["stop"]) => void }) {
  return (
    <Field label="Current payments" icon={<Unlink />}>
      <Select<Move["stop"]> className={selectField} ariaLabel="Current payments" value={value} onChange={onChange} options={[{ value: "agency", label: "We end them" }, { value: "client", label: "Client cancels them" }]} />
    </Field>
  );
}
export function TaxField({ bp, onChange }: { bp: number; onChange: (bp: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const read = (t: string) => (t.trim() ? toBp(t) : 0);
  const bad = text !== null && read(text) === null;
  return (
    <Field label="Tax" icon={<Percent />} error={bad ? "Number from 0 to 100" : undefined}>
      <Input
        aria-label="Tax"
        inputMode="decimal"
        placeholder="No tax"
        className="tabular-nums"
        aria-invalid={bad || undefined}
        value={text ?? (bp ? `${fromBp(bp)}%` : "")}
        onFocus={() => setText(bp ? fromBp(bp) : "")}
        onBlur={() => setText(null)}
        onChange={(e) => {
          setText(e.target.value);
          const to = read(e.target.value);
          if (to !== null) onChange(to);
        }}
      />
    </Field>
  );
}

/** Everything about one client. `named` is a client whose name isn't changed here. */
export function MoveEditor({ first, taxBp, named = false, title, ok, busy = false, more, note, extra, onSave, onClose }: { first: Draft; taxBp: number; named?: boolean; title: string; ok: React.ReactNode; busy?: boolean; more?: React.ReactNode; /** What the client asked for, in their words. */ note?: string | null; /** Fields below the services. */ extra?: React.ReactNode; onSave: (d: Draft) => void; onClose: () => void }) {
  const { ws } = useApp();
  const today = todayIn(ws.timezone);
  const [d, setD] = useState<Draft>(() => (first.items.length ? first : { ...first, items: [{ id: "i0", name: "", price: 0 }] }));
  // What's wrong is marked from the start when the sheet left it wrong, and after a try to save.
  const [tried, setTried] = useState(Boolean(first.client || first.email));
  const wrong = problemOf(d, taxBp, today, ws.currency);
  const at = (f: "client" | "email" | "day" | "items") => (tried && wrong?.field === f ? wrong.why : undefined);
  const item = (id: string, part: Partial<Item>) => setD({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...part } : i)) });
  const save = () => {
    if (wrong) return setTried(true);
    onSave(d);
  };
  const total = monthlyOf(d.items, taxBp);
  return (
    <Modal
      title={title}
      onClose={onClose}
      submit
      wide
      locked={busy}
      footer={
        <>
          {more}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} onClick={save}>
            {ok}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {note ? (
          <div className="flex items-start gap-3 rounded-lg bg-warning-soft px-4 py-3">
            <Message size={16} className="mt-0.5 shrink-0 text-warning" />
            <div className="min-w-0">
              <p className="font-medium">Requested change</p>
              <p className="max-h-32 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-body">{note}</p>
            </div>
          </div>
        ) : null}
        <div>
          <Property icon={<Building />} label="Client" error={at("client")}>
            {named ? <span className="px-2 wrap-anywhere">{d.client}</span> : <input aria-label="Client" className={quiet} autoFocus={!d.client} maxLength={200} placeholder="Client name" aria-invalid={Boolean(at("client")) || undefined} value={d.client} onChange={(e) => setD({ ...d, client: e.target.value })} />}
          </Property>
          <Property icon={<User />} label="Contact">
            <input aria-label="Contact" className={quiet} maxLength={200} placeholder="Full name" value={d.person} onChange={(e) => setD({ ...d, person: e.target.value })} />
          </Property>
          <Property icon={<Mail />} label="Email" error={at("email")}>
            <input aria-label="Email" type="email" className={quiet} autoFocus={Boolean(d.client) && wrong?.field === "email"} maxLength={254} placeholder="name@company.com" aria-invalid={Boolean(at("email")) || undefined} value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} />
          </Property>
        </div>
        <fieldset>
          <legend className="flex min-h-8 items-center gap-2 text-[14px] font-semibold [&_svg]:size-4 [&_svg]:text-muted">
            <Repeat /> Monthly services
          </legend>
          <ul className="mt-1 divide-y divide-line-light border-y border-line-light">
            {d.items.map((i, n) => (
              <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_112px_32px] items-center gap-x-2 py-1">
                <input aria-label={`Service ${n + 1}`} className={quiet} maxLength={200} placeholder="Service name" aria-invalid={(Boolean(at("items")) && !i.name.trim()) || undefined} value={i.name} onChange={(e) => item(i.id, { name: e.target.value })} />
                <MoneyInput plain label={`Price of service ${n + 1}`} value={i.price} currency={ws.currency} onChange={(price) => item(i.id, { price })} />
                {d.items.length > 1 ? (
                  <IconButton label={`Remove service ${n + 1}`} onClick={() => setD({ ...d, items: d.items.filter((x) => x.id !== i.id) })}>
                    <Trash size={14} />
                  </IconButton>
                ) : (
                  <span />
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
            <Button variant="plain" className="-ml-2" disabled={d.items.length >= MOST_ITEMS} onClick={() => setD({ ...d, items: [...d.items, { id: crypto.randomUUID().slice(0, 8), name: "", price: 0 }] })}>
              <Plus size={14} /> Service
            </Button>
            <span className="pr-10 tabular-nums">
              <span className="text-muted">Monthly total{taxBp ? " with tax" : ""}</span> <span className="ml-2 font-semibold">{formatMoney(total, ws.currency)}</span>
            </span>
          </div>
          {at("items") ? <ErrorNote message={at("items")!} /> : null}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <FromField label="Next payment" value={d.on} min={next(today)} error={at("day")} onChange={(on) => setD({ ...d, on, was: undefined })} />
          {extra}
        </div>
      </div>
    </Modal>
  );
}
const next = (today: string) => new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

