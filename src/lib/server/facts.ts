import "server-only";
import type Stripe from "stripe";

// What Stripe knows about a payment or a saved card or bank account, in the shape pay_settle and collect_settle take.

export const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));
export const on = (account: string) => ({ stripeAccount: account });

type Details = { card?: { brand?: string | null; last4?: string | null; exp_month?: number; exp_year?: number } | null; us_bank_account?: { bank_name?: string | null; last4?: string | null } | null } | null | undefined;
const methodOf = (d: Details) => {
  const [c, b] = [d?.card, d?.us_bank_account];
  return b ? { kind: "bank" as const, brand: b.bank_name || "Bank", last4: b.last4 } : { kind: "card" as const, brand: c?.brand, last4: c?.last4, exp_month: c?.exp_month, exp_year: c?.exp_year };
};

/** A payment that went through, or one a bank is still working on, or null. */
export async function intentFacts(s: Stripe, account: string, intent: string) {
  const pi = await s.paymentIntents.retrieve(intent, { expand: ["latest_charge"] }, on(account));
  const charge = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
  const method = methodOf(charge?.payment_method_details);
  const waits = pi.status === "processing" && method.kind === "bank";
  if (pi.status !== "succeeded" && !waits) return null;
  return {
    state: waits ? ("processing" as const) : ("paid" as const),
    intent: pi.id,
    amount: waits ? pi.amount : pi.amount_received,
    currency: pi.currency,
    refunded: charge?.amount_refunded ?? 0,
    customer: idOf(pi.customer),
    method: idOf(pi.payment_method),
    ...method,
    receipt_url: charge?.receipt_url,
    at: new Date((charge?.created ?? pi.created) * 1000).toISOString(),
  };
}

/** A card or bank account that was saved without paying, or null. */
export async function setupFacts(s: Stripe, account: string, setup: string) {
  const si = await s.setupIntents.retrieve(setup, { expand: ["payment_method"] }, on(account));
  if (si.status !== "succeeded") return null;
  const method = typeof si.payment_method === "object" ? si.payment_method : null;
  return { state: "paid" as const, customer: idOf(si.customer), method: idOf(si.payment_method), ...methodOf(method) };
}

/** What Stripe's page offers. We ask card or bank before it, because the words they agree to differ. */
export const pageMethods = (way: "card" | "bank") =>
  way === "bank"
    ? {
        allowed_payment_method_types: ["us_bank_account" as const],
        // They sign in to their bank and it's checked at once. Without this, some would wait days for two test deposits before paying.
        payment_method_options: { us_bank_account: { verification_method: "instant" as const, financial_connections: { permissions: ["payment_method" as const] } } },
      }
    : // Apple Pay and Google Pay come with cards.
      { allowed_payment_method_types: ["card" as const] };
/** The same for a charge to what they saved. */
export const savedMethods = (way: "card" | "bank") => ({ allowed_payment_method_types: [way === "bank" ? ("us_bank_account" as const) : ("card" as const)] });
