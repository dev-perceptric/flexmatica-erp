import "server-only";
import type Stripe from "stripe";

// What Stripe knows about a payment or a saved card, in the shape pay_settle and collect_settle take.

export const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));
export const on = (account: string) => ({ stripeAccount: account });
const cardOf = (c: { brand?: string | null; last4?: string | null; exp_month?: number; exp_year?: number } | null | undefined) => ({ brand: c?.brand, last4: c?.last4, exp_month: c?.exp_month, exp_year: c?.exp_year });

/** A payment that went through, or null. */
export async function intentFacts(s: Stripe, account: string, intent: string) {
  const pi = await s.paymentIntents.retrieve(intent, { expand: ["latest_charge"] }, on(account));
  if (pi.status !== "succeeded") return null;
  const charge = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
  return { intent: pi.id, amount: pi.amount_received, currency: pi.currency, refunded: charge?.amount_refunded ?? 0, customer: idOf(pi.customer), method: idOf(pi.payment_method), ...cardOf(charge?.payment_method_details?.card), receipt_url: charge?.receipt_url, at: new Date((charge?.created ?? pi.created) * 1000).toISOString() };
}

/** A card that was saved without paying, or null. */
export async function setupFacts(s: Stripe, account: string, setup: string) {
  const si = await s.setupIntents.retrieve(setup, { expand: ["payment_method"] }, on(account));
  if (si.status !== "succeeded") return null;
  const method = typeof si.payment_method === "object" ? si.payment_method : null;
  return { customer: idOf(si.customer), method: idOf(si.payment_method), ...cardOf(method?.card) };
}
