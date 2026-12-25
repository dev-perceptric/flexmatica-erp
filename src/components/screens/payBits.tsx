"use client";

import { CreditCard } from "../Icons";
import { Badge, type Tone } from "../ui";
import { METHODS, type Method } from "@/lib/openBill";

export type Card = { brand: string | null; last4: string | null };
export type Payment = Card & { id: string; amount: number; refunded: number; disputed: boolean; dispute_lost: boolean; currency: string; paid_at: string; receipt_url: string | null };
/** The columns of a payment, for any query. */
export const PAYMENT = "id, amount, refunded, disputed, dispute_lost, currency, brand, last4, receipt_url, paid_at";

/** "Visa ending in 4242", in the same words as the sentence the client agrees to. */
export const cardWords = (c: Card) => `${(c.brand ?? "card").replace(/\b[a-z]/g, (x) => x.toUpperCase())} ending in ${c.last4}`;
export const CardName = ({ card }: { card: Card }) => (
  <span className="inline-flex items-center gap-1.5">
    <CreditCard size={14} className="text-faint" /> {cardWords(card)}
  </span>
);

const STATES = { paid: ["Paid", "green"], part: ["Partially refunded", "amber"], refunded: ["Refunded", "gray"], disputed: ["Disputed", "red"], lost: ["Dispute lost", "gray"] } as const satisfies Record<string, readonly [string, Tone]>;
export const PAYMENT_STATES = Object.values(STATES);
export const paymentState = (p: Payment) => STATES[p.dispute_lost ? "lost" : p.disputed ? "disputed" : p.refunded >= p.amount ? "refunded" : p.refunded ? "part" : "paid"];
export const PaymentBadge = ({ p }: { p: Payment }) => <Badge tone={paymentState(p)[1]}>{paymentState(p)[0]}</Badge>;

export type Invoice = { id: string; number: number; token: string; status: "open" | "held" | "paid" | "void"; due_on: string; amount: number; currency: string; method: Method | null; paid_at: string | null; quote_id: string | null; payments: Payment | null };
export const INVOICE = `id, number, token, status, due_on, amount, currency, method, paid_at, quote_id, payments(${PAYMENT})`;
const INVOICE_STATES = { open: ["Payment due", "amber"], failed: ["Payment failed", "red"], held: ["On hold", "gray"], paid: ["Paid", "green"], part: STATES.part, refunded: STATES.refunded, disputed: STATES.disputed, lost: STATES.lost, void: ["Cancelled", "gray"] } as const satisfies Record<string, readonly [string, Tone]>;
export const INVOICE_LABELS = Object.values(INVOICE_STATES);
/** `failing`: the client's card was refused and this is still owed. */
export const invoiceState = (i: Invoice, failing: boolean) => (i.status === "paid" && i.payments ? paymentState(i.payments) : INVOICE_STATES[i.status === "open" && failing ? "failed" : i.status]);
export const InvoiceBadge = ({ i, failing }: { i: Invoice; failing: boolean }) => <Badge tone={invoiceState(i, failing)[1]}>{invoiceState(i, failing)[0]}</Badge>;
/** How it was paid, once it is. */
export const methodWords = (i: Invoice) => (i.payments?.last4 ? cardWords(i.payments) : i.status === "paid" && i.method ? METHODS[i.method] : null);
export const billLink = (token: string) => `${window.location.origin}/b/${token}`;
