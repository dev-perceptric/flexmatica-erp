// New prices for many clients at once (docs/logic.md, section 28). Pure: the preview works them out, and the database checks
// each old price again before anything is sent.

export type Raise = { kind: "percent" | "amount"; /** Hundredths of a percent, or minor units. */ value: number; /** Minor units, or 0 for none. */ round: number };
export const MOST = 99_999_999;

/** One new price. Rounded to the nearest step, and never back down to the old price or below it. */
export function raised(price: number, r: Raise): number {
  if (!price || r.value <= 0) return price;
  const next = r.kind === "percent" ? Math.round((price * (10_000 + r.value)) / 10_000) : price + r.value;
  const stepped = r.round ? Math.round(next / r.round) * r.round : next;
  return Math.min(MOST, stepped > price ? stepped : r.round ? Math.floor(price / r.round + 1) * r.round : next);
}

/** The first billing day on or after `from`, for someone billed on day `anchor`. The same as billing_from in the database. */
export function firstCharge(next: string, from: string, anchor: number): string {
  if (from <= next) return next;
  const [y, m] = from.split("-").map(Number) as [number, number];
  const on = (n: number) => {
    const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + n, Math.min(anchor, last))).toISOString().slice(0, 10);
  };
  return on(0) >= from ? on(0) : on(1);
}

/** A yearly increase up to half a year after that day, or before it: two increases close together. The first one that comes. */
export function soonYearly(parts: { yearly_bp: number; raise_on: string | null }[], day: string): { bp: number; on: string } | null {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m + 6, 0)).getUTCDate();
  const until = new Date(Date.UTC(y, m + 5, Math.min(d, last))).toISOString().slice(0, 10);
  const near = parts.filter((p) => p.yearly_bp > 0 && p.raise_on && p.raise_on <= until).sort((a, b) => a.raise_on!.localeCompare(b.raise_on!))[0];
  return near ? { bp: near.yearly_bp, on: near.raise_on! } : null;
}

/** "3%", "2.5%". */
export const percent = (bp: number) => `${bp / 100}%`;
