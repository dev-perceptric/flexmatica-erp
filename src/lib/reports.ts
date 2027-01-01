// The sums behind the five reports (docs/logic.md, section 34). What counts is decided in db/034_reports.sql; this puts it into
// columns, bars and figures. No imports, so tests load it directly.

export const RANGES = [6, 12, 24] as const;
export type Range = (typeof RANGES)[number];

export type RevenueMonth = { /** The first day. */ month: string; total: number; clients: number; new: number; raised: number; lowered: number; lost: number };
export type RevenueRow = { company: string; name: string; month: string; kind: "new" | "raised" | "lowered" | "lost"; was: number; now: number; /** Lost after a pause: it counts in the month the payments stopped. */ paused?: boolean };
export type Revenue = { currency: string; today: string; months: RevenueMonth[]; rows: RevenueRow[] };

export type QuoteState = "signed" | "pending" | "declined" | "expired";
export type QuoteRow = { id: string; number: number; company: string; name: string; renewal: boolean; currency: string; /** Null once they left the team. */ by: string | null; services: string[]; sent: string; state: QuoteState; days: number | null; monthly: number; once: number };
export type Quotes = { currency: string; today: string; first: string; rows: QuoteRow[] };

export type ForecastMonth = { month: string; term: number; open: number; once: number };
export type ForecastRow = { company: string; name: string; total: number; term: number; open: number; once: number; /** Due when work is complete, so without a month. */ done: number; next: string | null; until: string | null };
export type Forecast = { currency: string; today: string; months: ForecastMonth[]; rows: ForecastRow[] };

export type UnpaidRow = { id: string; number: number; company: string; name: string; sale: string | null; due: string; late: number; amount: number; currency: string; failed: boolean };
export type Unpaid = { currency: string; today: string; rows: UnpaidRow[] };

export type ClientRow = { company: string; name: string; status: string; paid: number; last: string | null; monthly: number; since: string | null; months: number | null; until: string | null; final: boolean };
export type Clients = { currency: string; today: string; rows: ClientRow[] };

/** An axis that holds every value: round steps, always with zero on it. */
export function ticks(low: number, high: number, about = 4): number[] {
  const span = Math.max(high, 0) - Math.min(low, 0);
  if (span <= 0) return [0];
  const rough = span / about;
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * ten).find((n) => n >= rough * 0.999)!;
  const from = Math.floor(Math.min(low, 0) / step + 1e-9);
  const to = Math.ceil(Math.max(high, 0) / step - 1e-9);
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step + 0);
}

/** Months from the first one with something in it, and at least `least` of them, so a new agency doesn't look at an empty year. */
export function fromFirst<T>(months: T[], some: (m: T) => boolean, least = 6): T[] {
  const at = months.findIndex(some);
  return months.slice(Math.max(0, Math.min(at < 0 ? months.length : at, months.length - least)));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const numbers = (iso: string) => iso.split("-").map(Number) as [number, number, number];
/** "Jan", and on the full name "January 2027". */
export const monthShort = (iso: string) => MONTHS[numbers(iso)[1] - 1]!;
export const monthLong = (iso: string) => `${LONG[numbers(iso)[1] - 1]} ${numbers(iso)[0]}`;

/** The first day of each month from one to the other. */
export function monthsBetween(first: string, last: string): string[] {
  const [y, m] = numbers(first);
  const [y2, m2] = numbers(last);
  return Array.from({ length: Math.max(0, y2 * 12 + m2 - y * 12 - m + 1) }, (_, i) => {
    const at = y * 12 + m - 1 + i;
    return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}-01`;
  });
}

export type Share = { /** Sent. */ sent: number; signed: number; /** Answered or expired: what the share is worked out over. */ closed: number; share: number | null };
export function shareOf(rows: Pick<QuoteRow, "state">[]): Share {
  const signed = rows.filter((r) => r.state === "signed").length;
  const closed = rows.filter((r) => r.state !== "pending").length;
  return { sent: rows.length, signed, closed, share: closed ? signed / closed : null };
}
export function median(list: number[]): number | null {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
/** Quotes by the month they were sent in. */
export const quoteMonths = (q: Pick<Quotes, "first" | "today" | "rows">) =>
  monthsBetween(q.first, q.today).map((month) => {
    const rows = q.rows.filter((r) => r.sent.slice(0, 7) === month.slice(0, 7));
    const of = (s: QuoteState) => rows.filter((r) => r.state === s).length;
    return { month, signed: of("signed"), pending: of("pending"), declined: of("declined"), expired: of("expired") };
  });
/** How often each person's, or each service's, quotes get signed. The ones with the most quotes first. */
export function shares(rows: QuoteRow[], keys: (r: QuoteRow) => string[], most = 10): ({ key: string } & Share)[] {
  const by = new Map<string, QuoteRow[]>();
  for (const r of rows) for (const k of new Set(keys(r))) by.set(k, [...(by.get(k) ?? []), r]);
  return [...by].map(([key, list]) => ({ key, ...shareOf(list) })).sort((a, b) => b.sent - a.sent || (b.share ?? -1) - (a.share ?? -1) || a.key.localeCompare(b.key)).slice(0, most);
}

export const AGES = [
  { label: "Not due", from: -Infinity, to: 0 },
  { label: "1–30 days", from: 1, to: 30 },
  { label: "31–60 days", from: 31, to: 60 },
  { label: "61–90 days", from: 61, to: 90 },
  { label: "Over 90 days", from: 91, to: Infinity },
] as const;
export const ageOf = (late: number) => AGES.find((a) => late >= a.from && late <= a.to)!.label;
/** What's unpaid in each age, in the agency's currency. */
export const ages = (u: Pick<Unpaid, "currency" | "rows">) =>
  AGES.map((a) => {
    const rows = u.rows.filter((r) => r.currency === u.currency && ageOf(r.late) === a.label);
    return { label: a.label, amount: rows.reduce((n, r) => n + r.amount, 0), count: rows.length };
  });

export const percent = (share: number) => (share > 0 && share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`);
export const daysText = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} ${n === 1 ? "day" : "days"}`;
/** "8 months", and "1 year 2 months" from a year on. */
export function lengthText(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const of = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return !y ? (m ? of(m, "month") : "Under a month") : [of(y, "year"), m ? of(m, "month") : ""].filter(Boolean).join(" ");
}
