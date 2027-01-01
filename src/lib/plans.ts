import { formatMoney } from "./books/money.ts";
import { addDays, box, leastIn, offerOf, type Line, type Pack } from "./quotes.ts";
import { fmtDay } from "./format.ts";

// Payment plans (docs/logic.md, section 26): one-time work paid in 2 to 12 payments. The database does the same sums and has the
// last word (db/025_plans.sql, and db/026_quote_plans.sql for quotes). Pure, so tests load it directly.

/** One payment. Without a percent or an amount it shares what the others leave. The first is always due at the start, and
 *  the last one always shares, so a plan adds up to the total. `on` is a real day once it's sent. */
export type Part = { id: string; name: string; percent?: number; amount?: number; when: "start" | "days" | "months" | "date" | "done"; n?: number; on?: string | null; done_at?: string };
export type Plan = Part[];
export const MOST_PARTS = 12;

/** What each payment comes to. Halves of a cent go up, and the last one takes the rest. */
export function planSums(plan: Plan, total: number): number[] {
  const fixed = plan.map((p) => (p.percent !== undefined ? Math.floor((total * p.percent + 50) / 100) : p.amount));
  const rest = total - fixed.reduce<number>((n, x) => n + (x ?? 0), 0);
  const k = fixed.filter((x) => x === undefined).length;
  const each = Math.trunc((2 * rest + k) / (2 * k));
  return fixed.map((x, i) => x ?? (i === plan.length - 1 ? rest - each * (k - 1) : each));
}

/** The same day some months later, or the last day of a shorter month. */
export function monthsOn(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
/** The day of a payment, counted from the first one. Null when it waits for the work, or has no date yet. */
export const dayOf = (p: Part, first: string): string | null => (p.when === "start" ? first : p.when === "days" ? addDays(first, p.n ?? 0) : p.when === "months" ? monthsOn(first, p.n ?? 0) : p.when === "date" ? (p.on ?? null) : null);
export const waits = (p: Part) => p.when === "done";

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
/** When a payment is due, in words. With `first`, the day the first one is due, as a real date. */
export function whenWords(p: Part, start: string, first?: string): string {
  if (p.when === "done") return "On completion";
  if (p.when === "start" && !first) return start;
  const day = first ? dayOf(p, first) : p.when === "date" ? p.on : null;
  if (day) return fmtDay(day, { year: true });
  return p.when === "date" ? "Date" : `After ${count(p.n ?? 0, p.when === "days" ? "day" : "month")}`;
}

// Starting points ------------------------------------------------------------------------------------------------------------

export type Kind = "half" | "monthly" | "steps";
export const KINDS: Record<Kind, string> = { half: "Half and half", monthly: "Monthly", steps: "Milestones" };
const nextId = (plan: Plan) => `p${Math.max(0, ...plan.map((p) => Number(p.id.slice(1)) || 0)) + 1}`;
export function starter(kind: Kind, n = 3): Plan {
  if (kind === "half") return [{ id: "p1", name: "Deposit", percent: 50, when: "start" }, { id: "p2", name: "Balance", when: "done" }];
  if (kind === "steps") return [{ id: "p1", name: "Deposit", percent: 40, when: "start" }, { id: "p2", name: "Design approved", percent: 30, when: "done" }, { id: "p3", name: "Launch", when: "done" }];
  return Array.from({ length: n }, (_, i): Part => ({ id: `p${i + 1}`, name: `Payment ${i + 1}`, ...(i ? { when: "months", n: i } : { when: "start" }) }));
}
/** A payment without some of what it says. */
export function without(p: Part, ...keys: ("percent" | "amount" | "n" | "on" | "done_at")[]): Part {
  const left = { ...p };
  for (const k of keys) delete left[k];
  return left;
}
/** Which starting point a plan still is. */
export function kindOf(plan: Plan): Kind | null {
  const free = plan.every((p) => p.percent === undefined && p.amount === undefined);
  if (free && plan.every((p, i) => (i ? p.when === "months" && p.n === i : true))) return "monthly";
  if (plan.length === 2 && plan[0]!.percent === 50 && plan[1]!.when === "done") return "half";
  return plan.some((p) => p.when === "done") ? "steps" : null;
}
/** One more payment at the end, going on the way the last one does. The one before it keeps its share. */
export function addPart(plan: Plan): Plan {
  const last = plan.at(-1)!;
  return [...plan, { id: nextId(plan), name: `Payment ${plan.length + 1}`, ...(last.when === "months" && (last.n ?? 0) < 24 ? { when: "months" as const, n: last.n! + 1 } : { when: "done" as const }) }];
}
/** Without one payment. The new last one takes what's left. */
export function dropPart(plan: Plan, id: string): Plan {
  return plan.filter((p) => p.id !== id).map((p, i, all) => (i === all.length - 1 ? share(p) : p));
}
export const share = (p: Part): Part => without(p, "percent", "amount");
/** One payment due at another time: only what that kind of time needs is kept. */
export const timed = (p: Part, when: Part["when"], more: { n?: number; on?: string | null } = {}): Part => ({ ...without(p, "n", "on"), when, ...more });

/** Why nobody can agree to this plan yet, or null. `first`: the day the first payment is due. The words are the database's. */
export function planBlocked(plan: Plan, total: number, first: string, currency?: string): string | null {
  if (!plan.length) return null;
  if (plan.some((p) => !p.name.trim())) return "Payment name required";
  if (plan.some((p) => p.when === "date" && !p.on)) return "Payment date required";
  const sums = planSums(plan, total);
  if (sums.at(-1)! <= 0) return "Payments above the total";
  if (sums.some((n) => n < leastIn(currency))) return "Payment below the card payment minimum";
  if (plan.some((p) => p.when === "date" && p.on! <= first)) return "Payment dates after the first payment required";
  return null;
}

/** Why a quote with this plan can't be sent, or null. It has to fit every package. Extras only add to the last payment, so
 *  what's fixed is the least there can be; when all the one-time work is optional, that's the smallest of it. */
export function quotePlanBlocked(plan: Plan, q: { lines: Line[]; packages: Pack[]; tax_bp: number; currency?: string }, today: string): string | null {
  if (!plan.length) return null;
  for (const k of q.packages.length ? q.packages : [null]) {
    const once = offerOf(q.lines, k?.id).filter((l) => l.every === "once" && l.price > 0);
    const sum = (of: Line[]) => box(of.map((l) => ({ ...l, optional: false })), "once", q.tax_bp).total;
    const fixed = once.filter((l) => !l.optional);
    const least = fixed.length ? sum(fixed) : once.length ? Math.min(...once.map((l) => sum([l]))) : 0;
    const why = least ? planBlocked(plan, least, today, q.currency) : null;
    if (why) return k && /total|minimum/.test(why) ? `${why} in ${k.name.trim()}` : why;
  }
  return null;
}

/** When one-time work is paid, in the words of a contract. The database writes the same for real (plan_words). */
export function scheduleWords(plan: Plan, total: number, currency: string): string {
  if (!total) return "None";
  const sums = plan.length ? planSums(plan, total) : [total];
  const alone = plan.filter(waits).length === 1;
  const parts = sums.map((n, i) => {
    const p = plan[i];
    const when = !p || !i ? " at signing" : p.when === "date" ? ` on ${new Date(`${p.on}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" })}` : p.when === "done" ? (alone ? " when the work is complete" : ` for “${p.name}” when that work is complete`) : ` ${count(p.n ?? 0, p.when === "days" ? "day" : "month")} after the first payment`;
    return `${formatMoney(n, currency)}${when}`;
  });
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]!;
}

/** What one payment is called. An invoice paid at once has no plan, and its payment no name. */
export const partName = (plan: Plan, part: number) => plan[part - 1]?.name ?? "Payment";
