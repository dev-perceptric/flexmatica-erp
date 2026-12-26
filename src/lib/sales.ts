import { box, LEAST, type Line, MOST, NO_STRIPE } from "./quotes.ts";
import type { Method } from "./openBill.ts";
import type { Details } from "./parties.ts";

// The rules of an invoice the agency writes (docs/logic.md, section 23): paid at once or as a deposit and a balance, once or
// again every period. The database has the last word on all of them (db/020_sales.sql). Pure, so tests load it directly.

export type Repeat = "month" | "quarter" | "year";
export type SaleTerms = { pay: "full" | "deposit"; percent: number; balance: "done" | "date"; balance_on: string | null; due_days: number; repeat: Repeat | null };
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
/** The deposit, and what's left for the balance. Halves of a cent go to the deposit, as in the database. */
export function split(total: number, percent: number): { deposit: number; balance: number } {
  const deposit = Math.floor((total * percent + 50) / 100);
  return { deposit, balance: total - deposit };
}

/** The same day one, three or twelve months on, or the last day of a shorter month. */
export function stepFrom(day: string, repeat: Repeat): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const month = m - 1 + REPEATS[repeat].months;
  const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, month, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Why it can't be sent yet, or null when it can. */
export function saleBlocked(s: SaleTerms & { lines: Line[]; tax_bp: number }, email: string | null | undefined, balanceFrom: string, stripe: boolean): string | null {
  if (!email) return "Recipient with an email address required";
  if (!s.lines.length) return "Service required";
  if (s.lines.some((l) => !l.name.trim())) return "Service name required";
  const { total } = saleSums(s.lines, s.tax_bp);
  if (!total) return "At least one service with a price required";
  if (total > MOST) return "Total above the card payment limit";
  const parts = s.pay === "deposit" ? Object.values(split(total, s.percent)) : [total];
  if (parts.some((n) => n < LEAST)) return "Payment below the card payment minimum";
  if (s.pay === "deposit" && s.balance === "date" && (!s.balance_on || s.balance_on < balanceFrom)) return "Balance date after the deposit due date required";
  if (!stripe) return NO_STRIPE;
  return null;
}

export type Charge = {
  number: number;
  part: 1 | 2;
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
};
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
    later: { amount: number; on: string | null; every: Repeat | null } | null;
    ways: { way: "card" | "bank"; kind: "card" | "bank"; statement: string }[];
  };
  charges: Charge[];
};

/** What one charge is, by name. */
export const partName = (pay: "full" | "deposit", part: number) => (pay === "full" ? "Payment" : part === 1 ? "Deposit" : "Balance");

export type Tone = "red" | "amber" | "sky" | "green" | "gray";
/** Where an invoice stands, in one or two words. `charges` leaves out the cancelled ones. */
export function saleState(s: { status: "draft" | "sent" | "void"; pay: "full" | "deposit"; repeat: Repeat | null; stopped: boolean; failing: boolean }, charges: { status: ChargeStatus; part: number; due_on: string }[], today: string): { label: string; tone: Tone } {
  if (s.status === "draft") return { label: "Draft", tone: "gray" };
  if (s.status === "void") return { label: "Cancelled", tone: "gray" };
  const due = charges.filter((c) => c.status === "due");
  if (due.length && s.failing) return { label: "Payment failed", tone: "red" };
  if (due.some((c) => c.due_on < today)) return { label: "Overdue", tone: "red" };
  if (due.length) return { label: due.every((c) => c.part === 2) ? "Balance due" : "Payment due", tone: "amber" };
  if (charges.some((c) => c.status === "processing")) return { label: "Processing", tone: "sky" };
  if (!s.stopped && s.repeat) return { label: REPEATS[s.repeat].label, tone: "green" };
  if (!s.stopped && s.pay === "deposit" && !charges.some((c) => c.part === 2)) return { label: "Deposit paid", tone: "sky" };
  return { label: "Paid", tone: "green" };
}
