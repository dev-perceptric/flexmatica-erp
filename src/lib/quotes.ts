// The rules of a quote (docs/logic.md, sections 2 and 3). The database has the last word on all of them:
// quote_totals and quote_send in db/002_quotes.sql do the same work again. No imports, so tests load it directly.

export type Every = "month" | "once";
/** `price` is in cents. `picked` only matters for an optional line: whether the client added it. */
export type Line = { id: string; name: string; description: string; qty: number; price: number; every: Every; optional: boolean; picked: boolean };
export type Saved = "draft" | "sent" | "viewed" | "declined" | "signed";
export type Status = Saved | "expired";
export type Starts = "sign" | "first";
export type Box = { subtotal: number; tax: number; total: number };

/** The most one card payment can be: $999,999.99. */
export const MOST = 99_999_999;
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

export const statusOf = (q: { status: Saved; expires_on: string | null }, today: string): Status => ((q.status === "sent" || q.status === "viewed") && q.expires_on && q.expires_on < today ? "expired" : q.status);

/** A quote with no date of its own ends this many days after it is sent. */
export const OPEN_DAYS = 30;

/** Why a quote can't be sent yet, or null when it can. */
export function blocked(q: { title: string; lines: Line[]; tax_bp: number; expires_on: string | null }, signerEmail: string | null | undefined, today: string): string | null {
  if (!signerEmail) return "Pick who signs";
  if (!q.title.trim()) return "Give the quote a title";
  if (!q.lines.length) return "Add a service";
  if (q.lines.some((l) => !l.name.trim())) return "Every service needs a name";
  if (!q.lines.some((l) => !l.optional && l.price > 0)) return "Add a service with a price that isn't optional";
  const all = q.lines.map((l) => ({ ...l, optional: false }));
  if (box(all, "month", q.tax_bp).total + box(all, "once", q.tax_bp).total > MOST) return "That's more than one card payment can be";
  if (q.expires_on && q.expires_on < today) return "Pick an expiry date that hasn't passed";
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
export const startWords = (starts: Starts) => (starts === "sign" ? "The day you sign" : "The 1st of the month after you sign");
export const stayWords = (months: number) => (months ? `${months} months` : "None, stop any time");
