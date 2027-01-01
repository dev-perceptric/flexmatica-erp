import "server-only";
import Stripe from "stripe";
import { bankWords, declineWords, neverAgain, neverAgainBank } from "@/lib/declines";
import { asUser, Refused, rpc, table } from "./db";
import { receiptTo } from "./mailConfig";
import { idOf, intentFacts, on, pageMethods, savedMethods, setupFacts } from "./facts";

// Monthly charges, invoices the agency writes itself, the client's pages for both, and refunds (docs/logic.md, sections 5 to
// 7 and 24). db/004_billing.sql and db/020_sales.sql decide who owes what, when, and what each answer changes. This file
// asks Stripe, the same way for both.

/** What a try is for. Each has its own functions in the database, and its own mark on the payment at Stripe. */
export type Door = "collection" | "sale";
const DOORS = {
  collection: { settle: "collect_settle", fail: "collect_fail", close: "collect_close", session: "collect_session", start: "bill_start", look: "bill_look", key: "collect" },
  sale: { settle: "sale_settle", fail: "sale_fail", close: "sale_close", session: "sale_session", start: "sale_start", look: "sale_look", key: "sale" },
} as const;

/** One try to get what a client owes, as collect_wire and sale_wire give it. */
type Wire = {
  sale?: true;
  /** False when nothing is charged after this, so what they pay with isn't saved. */
  keep?: boolean;
  id: string;
  account: string;
  how: "saved" | "page";
  state: "open" | "stale";
  amount: number;
  currency: string;
  session: string | null;
  /** Started over an hour ago. */
  old: boolean;
  /** What they chose on our page, or what they saved. */
  way: "card" | "bank";
  customer: string | null;
  method: string | null;
  token: string;
  about: string;
  email: string | null;
  again?: boolean;
  /** Billing is paused, so nothing new is charged. Only what may have been charged before is written down. */
  look?: boolean;
};
/** processing: the client has paid and their bank has to confirm it, which takes days. pending: Stripe hasn't told us yet. */
export type BillAnswer = { state: "paid" | "processing" | "pending" | "open" } | { state: "go"; url: string } | { state: "declined"; error: string };
type Why = { code?: string | null; decline_code?: string | null; advice_code?: string | null; message?: string | null } | null | undefined;
type Settled = "paid" | "processing";

const doorOf = (c: Wire): Door => (c.sale ? "sale" : "collection");
const meta = (c: Wire) => ({ [doorOf(c)]: c.id });
const keyOf = (c: Wire) => `${DOORS[doorOf(c)].key}-${c.id}`;
export const closeTry = (door: Door, id: string) => rpc(DOORS[door].close, { p_id: id });
const close = (c: Wire) => closeTry(doorOf(c), c.id);

/** Writes down what Stripe confirms: a payment, one that a bank is working on, or a method that was only saved. */
export async function settleTry(s: Stripe, door: Door, account: string, id: string, at: { payment_intent: string | { id: string } | null; setup_intent: string | { id: string } | null }): Promise<Settled | null> {
  const [intent, setup] = [idOf(at.payment_intent), idOf(at.setup_intent)];
  const p = intent ? await intentFacts(s, account, intent) : setup ? await setupFacts(s, account, setup) : null;
  if (p) await rpc(DOORS[door].settle, { p_id: id, p_account: account, p });
  return p?.state ?? null;
}

export async function tryFailed(door: Door, account: string, id: string, why: Why, bank: boolean): Promise<string> {
  const code = why?.decline_code ?? why?.code;
  const words = bank ? bankWords(why) : declineWords(code);
  await rpc(DOORS[door].fail, { p_id: id, p_account: account, p_failure: words, p_hard: bank ? neverAgainBank(why) : neverAgain(code, why?.advice_code) });
  return words;
}

/** A bank said no to a payment we have, or took it back. False when it isn't a bank payment of ours, such as one by card. */
export async function bankEnd(account: string, intent: string, state: "failed" | "returned" | "inquiry", why: Why): Promise<boolean> {
  return (await rpc<string>("bank_end", { p_account: account, p_intent: intent, p_state: state, p_failure: bankWords(why, state === "returned"), p_hard: neverAgainBank(why) })) !== "none";
}

/** Reads how much of a payment has been given back by now. */
export async function looks(s: Stripe, account: string, intent: string): Promise<void> {
  const p = await intentFacts(s, account, intent);
  if (p) await rpc("payment_changed", { p_account: account, p_intent: intent, p_refunded: p.refunded });
}

// Charging the saved method ----------------------------------------------------------------------------------------------

/** How far back a payment can be that a restored backup doesn't know: longer than any backup is kept. */
const LOOK_BACK = 60 * 86_400;
const moved = (pi: Stripe.PaymentIntent) => pi.status === "succeeded" || pi.status === "processing";

/** Asks Stripe what it has before anything is charged: this charge, when we may have missed the answer, and payments for us
 *  that aren't written down here, as after a backup was put back. Null when it's fine to charge. */
async function lookFirst(s: Stripe, c: Wire): Promise<BillAnswer | null> {
  if (!c.customer) return null;
  const door = doorOf(c), others: Stripe.PaymentIntent[] = [];
  for await (const pi of s.paymentIntents.list({ customer: c.customer, limit: 100, ...(c.again ? {} : { created: { gte: Math.floor(Date.now() / 1000) - LOOK_BACK } }) }, on(c.account))) {
    if (pi.metadata[door] === c.id) {
      if (moved(pi)) return { state: (await settleTry(s, door, c.account, c.id, { payment_intent: pi.id, setup_intent: null })) ?? "pending" };
      return { state: "declined", error: await tryFailed(door, c.account, c.id, pi.last_payment_error, c.way === "bank") };
    }
    if (moved(pi) && (pi.metadata.collection || pi.metadata.sale)) others.push(pi);
  }
  if (!others.length) return null;
  const unknown = new Set(await rpc<string[]>("intents_unknown", { p_account: c.account, p_intents: others.map((pi) => pi.id) }));
  const lost = others.filter((pi) => unknown.has(pi.id)).reverse();
  if (!lost.length) return null;
  let state: Settled | "open" = "open";
  const facts = [];
  for (const pi of lost) {
    const p = await intentFacts(s, c.account, pi.id);
    if (p) facts.push({ p, same: pi.description === c.about && p.amount === c.amount && p.currency.toUpperCase() === c.currency && !p.refunded });
  }
  // The same invoices for the same money, and not given back: this is that payment. Anything else is written down, and the
  // agency decides about what was going to be charged.
  for (const { p } of facts.sort((x, y) => Number(y.same) - Number(x.same))) {
    if (state === "open" && facts[0]!.same) {
      await rpc(DOORS[door].settle, { p_id: c.id, p_account: c.account, p });
      state = p.state;
    } else await rpc("payment_found", { p_door: door, p_id: c.id, p_account: c.account, p });
  }
  return { state };
}

/** The client, or what they saved, was deleted in the agency's Stripe account. */
export const missing = (e: unknown): e is Stripe.errors.StripeInvalidRequestError => e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing" && /customer|payment_?method/i.test(`${e.param} ${e.message}`);

async function chargeSaved(s: Stripe, c: Wire): Promise<BillAnswer> {
  if (!c.customer || !c.method) {
    await close(c);
    return { state: "open" };
  }
  const before = await lookFirst(s, c).catch((e) => {
    // The client isn't at Stripe any more. Charging says so in the words we know.
    if (missing(e)) return null;
    throw e;
  });
  if (before) return before;
  if (c.look) {
    await close(c);
    return { state: "open" };
  }
  try {
    const pi = await s.paymentIntents.create(
      { amount: c.amount, currency: c.currency.toLowerCase(), customer: c.customer, payment_method: c.method, ...savedMethods(c.way), confirm: true, off_session: true, description: c.about, ...receiptTo(c.email), metadata: meta(c) },
      // The try's own key: if our server stops halfway and asks again, Stripe gives the same charge.
      { ...on(c.account), idempotencyKey: keyOf(c) },
    );
    return { state: (await settleTry(s, doorOf(c), c.account, c.id, { payment_intent: pi.id, setup_intent: null })) ?? "pending" };
  } catch (e) {
    // A card Stripe no longer has is like a closed one.
    const gone = missing(e) || (c.way === "bank" && e instanceof Stripe.errors.StripeInvalidRequestError && /mandate/i.test(`${e.code} ${e.message}`));
    // Anything else leaves the try open, and the next run asks Stripe what became of it.
    if (!(e instanceof Stripe.errors.StripeCardError) && !gone) throw e;
    return { state: "declined", error: await tryFailed(doorOf(c), c.account, c.id, e as Stripe.errors.StripeError, c.way === "bank") };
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
/** Stripe didn't answer or asked us to slow down. The next run tries again, and nobody has to do anything. */
const passing = (e: unknown) => e instanceof Stripe.errors.StripeConnectionError || e instanceof Stripe.errors.StripeAPIError || e instanceof Stripe.errors.StripeRateLimitError;

/** The job. Safe to run at any time, twice at once, or after being stopped anywhere: the database hands out the work. */
export async function runBilling(s: Stripe, now = new Date()): Promise<{ invoiced: number; paid: number; processing: number; declined: number; waiting: number; errors: number }> {
  const sum = { invoiced: 0, paid: 0, processing: 0, declined: 0, waiting: 0, errors: 0 };
  const p_now = now.toISOString();
  // One step that fails doesn't keep the next ones from running: making invoices, charging and asking about banks are apart.
  const step = async (name: string, what: () => Promise<void>) => {
    try {
      await what();
    } catch (e) {
      sum.errors++;
      console.error("Billing", name, e instanceof Error ? e.message : e);
    }
  };
  await step("cards", async () => void (await rpc("cards_moved", {})));
  for (const tick of ["billing_tick", "sale_tick"]) await step(tick, async () => { for (let n = -1; n !== 0; sum.invoiced += n) n = await rpc<number>(tick, { p_now }); });
  const work = (next: string) => async () => {
    for (;;) {
      const c = await rpc<Wire | null>(next, { p_now });
      if (!c) return;
      const said = (p_problem: string | null) => rpc("try_trouble", { p_door: doorOf(c), p_id: c.id, p_problem });
      try {
        const { state } = await collect(s, c);
        sum[state === "paid" || state === "processing" || state === "declined" ? state : "waiting"]++;
        if (c.again) await said(null);
      } catch (e) {
        sum.errors++;
        const why = e instanceof Error ? e.message : String(e);
        console.error("Billing", c.id, why);
        if (!passing(e)) await said(why);
      }
    }
  };
  for (const next of ["collect_next", "sale_next"]) await Promise.all(Array.from({ length: AT_ONCE }, () => step(next, work(next))));
  await step("bank payments", () => bankNews(s, p_now, sum));
  await step("refunds", () => refundNews(s));
  return sum;
}

/** Bank payments that should have been confirmed by now, in case Stripe's message about one never arrived. */
async function bankNews(s: Stripe, p_now: string, sum: { paid: number; declined: number; errors: number }): Promise<void> {
  for (;;) {
    const y = await rpc<{ account: string; intent: string; collection: string | null; sale: string | null; attempt: string | null } | null>("bank_next", { p_now });
    if (!y) return;
    try {
      const p = await intentFacts(s, y.account, y.intent);
      if (p?.state === "processing") continue;
      if (!p) {
        const pi = await s.paymentIntents.retrieve(y.intent, {}, on(y.account));
        if (await bankEnd(y.account, y.intent, "failed", pi.last_payment_error)) sum.declined++;
      } else {
        if (y.collection) await rpc("collect_settle", { p_id: y.collection, p_account: y.account, p });
        else if (y.sale) await rpc("sale_settle", { p_id: y.sale, p_account: y.account, p });
        else if (y.attempt) await rpc("pay_settle", { p_attempt: y.attempt, p_account: y.account, p });
        sum.paid++;
      }
    } catch (e) {
      sum.errors++;
      console.error("Bank payment", y.intent, e instanceof Error ? e.message : e);
    }
  }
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

/** The agency marked the work of one payment complete, or pressed "Try again" on one of its own invoices. Null when there's nothing we may charge. */
export async function chargeSale(s: Stripe, token: string, id: string, part: number | null): Promise<BillAnswer> {
  const ask = () => (part ? asUser(token, "sale_complete", { p_id: id, p_part: part }) : asUser(token, "sale_retry", { p_id: id }));
  try {
    await ask();
  } catch (e) {
    if (!(e instanceof Refused) || !/payment is in progress/.test(e.message)) throw e;
    const now = await freePage(s, token, "sale", id);
    if (now.state !== "open") return now;
    await ask();
  }
  const c = await rpc<Wire | null>("sale_next", { p_sale: id });
  return c ? collect(s, c) : { state: "open" };
}

// The client's page: their billing, or one invoice ------------------------------------------------------------------------------------------------

async function lookPage(s: Stripe, c: Wire): Promise<{ state: Settled | "pending" | "closed" | "open"; url?: string | null }> {
  // Its page was never opened, so nobody can have paid on it.
  if (!c.session) return { state: "open" };
  const cs = await s.checkout.sessions.retrieve(c.session, {}, on(c.account));
  if (cs.status === "complete") {
    const how = await settleTry(s, doorOf(c), c.account, c.id, cs);
    if (!how && (await refusedLater(s, c.account, cs))) {
      await close(c);
      return { state: "closed" };
    }
    return { state: how ?? "pending" };
  }
  if (cs.status === "expired") {
    await close(c);
    return { state: "closed" };
  }
  return { state: "open", url: cs.url };
}
/** A bank refused what its page had taken, before we could write it down. */
export async function refusedLater(s: Stripe, account: string, cs: Stripe.Checkout.Session): Promise<boolean> {
  const intent = idOf(cs.payment_intent);
  if (!intent) return false;
  const pi = await s.paymentIntents.retrieve(intent, {}, on(account));
  return pi.status === "requires_payment_method" || pi.status === "canceled";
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
  await close(c);
}

/** How the last try that went through stands. Stripe's message often settles it before the page asks, and a bank can still be working on it. */
async function lastState(door: Door, token: string): Promise<Settled> {
  const [owner] = await table<{ id: string }[]>(`${door === "sale" ? "sales?select=id" : "billing?select=id:company_id"}&token=eq.${encodeURIComponent(token)}`);
  if (!owner) return "paid";
  const [t] = await table<{ state: string }[]>(`${door === "sale" ? "sale_tries?sale_id" : "collections?company_id"}=eq.${owner.id}&state=in.(processing,done)&select=state&order=created_at.desc&limit=1`);
  return t?.state === "processing" ? "processing" : "paid";
}

/** After Stripe sends the client back. */
export async function billCheck(s: Stripe, door: Door, token: string): Promise<BillAnswer> {
  const c = await rpc<Wire | null>(DOORS[door].look, { p_token: token });
  // Nothing open: it's settled, or there was nothing. The page reads the invoices again and shows which.
  if (!c) return { state: await lastState(door, token) };
  if (c.how === "saved") return { state: "pending" };
  const now = await lookPage(s, c);
  return { state: now.state === "closed" ? "open" : now.state };
}

/** A new card or bank account on Stripe's own page. It pays what's owed, if anything, and is charged from now on. */
export async function billStart(s: Stripe, door: Door, p: { token: string; statement: string; way: string; early?: boolean; ip: string | null; browser: string | null; back: string }): Promise<BillAnswer> {
  for (let i = 0; i < 3; i++) {
    const c = await rpc<Wire | { state: "busy" }>(DOORS[door].start, { p_token: p.token, p_statement: p.statement, p_way: p.way, p_ip: p.ip, p_browser: p.browser, ...(door === "sale" ? { p_early: p.early ?? false } : {}) });
    if (c.state === "busy") return { state: "pending" };
    const now = await lookPage(s, c);
    if (now.state === "paid" || now.state === "processing" || now.state === "pending") return { state: now.state };
    if (now.state === "closed") continue;
    if (c.state === "stale") {
      await endPage(s, c);
      continue;
    }
    if (now.url) return { state: "go", url: now.url };
    // They may have paid this already, and a backup that was put back doesn't know. The page then reads what is owed again.
    if (c.amount) {
      const before = await lookFirst(s, c).catch((e) => {
        if (missing(e)) return null;
        throw e;
      });
      if (before) return { state: before.state === "declined" ? "open" : (before.state as "paid" | "processing" | "pending" | "open") };
    }
    const common = {
      ...pageMethods(c.way),
      // Saving a method always makes a customer. Paying makes one only when asked.
      ...(c.customer ? { customer: c.customer } : { ...(c.amount && c.keep !== false ? { customer_creation: "always" as const } : {}), ...(c.email ? { customer_email: c.email } : {}) }),
      metadata: meta(c),
      success_url: `${p.back}?returned=1`,
      cancel_url: p.back,
    };
    let cs: Stripe.Checkout.Session;
    try {
      cs = await s.checkout.sessions.create(
        c.amount === 0
          ? { mode: "setup", ...common, setup_intent_data: { metadata: meta(c), description: c.way === "bank" ? "New bank account" : "New card" } }
          : {
              mode: "payment",
              ...common,
              line_items: [{ quantity: 1, price_data: { currency: c.currency.toLowerCase(), unit_amount: c.amount, product_data: { name: c.about } } }],
              payment_intent_data: { metadata: meta(c), description: c.about, ...(c.keep !== false ? { setup_future_usage: "off_session" as const } : {}), ...receiptTo(c.email) },
            },
        { ...on(c.account), idempotencyKey: keyOf(c) },
      );
    } catch (e) {
      // Without the client that was deleted there. A new try has a new key, so Stripe doesn't repeat its answer.
      if (!c.customer || !missing(e)) throw e;
      await rpc("try_forget", { p_door: door, p_id: c.id });
      continue;
    }
    await rpc(DOORS[door].session, { p_id: c.id, p_session: cs.id });
    return { state: "go", url: cs.url! };
  }
  throw new Error("The payment page couldn't be opened");
}

/** The owner records, cancels or completes an invoice while the client has a payment page open. The page is closed at Stripe
 *  first. "open": go ahead. Anything else: the client has just paid on it, or we are charging them this moment. */
export async function freePage(s: Stripe, token: string, door: Door, owner: string): Promise<BillAnswer> {
  const [row] = await table<{ workspace_id: string }[]>(`${door === "sale" ? "sales?id" : "billing?company_id"}=eq.${owner}&select=workspace_id`);
  if (!row || !(await asUser<boolean>(token, "is_admin", { ws: row.workspace_id }))) throw new Refused("Only an owner or admin can change billing");
  const t = door === "sale" ? "sale_tries?sale_id" : "collections?company_id";
  const openTry = async () => (await table<{ how: string; created_at: string; session_id: string | null }[]>(`${t}=eq.${owner}&state=eq.open&select=how,created_at,session_id`))[0];
  const try_ = await openTry();
  if (!try_) return { state: "open" };
  // A page that is being opened right now has no address at Stripe yet to close.
  if (try_.how !== "page" || (!try_.session_id && Date.now() - Date.parse(try_.created_at) < 60_000)) return { state: "pending" };
  const [{ token: link }] = (await table<{ token: string }[]>(`${door === "sale" ? "sales?id" : "billing?company_id"}=eq.${owner}&select=token`)) as [{ token: string }];
  const c = await rpc<Wire | null>(DOORS[door].look, { p_token: link });
  if (!c) return { state: "open" };
  const now = await lookPage(s, c);
  if (now.state === "open") await endPage(s, c);
  else if (now.state !== "closed") return { state: now.state };
  return { state: (await openTry()) ? "pending" : "open" };
}

// Refunds ------------------------------------------------------------------------------------------------------------------

type Refund = { id: string; account: string; intent: string; amount: number; state: "open" | "done" | "failed"; failure: string | null };

/** What became of a refund whose answer got lost. Stripe's own list says, as its memory for keys is short. One it never made
 *  is ended, and the amount is free again: whoever asked for it was told it didn't work, and may have sent another. */
async function refundLook(s: Stripe, r: Refund): Promise<boolean> {
  let made: Stripe.Refund | null = null;
  for await (const x of s.refunds.list({ payment_intent: r.intent, limit: 100 }, on(r.account))) if (x.metadata?.refund === r.id) made = x;
  const ok = made !== null && made.status !== "failed" && made.status !== "canceled";
  await looks(s, r.account, r.intent);
  await rpc("refund_end", { p_id: r.id, p_failure: ok ? null : made ? "Refund failed at the bank" : "Refund not completed" });
  return ok;
}
async function refundNews(s: Stripe): Promise<void> {
  for (;;) {
    const r = await rpc<Refund | null>("refund_next", {});
    if (!r) return;
    try {
      await refundLook(s, r);
    } catch (e) {
      console.error("Refund", r.id, e instanceof Error ? e.message : e);
    }
  }
}

export async function refund(s: Stripe, token: string, p: { id: string; payment: string; amount: number }): Promise<{ state: "done" }> {
  // An earlier one of this payment may have gone through without us hearing it. The same amount again is most likely that one.
  const [y] = await table<{ workspace_id: string }[]>(`payments?id=eq.${p.payment}&select=workspace_id`);
  if (y && (await asUser<boolean>(token, "is_admin", { ws: y.workspace_id })))
    for (const { id, created_at } of await table<{ id: string; created_at: string }[]>(`refunds?payment_id=eq.${p.payment}&id=neq.${p.id}&state=eq.open&select=id,created_at`)) {
      const r = await rpc<Refund>("refund_wire", { p_id: id });
      let found = false;
      for await (const x of s.refunds.list({ payment_intent: r.intent, limit: 100 }, on(r.account))) found ||= x.metadata?.refund === id;
      // Not there yet and just asked for: it may still be on its way, and keeps its amount.
      if (!found && Date.now() - Date.parse(created_at) < 600_000) continue;
      if ((await refundLook(s, r)) && r.amount === p.amount) return { state: "done" };
    }
  await asUser(token, "refund_start", { p_id: p.id, p_payment: p.payment, p_amount: p.amount });
  const r = await rpc<Refund>("refund_wire", { p_id: p.id });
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
