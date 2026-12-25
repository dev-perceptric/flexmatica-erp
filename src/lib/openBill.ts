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
  monthly: number;
  next_on: string;
  /** Why the last charge didn't go through, while it's still owed. */
  failure: string | null;
  card: { brand: string; last4: string; exp_month: number | null; exp_year: number | null } | null;
  /** What a new card pays today, and the sentence they agree to. */
  terms: { owed: number; ready: boolean; started: boolean; statement: string };
  change: { id: string; service: string; was: number; price: number; qty: number; monthly: number; statement: string } | null;
  services: { name: string; qty: number; price: number }[];
  invoices: { number: number; token: string; on: string; amount: number; status: "open" | "paid" }[];
};

/** What an invoice's link gives back (invoice_open in the same file). */
export type OpenInvoice = {
  agency: string;
  logo: string | null;
  client: string;
  number: number;
  status: "open" | "held" | "paid" | "void";
  on: string;
  period_to: string | null;
  lines: { name: string; description: string; qty: number; price: number }[];
  subtotal: number;
  tax: number;
  amount: number;
  currency: string;
  method: Method | null;
  brand: string | null;
  last4: string | null;
  refunded: boolean | null;
  paid_on: string | null;
};
export type Method = "card" | "transfer" | "check" | "cash";
export const METHODS: Record<Method, string> = { card: "Card", transfer: "Bank transfer", check: "Check", cash: "Cash" };
