"use client";

import { CreditCard } from "../Icons";
import { Badge, type Tone } from "../ui";

export type Card = { brand: string | null; last4: string | null };
export type Payment = Card & { id: string; amount: number; refunded: number; disputed: boolean; currency: string; paid_at: string; receipt_url: string | null };
/** The columns of a payment, for any query. */
export const PAYMENT = "id, amount, refunded, disputed, currency, brand, last4, receipt_url, paid_at";

/** "Visa ending in 4242", in the same words as the sentence the client agrees to. */
export const cardWords = (c: Card) => `${(c.brand ?? "card").replace(/\b[a-z]/g, (x) => x.toUpperCase())} ending in ${c.last4}`;
export const CardName = ({ card }: { card: Card }) => (
  <span className="inline-flex items-center gap-1.5">
    <CreditCard size={14} className="text-faint" /> {cardWords(card)}
  </span>
);

const STATES = { paid: ["Paid", "green"], part: ["Partially refunded", "amber"], refunded: ["Refunded", "gray"], disputed: ["Disputed", "red"] } as const satisfies Record<string, readonly [string, Tone]>;
export const PAYMENT_STATES = Object.values(STATES);
export const paymentState = (p: Payment) => STATES[p.disputed ? "disputed" : p.refunded >= p.amount ? "refunded" : p.refunded ? "part" : "paid"];
export const PaymentBadge = ({ p }: { p: Payment }) => <Badge tone={paymentState(p)[1]}>{paymentState(p)[0]}</Badge>;
