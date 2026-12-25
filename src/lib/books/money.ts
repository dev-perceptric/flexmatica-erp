// Money for Books (docs/accounting-plan.md, ledger rules 2 and 6). Amounts are whole numbers in the currency's
// smallest unit (cents for USD). Rounding happens once per line, half to even. No imports, so tests load it directly.

const TWO_DECIMALS = 2;
const NO_DECIMALS = 0;
const THREE_DECIMALS = 3;
const TEN = 10;
const HALF = 0.5;
const EPSILON = 1e-9;
const BASIS_POINTS = 10_000;
const EVEN = 2;

const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
const THREE_DECIMAL = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);

/** How many decimals a currency has: 0 for JPY, 3 for KWD, 2 for the rest. */
export function decimalsOf(currency: string): number {
  const code = currency.toUpperCase();
  if (ZERO_DECIMAL.has(code)) return NO_DECIMALS;
  if (THREE_DECIMAL.has(code)) return THREE_DECIMALS;
  return TWO_DECIMALS;
}

const unitOf = (currency: string): number => TEN ** decimalsOf(currency);

/** Round half to even (banker's rounding), with a small tolerance for float noise: 2.5 → 2, 3.5 → 4, 2.4999999999 → 2. */
export function roundHalfEven(x: number): number {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (Math.abs(diff - HALF) < EPSILON) return floor % EVEN === 0 ? floor : floor + 1;
  return Math.round(x);
}

const isDigits = (s: string): boolean => s.length > 0 && [...s].every((c) => c >= "0" && c <= "9");

/**
 * A typed amount ("1,234.50", "-12", "0.005") to minor units, or null if it isn't a number. Extra decimals round half
 * to even. Works on the text, so 1.005 stays exact.
 */
export function toMinor(value: string | number, currency: string): number | null {
  const text = String(value).trim().split(",").join("").split(" ").join("");
  if (!text) return null;
  const negative = text.startsWith("-");
  const body = negative || text.startsWith("+") ? text.slice(1) : text;
  const [whole = "", frac = "", ...rest] = body.split(".");
  if (rest.length || (!whole && !frac)) return null;
  if ((whole && !isDigits(whole)) || (frac && !isDigits(frac))) return null;
  const d = decimalsOf(currency);
  const kept = frac.slice(0, d).padEnd(d, "0");
  const base = Number(whole || "0") * unitOf(currency) + Number(kept || "0");
  const extra = frac.slice(d);
  const tail = extra ? Number(`0.${extra}`) : 0;
  const minor = roundHalfEven(base + tail);
  if (!Number.isSafeInteger(minor)) return null;
  return negative ? -minor : minor;
}

/** Minor units back to a plain decimal string: 123450 USD → "1234.50", -5 JPY → "-5". */
export function fromMinor(minor: number, currency: string): string {
  const d = decimalsOf(currency);
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  if (d === NO_DECIMALS) return `${sign}${abs}`;
  const unit = unitOf(currency);
  return `${sign}${Math.floor(abs / unit)}.${String(abs % unit).padStart(d, "0")}`;
}

/**
 * Change an amount from one currency to another. `rate` is how many units of `to` one unit of `from` buys
 * (EUR→USD 1.08). The answer is rounded half to even in `to`'s minor units.
 */
export function convert(minor: number, from: string, to: string, rate: number): number {
  if (from.toUpperCase() === to.toUpperCase()) return minor;
  return roundHalfEven((minor / unitOf(from)) * rate * unitOf(to));
}

/** The rate from A to B when both are known against a third currency C (ECB rates are against EUR): rate(C→B) / rate(C→A). */
export const crossRate = (fromC: number, toC: number): number => toC / fromC;

/** A percentage of an amount in basis points (825 = 8.25%), rounded half to even. */
export const percentOf = (minor: number, bp: number): number => roundHalfEven((minor * bp) / BASIS_POINTS);

/**
 * Split a total over weights so the parts add up to the total exactly: each part is rounded down, and the cents left
 * go to the parts with the largest remainders (ties to the earlier part).
 */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (sum === 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const exact = weights.map((w) => (total * w) / sum);
  const floors = exact.map((x) => Math.floor(x + EPSILON));
  const left = total - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x + EPSILON) })).sort((a, b) => b.r - a.r || a.i - b.i);
  const bonus = new Set(order.slice(0, Math.max(0, left)).map((o) => o.i));
  return floors.map((f, i) => (bonus.has(i) ? f + 1 : f));
}

/** Shows an amount for people, with the currency: 123450 USD → "$1,234.50". */
export function formatMoney(minor: number, currency: string, locale = "en-US"): string {
  const d = decimalsOf(currency);
  return new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase(), minimumFractionDigits: d, maximumFractionDigits: d }).format(minor / unitOf(currency));
}
