import "server-only";
import Stripe from "stripe";
import { declineWords, neverAgain } from "@/lib/declines";
import { asUser, Refused, rpc } from "./db";
import { idOf, intentFacts, on, setupFacts } from "./facts";

// Monthly charges, the client's billing page and refunds (docs/logic.md, sections 5 to 7). db/004_billing.sql decides who
// owes what, when, and what each answer changes. This file asks Stripe.

/** One try to get what a client owes, as collect_wire gives it. */
type Wire = {
  id: string;
  account: string;
  how: "saved" | "page";
  state: "open" | "stale";
  amount: number;
  currency: string;
  session: string | null;
  /** Started over an hour ago. */
  old: boolean;
  customer: string | null;
  method: string | null;
  token: string;
  about: string;
  email: string | null;
  again?: boolean;
};
export type BillAnswer = { state: "paid" | "pending" | "open" } | { state: "go"; url: string } | { state: "declined"; error: string };
type Why = { code?: string | null; decline_code?: string | null; advice_code?: string | null } | null | undefined;

const meta = (c: Wire) => ({ collection: c.id });

/** Writes down what Stripe confirms: a payment, or a card that was only saved. */
export async function settleCollection(s: Stripe, account: string, id: string, at: { payment_intent: string | { id: string } | null; setup_intent: string | { id: string } | null }): Promise<boolean> {
  const [intent, setup] = [idOf(at.payment_intent), idOf(at.setup_intent)];
  const p = intent ? await intentFacts(s, account, intent) : setup ? await setupFacts(s, account, setup) : null;
  if (p) await rpc("collect_settle", { p_id: id, p_account: account, p });
  return Boolean(p);
}

export async function collectFailed(account: string, id: string, why: Why): Promise<string> {
  const code = why?.decline_code ?? why?.code;
  const words = declineWords(code);
  await rpc("collect_fail", { p_id: id, p_account: account, p_failure: words, p_hard: neverAgain(code, why?.advice_code) });
  return words;
}

/** Reads how much of a payment has been given back by now. */
export async function looks(s: Stripe, account: string, intent: string): Promise<void> {
  const p = await intentFacts(s, account, intent);
  if (p) await rpc("payment_changed", { p_account: account, p_intent: intent, p_refunded: p.refunded, p_disputed: false });
}

// Charging the saved card ------------------------------------------------------------------------------------------------

/** Asks Stripe about a charge whose answer we may have missed. Null when it was never made. */
async function lookSaved(s: Stripe, c: Wire): Promise<BillAnswer | null> {
  for await (const pi of s.paymentIntents.list({ customer: c.customer!, limit: 100 }, on(c.account))) {
    if (pi.metadata.collection !== c.id) continue;
    if (pi.status === "succeeded") return { state: (await settleCollection(s, c.account, c.id, { payment_intent: pi.id, setup_intent: null })) ? "paid" : "pending" };
    if (pi.status === "processing") return { state: "pending" };
    return { state: "declined", error: await collectFailed(c.account, c.id, pi.last_payment_error) };
  }
  return null;
}

async function chargeSaved(s: Stripe, c: Wire): Promise<BillAnswer> {
  if (!c.customer || !c.method) {
    await rpc("collect_close", { p_id: c.id });
    return { state: "open" };
  }
  if (c.again) {
    const before = await lookSaved(s, c);
    if (before) return before;
  }
  try {
    const pi = await s.paymentIntents.create(
      { amount: c.amount, currency: c.currency.toLowerCase(), customer: c.customer, payment_method: c.method, allowed_payment_method_types: ["card"], confirm: true, off_session: true, description: c.about, ...(c.email ? { receipt_email: c.email } : {}), metadata: meta(c) },
      // The try's own key: if our server stops halfway and asks again, Stripe gives the same charge.
      { ...on(c.account), idempotencyKey: `collect-${c.id}` },
    );
    return { state: (await settleCollection(s, c.account, c.id, { payment_intent: pi.id, setup_intent: null })) ? "paid" : "pending" };
  } catch (e) {
    // A card Stripe no longer has is like a closed one.
    const gone = e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing" && /customer|payment_?method/i.test(`${e.param} ${e.message}`);
    // Anything else leaves the try open, and the next run asks Stripe what became of it.
    if (!(e instanceof Stripe.errors.StripeCardError) && !gone) throw e;
    return { state: "declined", error: await collectFailed(c.account, c.id, e) };
  }
}

/** One try, whichever kind. A payment page left open for an hour gives way to our own charge. */
async function collect(s: Stripe, c: Wire): Promise<BillAnswer> {
  if (c.how === "saved") return chargeSaved(s, c);
  const now = await lookPage(s, c);
  if (now.state === "open" && c.old) await endPage(s, c);
  return { state: now.state === "closed" ? "open" : now.state };
}

const AT_ONCE = 4;
let running = false;

/** The job. Safe to run at any time, twice at once, or after being stopped anywhere: the database hands out the work. */
export async function runBilling(s: Stripe, now = new Date()): Promise<{ invoiced: number; paid: number; declined: number; waiting: number; errors: number }> {
  const sum = { invoiced: 0, paid: 0, declined: 0, waiting: 0, errors: 0 };
  const p_now = now.toISOString();
  for (let n = -1; n !== 0; sum.invoiced += n) n = await rpc<number>("billing_tick", { p_now });
  const work = async () => {
    for (;;) {
      const c = await rpc<Wire | null>("collect_next", { p_now });
      if (!c) return;
      try {
        const { state } = await collect(s, c);
        sum[state === "paid" ? "paid" : state === "declined" ? "declined" : "waiting"]++;
      } catch (e) {
        sum.errors++;
        console.error("Billing", c.id, e instanceof Error ? e.message : e);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return sum;
}

/** Runs the job again and again for as long as the server is up. */
export function keepBilling(s: Stripe, minutes: number): void {
  const go = async () => {
    if (running) return;
    running = true;
    try {
      const sum = await runBilling(s);
      if (Object.values(sum).some(Boolean)) console.log("Billing", JSON.stringify(sum));
    } catch (e) {
      console.error("Billing", e instanceof Error ? e.message : e);
    } finally {
      running = false;
    }
  };
  setTimeout(() => void go(), 5_000).unref();
  setInterval(() => void go(), minutes * 60_000).unref();
}

/** The owner pressed "Try again". The database has checked they may. */
export async function retryNow(s: Stripe, token: string, company: string): Promise<BillAnswer> {
  await asUser(token, "billing_retry", { p_company: company });
  const c = await rpc<Wire | null>("collect_next", { p_company: company });
  return c ? collect(s, c) : { state: "pending" };
}

// The client's billing page ------------------------------------------------------------------------------------------------

async function lookPage(s: Stripe, c: Wire): Promise<{ state: "paid" | "pending" | "closed" | "open"; url?: string | null }> {
  // Its page was never opened, so nobody can have paid on it.
  if (!c.session) return { state: "open" };
  const cs = await s.checkout.sessions.retrieve(c.session, {}, on(c.account));
  if (cs.status === "complete") return { state: (await settleCollection(s, c.account, c.id, cs)) ? "paid" : "pending" };
  if (cs.status === "expired") {
    await rpc("collect_close", { p_id: c.id });
    return { state: "closed" };
  }
  return { state: "open", url: cs.url };
}
/** It can be paid in the moment before this. Then Stripe refuses to end it, and the next look settles it. */
async function endPage(s: Stripe, c: Wire): Promise<void> {
  if (c.session) {
    try {
      await s.checkout.sessions.expire(c.session, {}, on(c.account));
    } catch {
      return;
    }
  }
  await rpc("collect_close", { p_id: c.id });
}

/** After Stripe sends the client back. */
export async function billCheck(s: Stripe, token: string): Promise<BillAnswer> {
  const c = await rpc<Wire | null>("bill_look", { p_token: token });
  // Nothing open: it's done, or there was nothing. The page reads the invoices again and shows which.
  if (!c) return { state: "paid" };
  if (c.how === "saved") return { state: "pending" };
  const now = await lookPage(s, c);
  return { state: now.state === "closed" ? "open" : now.state };
}

/** A new card on Stripe's own page. It pays what's owed, if anything, and is charged from now on. */
export async function billStart(s: Stripe, p: { token: string; statement: string; ip: string | null; browser: string | null; back: string }): Promise<BillAnswer> {
  for (let i = 0; i < 3; i++) {
    const c = await rpc<Wire | { state: "busy" }>("bill_start", { p_token: p.token, p_statement: p.statement, p_ip: p.ip, p_browser: p.browser });
    if (c.state === "busy") return { state: "pending" };
    const now = await lookPage(s, c);
    if (now.state === "paid" || now.state === "pending") return { state: now.state };
    if (now.state === "closed") continue;
    if (c.state === "stale") {
      await endPage(s, c);
      continue;
    }
    if (now.url) return { state: "go", url: now.url };
    const common = {
      allowed_payment_method_types: ["card" as const],
      // Saving a card always makes a customer. Paying makes one only when asked.
      ...(c.customer ? { customer: c.customer } : { ...(c.amount ? { customer_creation: "always" as const } : {}), ...(c.email ? { customer_email: c.email } : {}) }),
      metadata: meta(c),
      success_url: `${p.back}?returned=1`,
      cancel_url: p.back,
    };
    const cs = await s.checkout.sessions.create(
      c.amount === 0
        ? { mode: "setup", ...common, setup_intent_data: { metadata: meta(c), description: "New card" } }
        : {
            mode: "payment",
            ...common,
            line_items: [{ quantity: 1, price_data: { currency: c.currency.toLowerCase(), unit_amount: c.amount, product_data: { name: c.about } } }],
            payment_intent_data: { metadata: meta(c), description: c.about, setup_future_usage: "off_session", ...(c.email ? { receipt_email: c.email } : {}) },
          },
      { ...on(c.account), idempotencyKey: `collect-${c.id}` },
    );
    await rpc("collect_session", { p_id: c.id, p_session: cs.id });
    return { state: "go", url: cs.url! };
  }
  throw new Error("The payment page couldn't be opened");
}

// Refunds ------------------------------------------------------------------------------------------------------------------

export async function refund(s: Stripe, token: string, p: { id: string; payment: string; amount: number }): Promise<{ state: "done" }> {
  await asUser(token, "refund_start", { p_id: p.id, p_payment: p.payment, p_amount: p.amount });
  const r = await rpc<{ id: string; account: string; intent: string; amount: number; state: "open" | "done" | "failed"; failure: string | null }>("refund_wire", { p_id: p.id });
  if (r.state === "failed") throw new Refused(r.failure ?? "Refund failed");
  if (r.state === "open") {
    try {
      const made = await s.refunds.create({ payment_intent: r.intent, amount: r.amount, metadata: { refund: r.id } }, { ...on(r.account), idempotencyKey: `refund-${r.id}` });
      if (made.status === "failed" || made.status === "canceled") throw new Refused("Refund failed at the bank");
    } catch (e) {
      // Stripe said no, such as when it was already refunded there. Anything else may still have worked, so it stays open.
      const no = e instanceof Refused ? e.message : e instanceof Stripe.errors.StripeInvalidRequestError ? "Refund refused by Stripe" : null;
      if (!no) throw e;
      await rpc("refund_end", { p_id: r.id, p_failure: no });
      await looks(s, r.account, r.intent);
      throw new Refused(no);
    }
    // The new total first, so the amount left never looks larger than it is.
    await looks(s, r.account, r.intent);
    await rpc("refund_end", { p_id: r.id, p_failure: null });
  }
  return { state: "done" };
}
