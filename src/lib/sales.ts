import { box, leastIn, type Line, MOST, NO_STRIPE } from "./quotes.ts";
import type { Back, Method } from "./openBill.ts";
import type { Details } from "./parties.ts";
import { planBlocked, type Plan } from "./plans.ts";

// The rules of an invoice the agency writes (docs/logic.md, section 23): paid at once or by a payment plan, once or again
// every period. The database has the last word on all of them (db/020_sales.sql and db/025_plans.sql). Pure, so tests load it directly.

export type Repeat = "month" | "quarter" | "year";
export type SaleTerms = { /** Empty when it is paid at once. */ plan: Plan; due_days: number; repeat: Repeat | null };
export type ChargeStatus = "due" | "processing" | "paid" | "void";

export const REPEATS: Record<Repeat, { label: string; every: string; months: number }> = {
  month: { label: "Monthly", every: "every month", months: 1 },
  quarter: { label: "Quarterly", every: "every three months", months: 3 },
  year: { label: "Yearly", every: "every year", months: 12 },
};
export const DUE_DAYS = [0, 7, 14, 30] as const;
export const dueWords = (days: number) => (days ? `${days} days` : "On receipt");

/** What it comes to: the subtotal, the tax and the total. */
export const saleSums = (lines: Line[], taxBp: number) => box(lines, "once", taxBp);

/** The same day one, three or twelve months on, or the last day of a shorter month. */
export function stepFrom(day: string, repeat: Repeat): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const month = m - 1 + REPEATS[repeat].months;
  const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, month, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Why it can't be sent yet, or null when it can. `first`: the day its first payment is due. */
export function saleBlocked(s: SaleTerms & { lines: Line[]; tax_bp: number; currency?: string }, email: string | null | undefined, first: string, stripe: boolean): string | null {
  if (!email) return "Recipient with an email address required";
  if (!s.lines.length) return "Service required";
  if (s.lines.some((l) => !l.name.trim())) return "Service name required";
  const { total } = saleSums(s.lines, s.tax_bp);
  if (!total) return "At least one service with a price required";
  if (total > MOST) return "Total above the card payment limit";
  if (total < leastIn(s.currency)) return "Payment below the card payment minimum";
  const plan = planBlocked(s.plan, total, first, s.currency);
  if (plan) return plan;
  if (!stripe) return NO_STRIPE;
  return null;
}

export type Charge = {
  number: number;
  /** Which payment of the plan, from 1. */
  part: number;
  token: string;
  status: Exclude<ChargeStatus, "void">;
  amount: number;
  due_on: string;
  paid_on: string | null;
  method: Method | null;
  kind: "card" | "bank" | null;
  brand: string | null;
  last4: string | null;
  expected_on: string | null;
  refunded: boolean;
  back: Back | null;
};
type Way = { way: "card" | "bank"; kind: "card" | "bank"; statement: string };
/** What an invoice's payment link gives back: sale_open in db/020_sales.sql. */
export type OpenSale = SaleTerms & {
  agency: string;
  logo: string | null;
  mine: boolean;
  client: string;
  details: Details | null;
  email: string | null;
  id: string;
  number: number;
  status: "sent" | "void";
  note: string;
  lines: Line[];
  tax_bp: number;
  currency: string;
  sent_on: string;
  next_on: string | null;
  stopped: boolean;
  failure: string | null;
  needs_card: boolean;
  card: { kind: "card" | "bank"; brand: string; last4: string } | null;
  terms: {
    due: number;
    /** Something is charged later, so what they pay with is saved. */
    keep: boolean;
    ready: boolean;
    started: boolean;
    last: "card" | "bank" | null;
    /** The repeat after what's due now. */
    later: { amount: number; on: string; every: Repeat } | null;
    /** The payments of the plan that are still to come. One without a day waits for the work. */
    plan: { part: number; name: string; amount: number; on: string | null }[];
    ways: Way[];
    /** Everything at once, while there are payments to come. */
    early: { due: number; ways: Way[] } | null;
  };
  charges: Charge[];
};

export type Tone = "red" | "amber" | "sky" | "green" | "gray";
/** Where an invoice stands, in one or two words. `parts`: how many payments its plan has, or 0. `charges` leaves out the
 *  cancelled ones. `words`: the same with its numbers, where the label is only a kind. */
export function saleState(s: { status: "draft" | "sent" | "void"; parts: number; repeat: Repeat | null; stopped: boolean; failing: boolean }, charges: { status: ChargeStatus; due_on: string }[], today: string): { label: string; tone: Tone; words?: string } {
  if (s.status === "draft") return { label: "Draft", tone: "gray" };
  if (s.status === "void") return { label: "Cancelled", tone: "gray" };
  const due = charges.filter((c) => c.status === "due");
  if (due.length && s.failing) return { label: "Payment failed", tone: "red" };
  if (due.some((c) => c.due_on < today)) return { label: "Overdue", tone: "red" };
  if (due.length) return { label: "Payment due", tone: "amber" };
  if (charges.some((c) => c.status === "processing")) return { label: "Processing", tone: "sky" };
  if (!s.stopped && s.repeat) return { label: REPEATS[s.repeat].label, tone: "green" };
  if (!s.stopped && charges.length < s.parts) return { label: "Partially paid", tone: "sky", words: `${charges.length} of ${s.parts} paid` };
  return { label: "Paid", tone: "green" };
}
