import type { Details } from "./parties.ts";
import type { Every, Repeat } from "./quotes.ts";

/** One service in a price change. */
export type PriceItem = { service: string; was: number; price: number; qty: number; every?: Every };

export type UsageAsk = { id: string; name: string; days: string; /** "20 × $150.00 per article = $3,000.00" */ words: string; most: number; amount: number; least: number; /** What is charged on top of the minimum, with tax. */ total: number; tax_bp: number; statement: string };

/** What a client's billing link gives back (bill_open in db/004_billing.sql). */
export type OpenBill = {
  agency: string;
  logo: string | null;
  /** A teammate is looking at their own client's page. */
  mine: boolean;
  client: string;
  status: "active" | "paused" | "ended";
  ending: boolean;
  currency: string;
  /** What a month is worth: a quarter counts as a third and a year as a twelfth. */
  monthly: number;
  /** What comes back, each with its next day. */
  repeats: Repeat[];
  next_on: string;
  /** Why the last charge didn't go through, while it's still owed. */
  failure: string | null;
  card: { kind: "card" | "bank"; brand: string; last4: string; exp_month: number | null; exp_year: number | null } | null;
  /** What a new card or bank account pays today, and the sentence they agree to for each. */
  terms: { owed: number; ready: boolean; started: boolean; /** What they picked last time. */ last: "card" | "bank" | null; statement: string; ways: { way: "card" | "bank"; kind: "card" | "bank"; statement: string }[] };
  /** Paid, and with their bank for confirmation. */
  processing: { amount: number; expected_on: string } | null;
  change: (PriceItem & { id: string; items: PriceItem[]; /** The first charge it counts for. */ on: string; /** The totals that change. */ repeats: Repeat[]; statement: string }) | null;
  /** What the next charge will be, without amounts for variable prices. */
  next_amount: number;
  /** The next change that's already agreed to. */
  soon: { on: string; repeats: Repeat[]; why: "increase" | "renewal" | "yearly" } | null;
  /** `rule`: a variable price in words. Its `price` is the monthly minimum. */
  services: { name: string; qty: number; price: number; every?: Every; rule?: string | null }[];
  /** Amounts above the agreed maximum, waiting for their yes. */
  asks: UsageAsk[];
  /** What variable prices came to above the minimum, and the day it's charged. */
  extras: { name: string; days: string; note: string; amount: number; on: string }[];
  invoices: { number: number; token: string; on: string; amount: number; status: "open" | "processing" | "paid" }[];
};

/** What an invoice's link gives back (invoice_open in the same file). */
export type OpenInvoice = {
  agency: string;
  logo: string | null;
  client: string;
  details: Details;
  number: number;
  status: "open" | "due" | "held" | "processing" | "paid" | "void";
  on: string;
  period_to: string | null;
  lines: { name: string; description: string; qty: number; price: number }[];
  subtotal: number;
  tax: number;
  amount: number;
  currency: string;
  method: Method | null;
  kind: "card" | "bank" | null;
  brand: string | null;
  last4: string | null;
  refunded: boolean | null;
  paid_on: string | null;
};
export type Method = "card" | "bank" | "transfer" | "check" | "cash";
export const METHODS: Record<Method, string> = { card: "Card", bank: "Bank account", transfer: "Bank transfer", check: "Check", cash: "Cash" };
