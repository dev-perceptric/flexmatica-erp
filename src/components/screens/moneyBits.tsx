"use client";

import { useState } from "react";
import { Banknote, Dollar, Undo } from "../Icons";
import { Modal } from "../Overlay";
import { Select } from "../Select";
import { Button, ErrorNote, Field, useApp } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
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

/** Money that came another way. `save` says whether it was noted. */
export function PaidDialog({ title, amount, save: note, onClose }: { title: string; amount: string; save: (how: string) => Promise<boolean>; onClose: () => void }) {
  const [how, setHow] = useState("transfer");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    if (await note(how)) return onClose();
    setBusy(false);
  }
  return (
    <Modal title={title} onClose={onClose} submit locked={busy} footer={<><Cancel onClose={onClose} /><Button busy={busy} onClick={() => void save()}><Banknote size={14} /> Record {amount}</Button></>}>
      <Field icon={<Banknote />} label="Payment method">
        <Select ariaLabel="Payment method" value={how} onChange={setHow} options={(["transfer", "check", "cash"] as const).map((v) => ({ value: v as string, label: METHODS[v] }))} />
      </Field>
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
