import "server-only";
import type Stripe from "stripe";
import { PLANS, planOf, type PlanId } from "@/lib/plan";
import { asUser, Refused, rpc } from "./db";
import { isLive } from "./stripe";

// What agencies pay us, on our own Stripe account (docs/logic.md, section 51). Stripe holds the subscription and charges
// it. Whenever it matters we ask Stripe how things stand and write that down, so no webhook is needed for it.

type Pick = { agency: string; email: string; trial: string; customer: string | null; subscription: string | null; status: "none" | "active" | "late" | "ended"; gift: boolean };

/** Whether agencies can pay us here. A test key on the real server never starts anybody's trial. */
export const plansOpen = () => Boolean(process.env.STRIPE_API) || isLive();

let priced: Promise<Record<PlanId, string>> | null = null;
const lookup = (id: PlanId, price: number) => `flexmatica_${id}_${price}`;
/** The three prices at Stripe, made the first time they're needed. A new price gets a new key, so nobody's subscription changes by itself. */
function prices(s: Stripe): Promise<Record<PlanId, string>> {
  return (priced ??= (async () => {
    const { data } = await s.prices.list({ lookup_keys: PLANS.map((p) => lookup(p.id, p.price)), active: true, limit: 10 });
    const out = {} as Record<PlanId, string>;
    for (const p of PLANS) {
      const key = lookup(p.id, p.price);
      out[p.id] = data.find((x) => x.lookup_key === key)?.id ?? (await s.prices.create({ currency: "usd", unit_amount: p.price * 100, recurring: { interval: "month" }, lookup_key: key, metadata: { plan: p.id }, product_data: { name: `Flexmatica ${p.name}`, metadata: { plan: p.id } } }, { idempotencyKey: key })).id;
    }
    return out;
  })().catch((e) => {
    priced = null;
    throw e;
  }));
}

const STATE: Partial<Record<Stripe.Subscription.Status, "active" | "late">> = { active: "active", trialing: "active", past_due: "late" };

/** Reads an agency's subscription at Stripe and writes down how it stands. */
export async function readPlan(s: Stripe, customer: string): Promise<Stripe.Subscription | null> {
  const { data } = await s.subscriptions.list({ customer, status: "all", limit: 20 });
  const on = data.filter((x) => STATE[x.status]);
  const sub = on.find((x) => STATE[x.status] === "active") ?? on[0] ?? null;
  const item = sub?.items.data[0];
  await rpc("plan_found", {
    p_customer: customer,
    p_plan: planOf(item?.price.metadata.plan)?.id ?? null,
    p_status: sub ? STATE[sub.status] : "none",
    p_subscription: sub?.id ?? null,
    p_ends: item ? new Date((sub!.cancel_at ?? item.current_period_end) * 1000).toISOString() : null,
    p_cancels: Boolean(sub && (sub.cancel_at_period_end || sub.cancel_at)),
  });
  return sub;
}

async function customerOf(s: Stripe, ws: string, a: Pick): Promise<string> {
  const id = a.customer ?? (await s.customers.create({ email: a.email, name: a.agency, metadata: { workspace: ws } }, { idempotencyKey: `customer-${ws}` })).id;
  await rpc("plan_customer", { p_ws: ws, p_customer: id });
  return id;
}

/** Choosing a plan. The first time that's Stripe's payment page; later the subscription changes on the spot. */
export async function choosePlan(s: Stripe, token: string, ws: string, plan: PlanId, back: string): Promise<{ url?: string; ok?: true }> {
  const a = await asUser<Pick>(token, "plan_pick", { p_ws: ws, p_plan: plan });
  if (a.gift) throw new Refused("This agency has its plan for free");
  const customer = await customerOf(s, ws, a);
  const price = (await prices(s))[plan];
  const sub = await readPlan(s, customer);
  if (sub) {
    const item = sub.items.data[0]!;
    if (item.price.id === price && !sub.cancel_at_period_end) return { ok: true };
    const was = planOf(item.price.metadata.plan)?.price ?? 0;
    // More costs the difference for the rest of the month, now. Less leaves a credit for the next one.
    const more = planOf(plan)!.price > was;
    try {
      await s.subscriptions.update(sub.id, { items: [{ id: item.id, price }], cancel_at_period_end: false, proration_behavior: more ? "always_invoice" : "create_prorations", ...(more ? { payment_behavior: "error_if_incomplete" as const } : {}) });
    } catch (e) {
      if ((e as { type?: string }).type === "StripeCardError") throw new Refused("Your card was declined. Please change it under Payment details, then try again.");
      throw e;
    }
    await readPlan(s, customer);
    return { ok: true };
  }
  // A payment page left open in another tab would make a second subscription.
  for (const old of (await s.checkout.sessions.list({ customer, status: "open", limit: 10 })).data) await s.checkout.sessions.expire(old.id).catch(() => {});
  // One that Stripe gave up on would start again beside the new one.
  for (const old of (await s.subscriptions.list({ customer, status: "unpaid", limit: 10 })).data) await s.subscriptions.cancel(old.id);
  // What's left of the trial stays free. Stripe takes an end that is at least two days away.
  const end = Math.floor(Date.parse(a.trial) / 1000);
  const free = a.status === "none" && end > Date.now() / 1000 + 49 * 3600;
  const cs = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    line_items: [{ price, quantity: 1 }],
    client_reference_id: ws,
    metadata: { workspace: ws, plan },
    subscription_data: { metadata: { workspace: ws }, ...(free ? { trial_end: end } : {}) },
    success_url: `${back}?plan=1`,
    cancel_url: back,
  });
  if (!cs.url) throw new Error("Stripe gave no payment page");
  return { url: cs.url };
}

let portal: Promise<string> | null = null;
/** Stripe's own page for the card, the invoices and cancelling. Its set-up is found by a mark of ours, or made once. */
const portalSetup = (s: Stripe) =>
  (portal ??= (async () => {
    const { data } = await s.billingPortal.configurations.list({ active: true, limit: 100 });
    const ours = data.find((x) => x.metadata?.flexmatica === "plan");
    return (ours ?? (await s.billingPortal.configurations.create({ metadata: { flexmatica: "plan" }, features: { invoice_history: { enabled: true }, payment_method_update: { enabled: true }, customer_update: { enabled: true, allowed_updates: ["email", "name", "address", "tax_id"] }, subscription_cancel: { enabled: true, mode: "at_period_end" } } }))).id;
  })().catch((e) => {
    portal = null;
    throw e;
  }));

export async function planPortal(s: Stripe, token: string, ws: string, back: string): Promise<{ url: string }> {
  const a = await asUser<Pick>(token, "plan_pick", { p_ws: ws, p_plan: null });
  if (!a.customer) throw new Refused("Choose a plan first");
  return { url: (await s.billingPortal.sessions.create({ customer: a.customer, configuration: await portalSetup(s), return_url: `${back}?plan=1` })).url };
}

/** Back from Stripe: read it now. */
export async function planBack(s: Stripe, token: string, ws: string): Promise<{ ok: true }> {
  const a = await asUser<Pick>(token, "plan_pick", { p_ws: ws, p_plan: null });
  if (a.customer) await readPlan(s, a.customer);
  return { ok: true };
}

/** Every few minutes: the first start of plans, trial emails, and the agencies whose subscription may have changed. */
export async function runPlans(s: Stripe, p_now = new Date().toISOString()): Promise<{ read: number; errors: number }> {
  const sum = { read: 0, errors: 0 };
  if (!plansOpen()) return sum;
  if (await rpc<boolean>("plans_begin", {})) console.log("Plans have begun");
  await rpc("plans_tick", { p_now });
  for (const customer of await rpc<string[]>("plans_due", { p_now })) {
    try {
      await readPlan(s, customer);
      sum.read++;
    } catch (e) {
      sum.errors++;
      console.error("Plans", customer, e instanceof Error ? e.message : e);
    }
  }
  return sum;
}

let running = false;
export function keepPlans(s: Stripe, minutes: number): void {
  const go = async () => {
    if (running) return;
    running = true;
    try {
      await runPlans(s);
    } catch (e) {
      console.error("Plans", e instanceof Error ? e.message : e);
    } finally {
      running = false;
    }
  };
  setTimeout(() => void go(), 6_000).unref();
  setInterval(() => void go(), minutes * 60_000).unref();
}
