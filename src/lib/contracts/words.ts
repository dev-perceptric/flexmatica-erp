// What a contract takes from its quote. The database fills these for real (contract_values and fill_words in
// db/012_contracts.sql); here they fill the team's own preview. No imports from the app, so tests load it directly.

import { scheduleWords, type Plan } from "../plans.ts";
import { box, type Line, type Starts } from "../quotes.ts";
import { formatMoney } from "../books/money.ts";
import { roomWords } from "../rates.ts";

export const WORDS = [
  { key: "client", label: "Client" },
  { key: "signatory", label: "Signatory" },
  { key: "agency", label: "Agency" },
  { key: "number", label: "Quote number" },
  { key: "monthly", label: "Monthly total" },
  { key: "quarterly", label: "Quarterly total" },
  { key: "yearly", label: "Yearly total" },
  { key: "once", label: "One-time total" },
  { key: "schedule", label: "Payment schedule" },
  { key: "start", label: "Billing start" },
  { key: "term", label: "Minimum term" },
  { key: "date", label: "Signature date" },
] as const;
export type Word = (typeof WORDS)[number]["key"];
export type Values = Partial<Record<Word, string>>;

/** In a template there's no quote yet, so each field shows its name. */
export const SAMPLE = Object.fromEntries(WORDS.map((w) => [w.key, `[${w.label}]`])) as Values;

const TOKEN = /\{\{\s*([a-z]+)\s*\}\}/g;
export const token = (key: Word) => `{{${key}}}`;
export const fillWords = (text: string, v: Values) => text.replace(TOKEN, (all, k: string) => v[k as Word] ?? all);
/** What a document without a quote can take. */
export const ALONE: readonly Word[] = ["client", "signatory", "agency", "date"];
export const quoteWord = (text: string) => [...text.matchAll(TOKEN)].some((m) => WORDS.some((w) => w.key === m[1]) && !ALONE.includes(m[1] as Word));
/** The first {{field}} no quote can fill, or null. */
export const unknownWord = (text: string) => [...text.matchAll(/\{\{([^{}]*)\}\}/g)].map((m) => m[1]!.trim()).find((k) => !WORDS.some((w) => w.key === k)) ?? null;

export const long = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });

/** The same values the database works out, for a draft. */
export function wordsOf(q: { number: number; lines: Line[]; plan?: Plan; tax_bp: number; starts: Starts; start_on?: string | null; min_months: number; currency: string; client: string; signatory: string; agency: string }, today: string): Required<Values> {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const once = box(q.lines, "once", q.tax_bp).total;
  return {
    client: q.client,
    signatory: q.signatory,
    agency: q.agency,
    number: String(q.number),
    monthly: formatMoney(box(q.lines, "month", q.tax_bp).total, q.currency) + roomWords(q.lines, q.tax_bp, q.currency),
    quarterly: formatMoney(box(q.lines, "quarter", q.tax_bp).total, q.currency),
    yearly: formatMoney(box(q.lines, "year", q.tax_bp).total, q.currency),
    once: formatMoney(once, q.currency),
    schedule: scheduleWords(q.plan ?? [], once, q.currency),
    start: long(q.starts === "day" && q.start_on ? q.start_on : q.starts === "first" ? first : today),
    term: q.min_months ? `${q.min_months} months` : "No minimum",
    date: long(today),
  };
}
