"use client";

import { useRef, useState } from "react";
import { DateMenu } from "../CellPicker";
import { Banknote, Calendar, Dollar, Undo } from "../Icons";
import { Modal } from "../Overlay";
import { Select, selectField } from "../Select";
import { Button, ErrorNote, Field, useApp } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { METHODS } from "@/lib/openBill";
import { plainError } from "@/lib/retry";
import { cardWords, MethodIcon, type Payment } from "./payBits";
import { MoneyInput } from "./QuoteLines";

// Recording a payment, giving one back, and asking the server to charge: the same on a client's billing and on an invoice.

export type Answer = { state?: string; error?: string };
/** Asks the server for something that moves money. Losing the connection is an answer too. */
export function useBilling() {
  const { session } = useApp();
  return async (body: object): Promise<Answer> => {
    try {
      const res = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
      return await res.json();
    } catch {
      return { error: "Connection problem. Please try again." };
    }
  };
}
/** What came of a charge, in a few words. */
export const chargeWords = (a: Answer) => (a.state === "paid" ? "Payment received" : a.state === "processing" ? "Payment processing" : a.state === "pending" ? "Payment confirmation pending" : a.state === "declined" ? (a.error ?? "Payment declined") : plainError(a.error, "Payment service unavailable. Please try again."));

export const Cancel = ({ onClose }: { onClose: () => void }) => (
  <Button variant="ghost" onClick={onClose}>
    Cancel
  </Button>
);

/** Runs something the database refuses while the client has a payment page open: closes that page at Stripe and tries once more. */
export function useFreed() {
  const ask = useBilling();
  return async <T extends { error: { message: string } | null }>(door: "sale" | "collection", id: string, run: () => PromiseLike<T>): Promise<T> => {
    const r = await run();
    if (!/payment is in progress/.test(r.error?.message ?? "")) return r;
    const a = await ask({ free: { door, id } });
    if (a.state === "open") return run();
    return a.state === "paid" || a.state === "processing" ? { ...r, error: { message: "The client has just paid online" } } : r;
  };
}

/** Money that came another way, and the day it came: today unless they pick an earlier one. `save` says whether it was noted. */
export function PaidDialog({ title, amount, today, save: note, onClose }: { title: string; amount: string; today: string; save: (how: string, on: string) => Promise<boolean>; onClose: () => void }) {
  const [how, setHow] = useState("transfer");
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const at = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    if (day > today) return setError("Date received in the future");
    setBusy(true);
    if (await note(how, day)) return onClose();
    setBusy(false);
  }
  return (
    <Modal title={title} onClose={onClose} submit locked={busy} footer={<><Cancel onClose={onClose} /><Button busy={busy} onClick={() => void save()}><Banknote size={14} /> Record {amount}</Button></>}>
      <Field icon={<Banknote />} label="Payment method">
        <Select ariaLabel="Payment method" value={how} onChange={setHow} options={(["transfer", "check", "cash"] as const).map((v) => ({ value: v as string, label: METHODS[v] }))} />
      </Field>
      <Field icon={<Calendar />} label="Date received" error={error || undefined}>
        <button ref={at} type="button" aria-label="Date received" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={`${selectField} text-left`}>
          {fmtDay(day, { year: true })}
        </button>
      </Field>
      {open ? <DateMenu anchor={at} label="Date received" value={day} onPick={(d) => { setDay(d ? d.slice(0, 10) : today); setError(""); setOpen(false); }} onClose={() => setOpen(false)} onTab={() => setOpen(false)} /> : null}
    </Modal>
  );
}

/** A later day for a payment that is still to come. `told`: who hears of it by email. */
export function MoveDialog({ title, from, told, save: move, onClose }: { title: string; from: string; told: string | null; save: (day: string) => Promise<boolean>; onClose: () => void }) {
  const [day, setDay] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const at = useRef<HTMLButtonElement>(null);
  async function save() {
    if (busy) return;
    if (!day || day <= from) return setError(`Date after ${fmtDay(from, { year: true })} required`);
    setBusy(true);
    if (await move(day)) return onClose();
    setBusy(false);
  }
  return (
    <Modal title={title} onClose={onClose} submit locked={busy} footer={<><Cancel onClose={onClose} /><Button busy={busy} onClick={() => void save()}><Calendar size={14} /> Change date</Button></>}>
      <Field icon={<Calendar />} label="New date" error={error || undefined}>
        <button ref={at} type="button" aria-label="New date" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={`${selectField} text-left ${day ? "" : "text-faint"}`}>
          {day ? fmtDay(day, { year: true }) : `After ${fmtDay(from, { year: true })}`}
        </button>
      </Field>
      {told ? <p className="mt-3 wrap-anywhere text-muted">{told} will be informed by email.</p> : null}
      {open ? <DateMenu anchor={at} label="New date" value={day ?? from} onPick={(d) => { setDay(d ? d.slice(0, 10) : null); setError(""); setOpen(false); }} onClose={() => setOpen(false)} onTab={() => setOpen(false)} /> : null}
    </Modal>
  );
}

export function RefundDialog({ p, ask, onDone, onClose }: { p: Payment; ask: (body: object) => Promise<{ state?: string; error?: string }>; onDone: () => void; onClose: () => void }) {
  const most = p.amount - p.refunded;
  // One id for this dialog, so pressing twice or trying again after a lost connection is still one refund.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(most);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bad = amount < 1 || amount > most;
  async function give() {
    if (busy) return;
    if (bad) return setError(`Amount between ${formatMoney(1, p.currency)} and ${formatMoney(most, p.currency)} required`);
    setBusy(true);
    setError("");
    const a = await ask({ refund: { id, payment: p.id, amount } });
    if (a.state === "done") {
      notify(`${formatMoney(amount, p.currency)} refunded`);
      return onDone();
    }
    setBusy(false);
    setError(plainError(a.error, "Payment service unavailable. Please try again."));
  }
  return (
    <Modal title="Refund" onClose={onClose} submit locked={busy} footer={<><Cancel onClose={onClose} /><Button variant="danger" busy={busy} onClick={() => void give()}><Undo size={14} /> Refund {bad ? "" : formatMoney(amount, p.currency)}</Button></>}>
      <Field icon={<Dollar />} label={`Amount, up to ${formatMoney(most, p.currency)}`}>
        <MoneyInput value={amount} currency={p.currency} label="Refund amount" strict onChange={(n) => { setAmount(n); setId(crypto.randomUUID()); setError(""); }} />
      </Field>
      <p className="mt-3 flex items-center gap-2 text-muted">
        <MethodIcon kind={p.kind} size={14} /> {`Returned to ${p.last4 ? cardWords(p) : "the payment method"}${p.kind === "bank" ? " within a few business days" : ""}`}
      </p>
      {error ? <div className="mt-3"><ErrorNote message={error} /></div> : null}
    </Modal>
  );
}
