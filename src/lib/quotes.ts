// The rules of a quote (docs/logic.md, sections 2 and 3). The database has the last word on all of them:
// quote_totals and quote_send in db/002_quotes.sql do the same work again. No imports, so tests load it directly.

export type Every = "month" | "once";
/** `price` is in cents. `picked` only matters for an optional line: whether the client added it. */
export type Line = { id: string; name: string; description: string; qty: number; price: number; every: Every; optional: boolean; picked: boolean };
export type Saved = "draft" | "sent" | "viewed" | "declined" | "signed";
/** Signed but not paid yet shows as "unpaid". */
export type Status = Saved | "expired" | "unpaid" | "partial";
export type Starts = "sign" | "first";
export type Box = { subtotal: number; tax: number; total: number };

/** The most one card payment can be: $999,999.99. */
export const MOST = 99_999_999;
/** The least: fifty cents. */
export const LEAST = 50;
export const MAX_QTY = 9999;
export const MAX_LINES = 50;

const BP = 10_000n;
const HALF = 5_000n;

/** Whether a line counts: every fixed one, and the optional ones the client added. */
export const counts = (l: Line) => !l.optional || l.picked;

/** One box, "every month" or "once", with its own tax rounded to the cent. The two are never mixed. */
export function box(lines: Line[], every: Every, taxBp: number): Box {
  const subtotal = lines.reduce((n, l) => (l.every === every && counts(l) ? n + l.qty * l.price : n), 0);
  // In big numbers, so a large price times the tax rate stays exact.
  const tax = Number((BigInt(subtotal) * BigInt(taxBp) + HALF) / BP);
  return { subtotal, tax, total: subtotal + tax };
}

/** A date passes at the end of that day in the agency's time zone. */
export const todayIn = (timeZone: string, now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** `half` is set while the first of two people has signed. */
export function statusOf(q: { status: Saved; expires_on: string | null; paid_at: string | null; half?: unknown }, today: string): Status {
  if (q.status === "signed") return q.paid_at ? "signed" : "unpaid";
  return (q.status === "sent" || q.status === "viewed") && q.expires_on && q.expires_on < today ? "expired" : (q.status === "sent" || q.status === "viewed") && q.half ? "partial" : q.status;
}

/** A quote with no date of its own ends this many days after it is sent. */
export const OPEN_DAYS = 30;

/** The two boxes and their totals, in the same words on every screen, the client's page and the PDF. */
export const BOX: Record<Every, { title: string; total: string }> = {
  month: { title: "Monthly services", total: "Monthly total" },
  once: { title: "One-time services", total: "One-time total" },
};

const within = (n: number) => n > 0 && n < LEAST;
export const NO_STRIPE = "Stripe connection required";

/** Why a quote can't be sent yet, or null when it can. */
export function blocked(q: { title: string; lines: Line[]; tax_bp: number; expires_on: string | null }, signerEmail: string | null | undefined, today: string, stripe: boolean, failing = false): string | null {
  if (!signerEmail) return "Signatory with an email address required";
  if (!q.title.trim()) return "Quote title required";
  if (!q.lines.length) return "Service required";
  if (q.lines.some((l) => !l.name.trim())) return "Service name required";
  if (!q.lines.some((l) => !l.optional && l.price > 0)) return "At least one included service with a price required";
  const all = q.lines.map((l) => ({ ...l, optional: false }));
  if (box(all, "month", q.tax_bp).total + box(all, "once", q.tax_bp).total > MOST) return "Total above the card payment limit";
  const fixed = q.lines.map((l) => ({ ...l, picked: false }));
  if ((["month", "once"] as const).some((e) => within(box(fixed, e, q.tax_bp).total))) return "Total below the card payment minimum";
  if (q.expires_on && q.expires_on < today) return "Expiry date in the past";
  if (!stripe) return NO_STRIPE;
  if (failing) return "Unpaid invoice on this client";
  return null;
}

export const newLine = (every: Every, from: Partial<Line> = {}): Line => ({ id: crypto.randomUUID().slice(0, 8), name: "", description: "", qty: 1, price: 0, optional: false, picked: false, ...from, every });

/** A typed percentage ("8.25", "8,25%") in hundredths of a percent, or null when it isn't one from 0 to 100. */
export function toBp(text: string): number | null {
  const t = text.trim().replace("%", "").replace(",", ".").trim();
  if (!t) return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const bp = Math.round(Number(t) * 100);
  return bp <= 10_000 ? bp : null;
}
export const fromBp = (bp: number) => String(bp / 100);

/** How the monthly charge works, in the words the client reads. */
export const startWords = (starts: Starts) => (starts === "sign" ? "Signature date" : "First of the following month");
export const stayWords = (months: number) => (months ? `${months} months` : "No minimum");
