import "server-only";
import Stripe from "stripe";
import { canTakePayments, noPayments } from "@/lib/countries";
import { bankWords, declineWords } from "@/lib/declines";
import { bankEnd, closeTry, type Door, looks, missing, refusedLater, settleTry, tryFailed } from "./billing";
import { Refused, rpc, table } from "./db";
import { receiptTo } from "./mailConfig";
import { idOf, intentFacts, on, pageMethods, savedMethods, setupFacts } from "./facts";

// Paying a signed quote on the agency's own Stripe account, and their connection to it (docs/logic.md, section 4).
// Adapted from Omniscient's lib/books/connect.ts. The database decides who owes what and what a payment changes
// (db/003_payments.sql). This file only talks to Stripe, and never marks anything paid without asking Stripe first.

/** An agreed payment, as pay_wire gives it. */
type Wire = {
  state: "open" | "stale";
  id: string;
  account: string;
  mode: "payment" | "setup" | "card" | "none";
  due: number;
  month: number;
  /** Something is charged later: monthly services, or the rest of a payment plan. */
  keep: boolean;
  currency: string;
  session: string | null;
  email: string | null;
  number: number;
  title: string;
  agency: string;
  /** What they chose on our page, or what they saved. */
  way: "card" | "bank";
  customer: string | null;
  method: string | null;
};
type Attempt = Wire | { state: "done" | "none" };
/** processing: the client has paid and their bank has to confirm it, which takes days. pending: Stripe hasn't told us yet. */
export type PayAnswer = { state: "paid" | "processing" | "pending" | "open" } | { state: "go"; url: string } | { state: "declined"; error: string };

// Asking Stripe what happened ------------------------------------------------------------------------------------------

type Settled = "paid" | "processing";
/** Writes down a payment Stripe confirms, or one a bank is working on. The database ignores what it already has. */
async function settleIntent(s: Stripe, account: string, attempt: string, intent: string): Promise<Settled | null> {
  const p = await intentFacts(s, account, intent);
  if (p) await rpc("pay_settle", { p_attempt: attempt, p_account: account, p });
  return p?.state ?? null;
}

/** The same for a card or bank account that was only saved. */
async function settleSetup(s: Stripe, account: string, attempt: string, setup: string): Promise<Settled | null> {
  const p = await setupFacts(s, account, setup);
  if (p) await rpc("pay_settle", { p_attempt: attempt, p_account: account, p });
  return p?.state ?? null;
}

async function settleSession(s: Stripe, account: string, attempt: string, cs: Stripe.Checkout.Session): Promise<Settled | null> {
  const [intent, setup] = [idOf(cs.payment_intent), idOf(cs.setup_intent)];
  return intent ? settleIntent(s, account, attempt, intent) : setup ? settleSetup(s, account, attempt, setup) : null;
}

/** A charge to what they saved, if our server stopped before writing down how it went. */
async function lookSaved(s: Stripe, a: Wire): Promise<{ state: Settled | "pending" | "open" }> {
  const { data } = await s.paymentIntents.list({ customer: a.customer!, limit: 20 }, on(a.account)).catch((e) => {
    // A client who was deleted there has nothing to find.
    if (missing(e)) return { data: [] };
    throw e;
  });
  const pi = data.find((x) => x.metadata.attempt === a.id);
  if (pi?.status !== "succeeded" && pi?.status !== "processing") return { state: "open" };
  return { state: (await settleIntent(s, a.account, a.id, pi.id)) ?? "pending" };
}

/** Where an open attempt stands at Stripe. An expired page closes it, so a new one can start. */
async function look(s: Stripe, a: Wire): Promise<{ state: Settled | "pending" | "closed" | "open"; url?: string | null }> {
  if (a.mode === "card") return lookSaved(s, a);
  if (!a.session) return { state: "open" };
  const cs = await s.checkout.sessions.retrieve(a.session, {}, on(a.account));
  const how = cs.status === "complete" ? await settleSession(s, a.account, a.id, cs) : null;
  if (how) return { state: how };
  if (cs.status === "complete" && !(await refusedLater(s, a.account, cs))) return { state: "pending" };
  if (cs.status !== "open") {
    await rpc("pay_close", { p_attempt: a.id, p_failure: null });
    return { state: "closed" };
  }
  return { state: "open", url: cs.url };
}

/** A quote that is already settled, such as by Stripe's message, which often comes first. A bank can still be working on it. */
async function paidState(token: string): Promise<Settled> {
  const [y] = await table<{ state: string }[]>(`payments?select=state,quotes!payments_quote_id_fkey!inner(token)&quotes.token=eq.${encodeURIComponent(token)}&order=created_at.desc&limit=1`);
  return y?.state === "processing" ? "processing" : "paid";
}

/** For the page after Stripe sends the client back: paid, still being confirmed, or not finished. */
export async function payCheck(s: Stripe, token: string): Promise<PayAnswer> {
  const a = await rpc<Attempt | null>("pay_open", { p_token: token });
  if (!a || a.state === "none") return { state: "open" };
  if (a.state === "done") return { state: await paidState(token) };
  const now = await look(s, a as Wire);
  return { state: now.state === "closed" ? "open" : now.state };
}

// Paying ----------------------------------------------------------------------------------------------------------------

/** Stripe's own payment page on the agency's account. Card numbers never reach our server. */
async function openPage(s: Stripe, a: Wire, back: string): Promise<string> {
  const meta = { attempt: a.id };
  const name = `Quote ${a.number}: ${a.title}`.slice(0, 250);
  const common = {
    ...pageMethods(a.way),
    ...(a.customer ? { customer: a.customer } : { customer_creation: "always" as const, ...(a.email ? { customer_email: a.email } : {}) }),
    metadata: meta,
    success_url: `${back}?returned=1`,
    cancel_url: back,
  };
  const cs = await s.checkout.sessions.create(
    a.mode === "setup"
      ? { mode: "setup", ...common, setup_intent_data: { metadata: meta, description: name } }
      : {
          mode: "payment",
          ...common,
          line_items: [{ quantity: 1, price_data: { currency: a.currency.toLowerCase(), unit_amount: a.due, product_data: { name } } }],
          // The card or bank account is kept only when there's a charge to come.
          payment_intent_data: { metadata: meta, description: name, ...receiptTo(a.email), ...(a.keep ? { setup_future_usage: "off_session" as const } : {}) },
        },
    // The attempt's own key: asking twice, or in two tabs, gives the same page.
    { ...on(a.account), idempotencyKey: `pay-${a.id}` },
  );
  await rpc("pay_session", { p_attempt: a.id, p_session: cs.id });
  return cs.url!;
}

/** Charges what they already pay with. Anything the bank wants to ask goes through Stripe's page instead. */
async function chargeSaved(s: Stripe, a: Wire): Promise<PayAnswer> {
  try {
    const pi = await s.paymentIntents.create(
      { amount: a.due, currency: a.currency.toLowerCase(), customer: a.customer!, payment_method: a.method!, ...savedMethods(a.way), confirm: true, ...(a.way === "bank" ? { off_session: true } : { error_on_requires_action: true }), description: `Quote ${a.number}: ${a.title}`.slice(0, 250), ...receiptTo(a.email), metadata: { attempt: a.id } },
      { ...on(a.account), idempotencyKey: `pay-${a.id}` },
    );
    return { state: (await settleIntent(s, a.account, a.id, pi.id)) ?? "pending" };
  } catch (e) {
    // What they saved isn't at Stripe any more. It isn't offered again, and the page asks for a new one.
    if (missing(e)) {
      await rpc("try_forget", { p_door: "attempt", p_id: a.id });
      return { state: "declined", error: "Saved payment method no longer available" };
    }
    const refused = e instanceof Stripe.errors.StripeCardError || (a.way === "bank" && e instanceof Stripe.errors.StripeInvalidRequestError && /mandate/i.test(`${e.code} ${e.message}`));
    if (!refused) throw e;
    const error = a.way === "bank" ? bankWords(e) : declineWords(e.decline_code ?? e.code);
    await rpc("pay_close", { p_attempt: a.id, p_failure: error });
    return { state: "declined", error };
  }
}

/** The client agreed to `statement` and pressed Pay. */
export async function payStart(s: Stripe, p: { token: string; statement: string; way: string; ip: string | null; browser: string | null; back: string }): Promise<PayAnswer> {
  // Twice at most: an old payment page is closed, then a new one opens.
  for (let i = 0; i < 3; i++) {
    const a = await rpc<Attempt>("pay_start", { p_token: p.token, p_statement: p.statement, p_way: p.way, p_ip: p.ip, p_browser: p.browser });
    if (a.state === "done" || a.state === "none") return { state: await paidState(p.token) };
    const w = a as Wire;
    const now = await look(s, w);
    if (now.state === "paid" || now.state === "processing" || now.state === "pending") return { state: now.state };
    if (now.state === "closed") continue;
    if (w.state === "stale") {
      // It can be paid in the moment before this. Then Stripe refuses to end it, and the next look settles it.
      if (w.session) await s.checkout.sessions.expire(w.session, {}, on(w.account)).catch(() => {});
      else await rpc("pay_close", { p_attempt: w.id, p_failure: null });
      continue;
    }
    if (w.mode === "card") return chargeSaved(s, w);
    if (now.url) return { state: "go", url: now.url };
    try {
      return { state: "go", url: await openPage(s, w, p.back) };
    } catch (e) {
      // The client was deleted in the agency's Stripe account. The next page starts without them.
      if (!w.customer || !missing(e)) throw e;
      await rpc("try_forget", { p_door: "attempt", p_id: w.id });
    }
  }
  throw new Error("The payment page couldn't be opened");
}

// The agency's account -------------------------------------------------------------------------------------------------

type Account = { workspace_id: string; account_id: string; charges_enabled: boolean; details_submitted: boolean; country: string | null };
const accountOf = async (by: string) => (await table<Account[]>(`stripe_accounts?${by}&select=workspace_id,account_id,charges_enabled,details_submitted,country`))[0] ?? null;

const BANK = "us_bank_account_ach_payments";
/** Reads from Stripe whether the agency can take payments yet, and from bank accounts. */
export async function refreshAccount(s: Stripe, ws: string): Promise<void> {
  const have = await accountOf(`workspace_id=eq.${ws}`);
  if (!have) return;
  const acct = await s.accounts.retrieve(have.account_id);
  let bank: string = acct.capabilities?.[BANK] ?? "off";
  // Stripe usually switches it on by itself for a US account. When it hasn't, we ask once they can take payments.
  if (bank === "off" && acct.charges_enabled && acct.country === "US") {
    const asked = await s.accounts.updateCapability(have.account_id, BANK, { requested: true }).catch((e) => console.error("Bank payments not switched on", have.account_id, e instanceof Error ? e.message : e));
    if (asked) bank = asked.status;
  }
  if (!["active", "pending", "inactive"].includes(bank)) bank = "off";
  await table(`stripe_accounts?workspace_id=eq.${ws}`, { method: "PATCH", body: { charges_enabled: Boolean(acct.charges_enabled), details_submitted: Boolean(acct.details_submitted), bank, updated_at: new Date().toISOString() } });
}

/** The account they had before they cut the connection, when Stripe still lets us in. What clients saved there keeps working. */
async function sameAgain(s: Stripe, ws: string): Promise<Account | null> {
  const [before] = await table<{ account_id: string; country: string | null }[]>(`stripe_before?workspace_id=eq.${ws}&select=account_id,country`);
  if (!before || !(await s.accounts.retrieve(before.account_id).catch(() => null))) return null;
  await table("stripe_accounts", { method: "POST", body: { workspace_id: ws, ...before }, prefer: "resolution=ignore-duplicates" });
  await refreshAccount(s, ws);
  return accountOf(`workspace_id=eq.${ws}`);
}

/** Stripe's own set-up page for the agency's account, making the account the first time. */
export async function connectLink(s: Stripe, ws: string, back: string): Promise<string> {
  const [{ country } = { country: null }] = await table<{ country: string | null }[]>(`workspaces?id=eq.${ws}&select=country`);
  let have: Account | null = (await accountOf(`workspace_id=eq.${ws}`)) ?? (await sameAgain(s, ws));
  // An account's country can't change at Stripe, so a corrected one gets a new account while the old one is still empty.
  if (!have || (have.country !== country && !have.details_submitted)) {
    // Without a country, Stripe would quietly use ours.
    if (!country) throw new Refused("Country required");
    if (!canTakePayments(country)) throw new Refused(noPayments(country));
    // A full Stripe account of their own: they pay Stripe's fees, Stripe carries the risk and checks who they are.
    const made = await s.accounts.create({ controller: { fees: { payer: "account" }, losses: { payments: "stripe" }, requirement_collection: "stripe", stripe_dashboard: { type: "full" } }, country, metadata: { workspace_id: ws } });
    // Pressed twice, the first one saved is kept.
    if (have) await table(`stripe_accounts?workspace_id=eq.${ws}&account_id=eq.${have.account_id}`, { method: "PATCH", body: { account_id: made.id, country } });
    else await table("stripe_accounts", { method: "POST", body: { workspace_id: ws, account_id: made.id, country }, prefer: "resolution=ignore-duplicates" });
    have = (await accountOf(`workspace_id=eq.${ws}`))!;
  }
  return (await s.accountLinks.create({ account: have.account_id, type: "account_onboarding", refresh_url: back, return_url: back })).url;
}

// What Stripe tells us ----------------------------------------------------------------------------------------------------

/** The same news about a bank payment. Only a question from the bank changes nothing. */
const bankDispute = (account: string, intent: string, d: Stripe.Dispute) => bankEnd(account, intent, /^(warning|won)/.test(d.status) ? "inquiry" : "returned", { code: d.reason });

/** A monthly charge or an invoice of the agency's own, and which one. */
const tryOf = (m: Stripe.Metadata | null | undefined): [Door, string] | null => (m?.collection ? ["collection", m.collection] : m?.sale ? ["sale", m.sale] : null);

/** Handles one message. Each can come twice or late, so each reads the truth from Stripe or only ever moves forward. */
export async function handleEvent(s: Stripe, e: Stripe.Event): Promise<void> {
  if (!e.account) return;
  // Agencies' other payments come here too. Ours carry an attempt (a signed quote), a collection (monthly invoices) or a sale (an invoice they wrote).
  switch (e.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const cs = e.data.object;
      if (cs.metadata?.attempt) await settleSession(s, e.account, cs.metadata.attempt, cs);
      const t = tryOf(cs.metadata);
      if (t) await settleTry(s, t[0], e.account, t[1], cs);
      return;
    }
    case "checkout.session.expired": {
      if (e.data.object.metadata?.attempt) await rpc("pay_close", { p_attempt: e.data.object.metadata.attempt, p_failure: null });
      const t = tryOf(e.data.object.metadata);
      if (t) await closeTry(...t);
      return;
    }
    case "payment_intent.succeeded": {
      if (e.data.object.metadata?.attempt) await settleIntent(s, e.account, e.data.object.metadata.attempt, e.data.object.id);
      const t = tryOf(e.data.object.metadata);
      if (t) await settleTry(s, t[0], e.account, t[1], { payment_intent: e.data.object.id, setup_intent: null });
      return;
    }
    case "payment_intent.payment_failed": {
      const pi = e.data.object;
      const why = pi.last_payment_error;
      const t = tryOf(pi.metadata);
      if (!pi.metadata?.attempt && !t) return;
      // Days after the client paid, or right away.
      if (await bankEnd(e.account, pi.id, "failed", why)) return;
      const bank = why?.payment_method?.type === "us_bank_account";
      if (pi.metadata.attempt) await rpc("pay_failed", { p_attempt: pi.metadata.attempt, p_account: e.account, p_failure: bank ? bankWords(why) : declineWords(why?.decline_code ?? why?.code) });
      if (t) await tryFailed(t[0], e.account, t[1], why, bank);
      return;
    }
    // These can come late or out of order, so Stripe is asked how much has been given back by now.
    case "charge.refunded":
    case "refund.failed": {
      const intent = idOf(e.data.object.payment_intent);
      if (intent) await looks(s, e.account, intent);
      if (e.type === "refund.failed" && e.data.object.metadata?.refund) await rpc("refund_end", { p_id: e.data.object.metadata.refund, p_failure: "Refund failed at the bank" });
      return;
    }
    case "charge.dispute.created": {
      const intent = idOf(e.data.object.payment_intent);
      // A bank's decision is final: the money is back with the client. A card's can still be argued.
      if (intent && !(await bankDispute(e.account, intent, e.data.object))) await rpc("payment_changed", { p_account: e.account, p_intent: intent, p_refunded: null, p_dispute: "open" });
      return;
    }
    // Lost is the bank siding with the client. Won, or a warning that came to nothing, gives the money back to the agency.
    case "charge.dispute.closed": {
      const intent = idOf(e.data.object.payment_intent);
      if (intent && !(await bankDispute(e.account, intent, e.data.object))) await rpc("payment_changed", { p_account: e.account, p_intent: intent, p_refunded: null, p_dispute: e.data.object.status === "lost" ? "lost" : "won" });
      return;
    }
    case "capability.updated":
    case "account.updated": {
      const have = await accountOf(`account_id=eq.${encodeURIComponent(e.account)}`);
      if (have) await refreshAccount(s, have.workspace_id);
      return;
    }
    case "account.application.deauthorized": {
      // They cut the connection at Stripe. Connecting again tries this account first.
      const have = await accountOf(`account_id=eq.${encodeURIComponent(e.account)}`);
      if (!have) return;
      await table("stripe_before?on_conflict=workspace_id", { method: "POST", body: { workspace_id: have.workspace_id, account_id: have.account_id, country: have.country, at: new Date().toISOString() }, prefer: "resolution=merge-duplicates" });
      await table(`stripe_accounts?account_id=eq.${encodeURIComponent(e.account)}`, { method: "DELETE" });
      return;
    }
  }
}
