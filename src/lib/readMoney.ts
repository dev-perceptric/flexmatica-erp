import { decimalsOf, fromMinor, toMinor } from "./books/money.ts";
import type { Plan } from "./plans.ts";
import type { Line } from "./quotes.ts";
import { readNumber } from "./readNumber.ts";

/** A typed price in the currency's smallest unit: "1.500,00", "1500,50" and "2.5k" as they're meant. Null when it isn't clearly
 *  one amount. In a currency with three decimals "1.500" is one and a half, everywhere else it's fifteen hundred. */
export function readMoney(text: string, currency: string): number | null {
  const n = readNumber(text, { money: decimalsOf(currency) !== 3 });
  return n === null ? null : toMinor(String(n), currency);
}

/** A typed whole number from 1 up to `most`. Null for anything else: 2.5 is refused, never read as 25 or rounded. */
export function readWhole(text: string, most: number): number | null {
  const n = readNumber(text);
  return n !== null && Number.isInteger(n) && n >= 1 && n <= most ? n : null;
}

/** The same prices in another currency, for a copy of a quote from before the agency changed it: 1,500.00 stays 1,500. */
export function recoin<Q extends { lines: Line[]; plan: Plan }>(q: Q, from: string, to: string): Q {
  if (decimalsOf(from) === decimalsOf(to)) return q;
  const n = (x: number) => toMinor(fromMinor(x, from), to) ?? x;
  return {
    ...q,
    lines: q.lines.map((l) => ({ ...l, price: n(l.price), ...(l.rate ? { rate: { ...l.rate, most: n(l.rate.most), ...(l.rate.kind === "unit" ? { each: n(l.rate.each) } : {}) } } : {}) })),
    plan: q.plan.map((p) => (p.amount === undefined ? p : { ...p, amount: n(p.amount) })),
  };
}
