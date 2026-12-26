// Variable prices in words, and what a number comes to (docs/logic.md, section 31). The database writes the same words where a
// client agrees to them: rate_words, room_words and usage_amount in db/031_variable.sql.

import { formatMoney, toMinor } from "./books/money.ts";
import { addDays, roomOf, type Line, type Rate } from "./quotes.ts";

export const KINDS: Record<Rate["kind"], string> = { unit: "Per unit", range: "Range", share: "Percentage" };
const share = (bp: number) => `${bp / 100}%`;

/** The rule alone: "10% of ad spend". */
export const ruleOf = (r: Rate, currency: string) => (r.kind === "unit" ? `${formatMoney(r.each, currency)} per ${r.unit.trim() || "unit"}` : r.kind === "share" ? `${share(r.bp)} of ${r.of.trim() || "the amount"}` : "Range");
/** The rule with its limits, as the client agrees to it. */
export function rateWords(l: Pick<Line, "price"> & { rate: Rate }, currency: string): string {
  const [least, most] = [formatMoney(l.price, currency), formatMoney(l.rate.most, currency)];
  return l.rate.kind === "range" ? `${least} to ${most} a month` : `${ruleOf(l.rate, currency)}, at least ${least} and at most ${most} a month`;
}
/** A month with a number between the limits, so the rule can be checked at a glance. Null for a range, which needs none. */
export function exampleOf(l: Pick<Line, "price"> & { rate: Rate }, currency: string): string | null {
  const r = l.rate;
  if (r.kind === "range" || r.most <= l.price) return null;
  const middle = (l.price + r.most) / 2;
  if (r.kind === "unit") {
    if (!r.each) return null;
    const n = Math.max(1, Math.round(middle / r.each));
    return usageWords(r, n, currency);
  }
  if (!r.bp) return null;
  // A round number: one digit and zeros where that stays between the limits, else two.
  const spend = (middle * 10_000) / r.bp;
  const size = Math.floor(Math.log10(spend));
  const [one, two] = [size, size - 1].map((n) => { const step = 10 ** Math.max(0, n); return Math.round(spend / step) * step; }) as [number, number];
  const fits = (n: number) => amountOf(r, n) > l.price && amountOf(r, n) < r.most;
  return usageWords(r, fits(one) ? one : two, currency);
}

/** What a number comes to, before the limits: units, the ad spend in cents, or the amount itself. */
export const amountOf = (r: Rate, count: number) => (r.kind === "unit" ? Math.round((Math.round(count * 100) * r.each) / 100) : r.kind === "share" ? Math.round((count * r.bp) / 10_000) : count);
export const usageWords = (r: Rate, count: number, currency: string) => {
  const sum = formatMoney(amountOf(r, count), currency);
  return r.kind === "unit" ? `${count} × ${ruleOf(r, currency)} = ${sum}` : r.kind === "share" ? `${share(r.bp)} of ${formatMoney(count, currency)} ${r.of.trim()} = ${sum}` : sum;
};
export const withTax = (n: number, bp: number) => Math.floor((n * (10_000 + bp) + 5_000) / 10_000);
/** What a number comes to for one client's month: the amount that counts and what is charged on top of the minimum, before tax. */
export function outcome(r: Rate, least: number, count: number): { full: number; counts: number; extra: number; over: boolean } {
  const full = amountOf(r, count);
  const counts = Math.min(Math.max(full, least), r.most);
  return { full, counts, extra: counts - least, over: full > r.most };
}
/** The day an amount is charged: with the monthly payment right after its month while two days are left, else in two days by itself. */
export const chargeDay = (b: { status: string; next_on: string }, toOn: string, today: string) => (b.status === "active" && b.next_on === addDays(toOn, 1) && b.next_on >= addDays(today, 2) ? b.next_on : addDays(today, 2));
/** What was typed as a number: units with up to two decimals, or money in cents. Undefined while empty, null when it isn't one. */
export function readCount(r: Rate, text: string, currency: string): number | null | undefined {
  if (!text.trim()) return undefined;
  if (r.kind !== "unit") {
    const n = toMinor(text.replace(/^[^\d.-]+/, ""), currency);
    return n === null || n < 0 || n > 99_999_999_999 ? null : n;
  }
  const t = text.trim().replace(/,(?=\d{3}\b)/g, "").replace(",", ".");
  return /^\d{1,9}(\.\d{1,2})?$/.test(t) ? Number(t) : null;
}

/** What follows a monthly amount when some prices are variable, as the client agrees to it. */
export function roomWords(lines: Line[], taxBp: number, currency: string): string {
  const room = roomOf(lines, taxBp);
  return room > 0 ? `, plus up to ${formatMoney(room, currency)} a month for variable prices, announced two days before each charge` : "";
}
/** The service as it starts when someone picks a kind of price. What was typed before is kept as the minimum. */
export const newRate = (kind: Rate["kind"], from?: Rate): Rate => {
  const most = from?.most ?? 0;
  return kind === "unit" ? { kind, unit: "", each: 0, most } : kind === "share" ? { kind, of: "ad spend", bp: 1000, most } : { kind, most };
};
