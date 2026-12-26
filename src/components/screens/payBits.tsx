"use client";

import { Bank, CreditCard } from "../Icons";
import { Badge, type Tone } from "../ui";
import { METHODS, type Method } from "@/lib/openBill";

/** A card or a bank account. For a bank account, `brand` is the bank's name. */
export type Card = { kind?: "card" | "bank" | null; brand: string | null; last4: string | null };
/** state: a bank takes days to confirm a payment, can refuse it, and can take it back later. */
export type Payment = Card & { id: string; state: "processing" | "paid" | "failed" | "returned"; expected_on: string | null; failure: string | null; amount: number; refunded: number; disputed: boolean; dispute_lost: boolean; currency: string; paid_at: string; receipt_url: string | null };
/** The columns of a payment, for any query. */
export const PAYMENT = "id, amount, refunded, disputed, dispute_lost, currency, kind, state, expected_on, failure, brand, last4, receipt_url, paid_at";

/** "Visa ending in 4242", in the same words as the sentence the client agrees to. */
export const cardWords = (c: Card) => `${(c.brand ?? "card").replace(/\b[a-z]/g, (x) => x.toUpperCase())} ending in ${c.last4}`;
/** The picture of a card or a bank. */
export const MethodIcon = ({ kind, ...p }: { kind?: "card" | "bank" | null; size?: number; className?: string }) => (kind === "bank" ? <Bank {...p} /> : <CreditCard {...p} />);

const STATES = { processing: ["Processing", "brand"], failed: ["Payment failed", "red"], returned: ["Returned by bank", "red"], paid: ["Paid", "green"], part: ["Partially refunded", "amber"], refunded: ["Refunded", "gray"], disputed: ["Disputed", "red"], lost: ["Dispute lost", "gray"] } as const satisfies Record<string, readonly [string, Tone]>;
export const PAYMENT_STATES = Object.values(STATES);
export const paymentState = (p: Payment) => STATES[p.state !== "paid" ? p.state : p.dispute_lost ? "lost" : p.disputed ? "disputed" : p.refunded >= p.amount ? "refunded" : p.refunded ? "part" : "paid"];
export const PaymentBadge = ({ p }: { p: Payment }) => <Badge tone={paymentState(p)[1]}>{paymentState(p)[0]}</Badge>;

export type Invoice = { id: string; number: number; token: string; status: "open" | "due" | "held" | "processing" | "paid" | "void"; due_on: string; amount: number; currency: string; method: Method | null; paid_at: string | null; quote_id: string | null; payments: Payment | null };
export const INVOICE = `id, number, token, status, due_on, amount, currency, method, paid_at, quote_id, payments(${PAYMENT})`;
const INVOICE_STATES = { due: ["Payment due", "amber"], open: ["Payment due", "amber"], failed: ["Payment failed", "red"], held: ["On hold", "gray"], processing: STATES.processing, paid: ["Paid", "green"], part: STATES.part, refunded: STATES.refunded, disputed: STATES.disputed, lost: STATES.lost, void: ["Cancelled", "gray"] } as const satisfies Record<string, readonly [string, Tone]>;
export const INVOICE_LABELS: (readonly [string, Tone])[] = [["Draft", "gray"], ["Overdue", "red"], ["Partially paid", "sky"], ...Object.values(INVOICE_STATES).slice(1)];
/** `failing`: the client's payment was refused and this is still owed. */
export const invoiceState = (i: Pick<Invoice, "status" | "payments">, failing: boolean) => (i.status === "paid" && i.payments ? paymentState(i.payments) : INVOICE_STATES[i.status === "open" && failing ? "failed" : i.status]);
export const InvoiceBadge = ({ i, failing }: { i: Invoice; failing: boolean }) => <Badge tone={invoiceState(i, failing)[1]}>{invoiceState(i, failing)[0]}</Badge>;
/** How it was paid, once it is. */
export const methodWords = (i: Pick<Invoice, "status" | "payments" | "method">) => (i.payments?.last4 ? cardWords(i.payments) : i.status === "paid" && i.method ? METHODS[i.method] : null);
export const billLink = (token: string) => `${window.location.origin}/b/${token}`;

/** The ways a client can pay, on the quote's and the billing page. Not shown when there's only one. */
export function WayPicker<W extends string>({ ways, value, disabled, onChange }: { ways: { way: W; kind: "card" | "bank"; card?: Card | null }[]; value: W; disabled?: boolean; onChange: (w: W) => void }) {
  if (ways.length < 2) return null;
  const saved = ways.find((w) => w.way === "saved");
  return (
    <Choices
      label="Payment method"
      name="pay-way"
      value={value}
      disabled={disabled}
      onChange={onChange}
      options={ways.map((w) => {
        const again = saved?.kind === w.kind && w !== saved;
        const [title, sub] = w.card ? [cardWords(w.card), "Current payment method"] : w.kind === "bank" ? [again ? "Another bank account" : "Bank account", "From a US account"] : [again ? "Another card" : "Card", "Apple Pay and Google Pay"];
        return { value: w.way, icon: <MethodIcon kind={w.kind} size={18} className="text-muted" />, title, sub };
      })}
    />
  );
}
/** One of a few, each with a line about it: how the client pays, or how much. */
export function Choices<T extends string>({ label, name, options, value, disabled, onChange }: { label: string; name: string; options: { value: T; icon: React.ReactNode; title: string; sub: string }[]; value: T; disabled?: boolean; onChange: (v: T) => void }) {
  return (
    <fieldset disabled={disabled} className="overflow-hidden rounded-lg border border-line">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label key={o.value} className="relative flex cursor-pointer items-center gap-3 border-b border-line-light px-3.5 py-3 text-[14px] transition-colors duration-[var(--duration-fast)] last:border-b-0 hover:bg-hover has-checked:bg-hover has-disabled:cursor-default has-focus-visible:shadow-focus">
          {o.icon}
          <span className="min-w-0 flex-1">
            <span className="block font-medium wrap-anywhere">{o.title}</span>
            <span className="block text-[13px] text-muted">{o.sub}</span>
          </span>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="peer absolute inset-0 cursor-pointer opacity-0" />
          <span aria-hidden className={`size-4 shrink-0 rounded-full transition-[box-shadow] duration-[var(--duration-instant)] ${value === o.value ? "shadow-[inset_0_0_0_5px_var(--color-signal-strong)]" : "shadow-[inset_0_0_0_1.5px_var(--color-line-strong)]"}`} />
        </label>
      ))}
    </fieldset>
  );
}
/** What the client reads while their bank confirms it. */
export const BANK_WAIT = "Payment processing. The bank usually confirms within 4 business days.";
