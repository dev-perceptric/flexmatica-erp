import "server-only";
import type Stripe from "stripe";
import { NAMES, type Provider } from "@/lib/composio";
import { formatMoney } from "@/lib/books/money";
import { kindOf, ledger, reasonOf, type Bill, type Options, type Pick, type Seat, type Setup } from "@/lib/ledger";
import { Refused, rpc, table } from "./db";
import { idOf, on } from "./facts";

// Keeps the agency's QuickBooks or Xero up to date (docs/logic.md, section 29). db/029_books.sql lists what goes there and
// in what order. This file reads Stripe's payouts, sends one entry at a time, and writes down what came of it.

type Books = Setup & { workspace_id: string; provider: Provider; company_id: string | null; currency: string; start_on: string; active: boolean; stripe_from: string | null; stripe_at: string | null; checked_at: string | null };
type Wire = {
  id: string;
  kind: "invoice" | "void" | "payment" | "unpay" | "refund" | "refund_back" | "fee" | "payout" | "payout_back";
  again: boolean;
  day: string;
  amount: number;
  currency: string;
  number: string | null;
  byHand: boolean;
  mark: string;
  client: { id: string; name: string; remote: string | null; choosing: boolean; email: string | null } | null;
  invoice: (Bill & { remote: string | null }) | null;
  /** The entry this one follows, as the app calls it. */
  after: string | null;
  paidWith: string | null;
};

const mine = (ws: string) => `workspace_id=eq.${ws}`;
const seatOf = async (ws: string): Promise<Seat | null> => {
  const [c] = await table<{ provider: Provider; account: string; company_id: string | null; status: string }[]>(`accounting_connections?${mine(ws)}&select=provider,account,company_id,status`);
  return c?.status === "connected" ? { provider: c.provider, ws, account: c.account, company: c.company_id } : null;
};
const lapsed = (seat: Seat) => table(`accounting_connections?${mine(seat.ws)}&account=eq.${encodeURIComponent(seat.account)}`, { method: "PATCH", body: { status: "lapsed", choices: [] } });
const today = (ws: string) => rpc<string>("agency_today", { p_ws: ws });

// Setting up ---------------------------------------------------------------------------------------------------------------

/** Runs something for a person who is waiting for it, with an answer they can read. */
async function forOwner<T>(seat: Seat, what: () => Promise<T>): Promise<T> {
  try {
    return await what();
  } catch (e) {
    if (e instanceof Refused) throw e;
    const kind = kindOf(e);
    if (kind === "gone") {
      await lapsed(seat);
      throw new Refused(`The sign-in to ${NAMES[seat.provider]} has expired. Connect again.`);
    }
    if (kind === "no") throw new Refused(`${NAMES[seat.provider]}: ${reasonOf(e)}`);
    throw e;
  }
}
const seated = async (ws: string) => {
  const seat = await seatOf(ws);
  if (!seat) throw new Refused("Connect accounting first");
  return seat;
};

/** Everything the owner can choose from, and our tax rates to match. */
export async function bookOptions(ws: string): Promise<Options & { rates: number[] }> {
  const seat = await seated(ws);
  const [options, rates] = await Promise.all([forOwner(seat, () => ledger(seat).options()), rpc<number[]>("book_rates", { p_ws: ws })]);
  // Outside the United States QuickBooks wants a code for no tax as well.
  return { ...options, rates: seat.provider === "quickbooks" && options.country !== "US" ? [0, ...rates] : rates };
}

export async function saveBooks(ws: string, p: Record<string, unknown>): Promise<void> {
  const seat = await seated(ws);
  await forOwner(seat, async () => {
    const l = ledger(seat);
    const o = await l.options();
    // Only ids travel here. What they are is read from the books again.
    const from = (list: Pick[], id: unknown, what: string): Pick => {
      const found = list.find((x) => x.id === id);
      if (!found) throw new Refused(`${what} required`);
      return { id: found.id, name: found.name };
    };
    let income = from(o.income, p.income, seat.provider === "xero" ? "Income account" : "Item");
    const fees = from(o.fees, p.fees, "Fee account");
    const bank = from(o.banks, p.bank, "Bank account");
    const manual = from(o.banks, p.manual, "Account for manual payments");
    const taxes = Object.fromEntries(Object.entries((p.taxes ?? {}) as Record<string, unknown>).flatMap(([bp, id]) => (/^\d{1,5}$/.test(bp) && id ? [[bp, from(o.taxes, id, "Tax rate")]] : [])));
    // One they have already, or that a try before this one made, is used.
    const have = p.clearing === "new" ? o.banks.find((b) => b.name === "Stripe") : from(o.banks, p.clearing, "Stripe account");
    let clearing = have ? { id: have.id, name: have.name } : { id: "new", name: "Stripe" };
    const [agency] = await table<{ currency: string }[]>(`workspaces?id=eq.${ws}&select=currency`);
    if (o.currency !== agency!.currency) throw new Refused(`The books are in ${o.currency}, and this agency bills in ${agency!.currency}`);
    if (!have) clearing = await l.makeClearing(o.currency, ws.replaceAll("-", ""));
    if (income.id === "new") income = await l.makeItem();
    const opening = !have ? 0 : ((await l.balance(clearing, await today(ws), o.currency)) ?? 0);
    await rpc("books_save", { p_ws: ws, p: { currency: o.currency, country: o.country, start_on: p.start_on, income, fees, bank, manual, clearing, taxes, opening } });
  });
}

export const switchBooks = (ws: string, active: boolean) => table(`books?${mine(ws)}`, { method: "PATCH", body: { active } });

/** A person says which customer a client is, or that it's a new one. */
export async function pickClient(ws: string, company: unknown, remote: unknown): Promise<void> {
  const [row] = await table<{ choices: Pick[]; companies: { name: string } }[]>(`book_clients?${mine(ws)}&company_id=eq.${encodeURIComponent(String(company))}&select=choices,companies(name)`);
  if (!row) throw new Refused("There is nothing to choose for this client");
  const seat = await seated(ws);
  const picked = remote === "new" ? await forOwner(seat, () => ledger(seat).makeClient(seat.provider === "xero" ? `${row.companies.name} (new)` : row.companies.name, null)) : row.choices.find((c) => c.id === remote);
  if (!picked) throw new Refused("This customer is not available any more");
  await rpc("books_client", { p_ws: ws, p_company: company, p_remote: picked.id, p_name: picked.name });
}

// Stripe's payouts ---------------------------------------------------------------------------------------------------------

type Moved = { id: string; type: string; amount: number; fee: number; net: number; currency: string; created: number; source: unknown };
const intentOf = (m: Moved): string | null => {
  const s = m.source as { id?: string; payment_intent?: string | { id: string } | null } | string | null;
  if (m.type.startsWith("payout")) return typeof s === "string" ? s : (s?.id ?? null);
  return s && typeof s === "object" ? idOf(s.payment_intent) : null;
};
const DAY = 86_400_000;

/** Reads what moved on the agency's Stripe account since the last look, and which payment went out with which payout. */
async function stripeNews(s: Stripe, b: Books): Promise<void> {
  const [a] = await table<{ account_id: string }[]>(`stripe_accounts?${mine(b.workspace_id)}&select=account_id`);
  if (!a) return;
  const started = Date.now();
  const from = Date.parse(b.stripe_from ?? b.start_on);
  const since = (ms: number) => ({ created: { gte: Math.floor(ms / 1000) }, limit: 100 });
  const row = (m: Moved, payout: string | null) => ({ id: m.id, workspace_id: b.workspace_id, account_id: a.account_id, type: m.type, amount: m.amount, fee: m.fee, net: m.net, currency: m.currency.toUpperCase(), intent: intentOf(m), at: new Date(m.created * 1000).toISOString(), ...(payout ? { payout } : {}) });
  const keep = async (list: AsyncIterable<unknown>, payout: string | null) => {
    const rows: object[] = [];
    for await (const m of list) rows.push(row(m as Moved, payout));
    for (let i = 0; i < rows.length; i += 200) await table("stripe_moves?on_conflict=id", { method: "POST", body: rows.slice(i, i + 200), prefer: `resolution=${payout ? "merge" : "ignore"}-duplicates` });
  };
  await keep(s.balanceTransactions.list({ ...since(from), expand: ["data.source"] }, on(a.account_id)), null);
  const known = new Set((await table<{ id: string }[]>(`stripe_payouts?${mine(b.workspace_id)}&select=id&order=at.desc&limit=200`)).map((p) => p.id));
  const paid: Stripe.Payout[] = [];
  // A payout takes days to arrive, so older ones are looked at again.
  for await (const p of s.payouts.list(since(Math.max(from - 14 * DAY, Date.parse(b.start_on) - DAY)), on(a.account_id))) if (p.status === "paid" && !known.has(p.id)) paid.push(p);
  // The oldest first: one asked for by hand takes what was there before it.
  for (const p of paid.reverse()) {
    if (p.automatic) await keep(s.balanceTransactions.list({ payout: p.id, limit: 100, expand: ["data.source"] }, on(a.account_id)), p.id);
    await table("stripe_payouts?on_conflict=id", { method: "POST", body: { id: p.id, workspace_id: b.workspace_id, account_id: a.account_id, amount: p.amount, currency: p.currency.toUpperCase(), automatic: p.automatic, arrive_on: new Date(p.arrival_date * 1000).toISOString().slice(0, 10), at: new Date(p.created * 1000).toISOString() }, prefer: "resolution=ignore-duplicates" });
  }
  await table(`books?${mine(b.workspace_id)}`, { method: "PATCH", body: { stripe_at: new Date(started).toISOString(), stripe_from: new Date(Math.max(from, started - 3 * DAY)).toISOString() } });
}

// Sending ------------------------------------------------------------------------------------------------------------------

type Desk = ReturnType<typeof ledger>;

/** The client's customer in the books: known, found or made. Null: two fit, and a person picks. */
async function customer(l: Desk, ws: string, c: NonNullable<Wire["client"]>): Promise<string | null> {
  if (c.remote) return c.remote;
  if (c.choosing) return null;
  const found = await l.clients(c.name, c.email);
  if (found.length > 1) {
    await rpc("books_client", { p_ws: ws, p_company: c.id, p_remote: null, p_name: null, p_choices: found.slice(0, 20) });
    return null;
  }
  const one = found[0] ?? (await l.makeClient(c.name, c.email));
  await rpc("books_client", { p_ws: ws, p_company: c.id, p_remote: one.id, p_name: one.name });
  return one.id;
}

async function send(l: Desk, b: Books, w: Wire): Promise<void> {
  const sent = (remote: string, number: string | null = null, note: string | null = null) => rpc("books_sent", { p_id: w.id, p_remote: remote, p_number: number, p_note: note });
  /** The app works out tax its own way, and can end up with another total. */
  const differs = (total: number | null) => (total !== null && total !== w.amount ? `Total in ${NAMES[b.provider]}: ${formatMoney(total, w.currency)}` : null);
  const { day, amount, currency, mark, again } = w;
  const move = { day, amount, currency, mark };
  if (w.kind === "fee") {
    if (b.provider === "xero" && !b.payee) {
      b.payee = ((await l.clients("Stripe", null))[0] ?? (await l.makeClient("Stripe", null))).id;
      await table(`books?${mine(b.workspace_id)}`, { method: "PATCH", body: { payee: b.payee } });
    }
    return void (await sent(await l.fee(b, { ...move, payee: b.payee ?? "", again })));
  }
  if (w.kind === "payout") return void (await sent(await l.transfer({ ...move, again, from: b.clearing.id, to: b.bank.id })));
  if (w.kind === "payout_back") return void (await sent(await l.transfer({ ...move, again, from: b.bank.id, to: b.clearing.id })));
  if (w.kind === "unpay") return void (await sent(await l.unpay(w.after!, mark)));

  const client = await customer(l, b.workspace_id, w.client!);
  if (!client) return void (await rpc("books_failed", { p_id: w.id, p_how: "client", p_note: `More than one ${b.provider === "xero" ? "contact" : "customer"} matches ${w.client!.name}` }));
  const bill = w.invoice!, doc = w.number!;
  if (w.kind === "invoice") {
    const made = await l.invoice(b, { ...move, client, doc, bill });
    return void (await sent(made.id, made.number, differs(made.total)));
  }
  if (w.kind === "void") return void (await sent(await l.cancel(b, { ...move, again, invoice: w.after!, client, doc, bill })));
  if (w.kind === "payment") return void (await sent(await l.payment({ ...move, again, invoice: bill.remote!, client, doc, to: w.byHand ? b.manual.id : b.clearing.id, paidWith: w.paidWith })));
  const made = await l.refund(b, { ...move, again, client, doc, bill, back: w.kind === "refund_back" });
  await sent(made.id, null, differs(made.total));
}

/** Compares the clearing account with what we sent to it. */
async function look(l: Desk, b: Books): Promise<void> {
  const held = await rpc<number | null>("books_held", { p_ws: b.workspace_id });
  if (held === null) return;
  const there = await l.balance(b.clearing, await today(b.workspace_id), b.currency);
  if (there !== null) await table(`books?${mine(b.workspace_id)}`, { method: "PATCH", body: { checked_at: new Date().toISOString(), off_by: there - held } });
}

type Sum = { sent: number; failed: number; later: number };
/** One agency, once. `fresh`: a person asked, so Stripe is read again and the clearing account is checked. */
export async function runOne(s: Stripe | null, ws: string, fresh = false): Promise<Sum> {
  const sum = { sent: 0, failed: 0, later: 0 };
  if (!(await rpc<boolean>("books_lease", { p_ws: ws }))) return sum;
  try {
    const [b] = await table<Books[]>(`books?${mine(ws)}`);
    const seat = await seatOf(ws);
    if (!b || !seat) return sum;
    const l = ledger(seat);
    if (s && (fresh || !b.stripe_at || Date.now() - Date.parse(b.stripe_at) > 3_600_000)) await stripeNews(s, b).catch((e: Error) => console.error("Books, Stripe", ws, e.message));
    await rpc("books_tick", { p_ws: ws });
    for (let bad = 0; bad < 3; ) {
      const w = await rpc<Wire | null>("books_next", { p_ws: ws });
      if (!w) break;
      try {
        await send(l, b, w);
        sum.sent++;
        bad = 0;
      } catch (e) {
        const kind = kindOf(e);
        console.error("Books", ws, w.kind, e instanceof Error ? e.message : e);
        await rpc("books_failed", { p_id: w.id, p_how: kind === "no" ? "failed" : "again", p_note: kind === "gone" ? "Sign-in expired" : kind === "again" ? `${NAMES[b.provider]} is not answering` : reasonOf(e) });
        if (kind === "gone") {
          await lapsed(seat);
          break;
        }
        if (kind === "no") sum.failed++;
        // It's the app and not this entry: after three in a row the rest waits for the next run.
        else {
          sum.later++;
          bad++;
        }
      }
    }
    if (fresh || !b.checked_at || Date.now() - Date.parse(b.checked_at) > 30 * DAY) await look(l, b).catch((e: Error) => console.error("Books, check", ws, e.message));
    return sum;
  } finally {
    await table(`books?${mine(ws)}`, { method: "PATCH", body: { leased_until: null } });
  }
}

const AT_ONCE = 4;
export async function runBooks(s: Stripe | null): Promise<Sum> {
  const sum = { sent: 0, failed: 0, later: 0 };
  const list = await table<{ workspace_id: string }[]>("books?active=is.true&select=workspace_id");
  const work = async () => {
    for (let b = list.pop(); b; b = list.pop()) {
      try {
        const one = await runOne(s, b.workspace_id);
        for (const k of ["sent", "failed", "later"] as const) sum[k] += one[k];
      } catch (e) {
        console.error("Books", b.workspace_id, e instanceof Error ? e.message : e);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return sum;
}

/** Runs it again and again for as long as the server is up. */
export function keepBooks(s: Stripe | null, minutes: number): void {
  let running = false;
  const go = async () => {
    if (running) return;
    running = true;
    try {
      const sum = await runBooks(s);
      if (sum.sent || sum.failed || sum.later) console.log("Books", JSON.stringify(sum));
    } catch (e) {
      console.error("Books", e instanceof Error ? e.message : e);
    } finally {
      running = false;
    }
  };
  setTimeout(() => void go(), 20_000).unref();
  setInterval(() => void go(), minutes * 60_000).unref();
}
