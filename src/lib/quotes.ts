// The rules of a quote (docs/logic.md, sections 2 and 3). The database has the last word on all of them:
// quote_totals and quote_send in db/002_quotes.sql do the same work again. No imports, so tests load it directly.

export type Every = "month" | "quarter" | "year" | "once";
export type Repeating = Exclude<Every, "once">;
/** In the order they're shown everywhere. */
export const EVERIES: readonly Every[] = ["month", "quarter", "year", "once"];
export const REPEATING: readonly Repeating[] = ["month", "quarter", "year"];
/** What follows an amount, short and in full. */
export const SHORT: Record<Every, string> = { month: "/mo", quarter: "/qtr", year: "/yr", once: "" };
export const PER: Record<Every, string> = { month: "per month", quarter: "per quarter", year: "per year", once: "one-time" };
export const EVERY_LABEL: Record<Every, string> = { month: "Monthly", quarter: "Quarterly", year: "Yearly", once: "One-time" };
/** A payment that comes back, and its next day. No day while billing is paused. */
export type Repeat = { every: Repeating; amount: number; on: string | null };
/** How a variable monthly price is worked out. The line's own `price` is the least it costs, and `most` the most. */
export type Rate = { kind: "unit"; unit: string; /** Cents. */ each: number; most: number } | { kind: "range"; most: number } | { kind: "share"; of: string; /** Hundredths of a percent. */ bp: number; most: number };
/** `price` is in cents. `picked` only matters for an optional line: whether the client added it. */
export type Line = { id: string; name: string; description: string; qty: number; price: number; every: Every; /** On a client's billing: the next day a quarterly or yearly service is charged. */ due?: string; optional: boolean; picked: boolean; /** The package it's in. Such a line is always optional, and picked together with the rest of its package. */ package?: string; /** Only on a monthly line, with a quantity of one. */ rate?: Rate; /** The service it came from, for the tasks that brings. */ service?: string; /** A tax rate of its own, in hundredths of a percent: a renewal of services with different ones. Else the quote's. */ tax_bp?: number };
/** One of the offers the client picks from. `best` is the recommended one. */
export type Pack = { id: string; name: string; text: string; best: boolean };
export type Saved = "draft" | "sent" | "viewed" | "declined" | "signed";
/** Signed but not paid yet shows as "unpaid", until the agency withdraws it. */
export type Status = Saved | "expired" | "unpaid" | "partial" | "withdrawn";
/** "day" is for a client who was moved in, and is never picked on a quote. */
export type Starts = "sign" | "first" | "day";
export type Box = { subtotal: number; tax: number; total: number };

/** The most one card payment can be: $999,999.99. */
export const MOST = 99_999_999;
/** The least Stripe takes in a currency, a little above its own number. The database has the same list: least_pay in db/055_billing_care.sql. */
const LEAST: Record<string, number> = { SEK: 300, NOK: 300, DKK: 250, PLN: 200, AED: 200, HKD: 400, MXN: 1000 };
export const leastIn = (currency = "USD") => LEAST[currency] ?? 50;
export const MAX_QTY = 9999;
export const MAX_LINES = 50;

export const MAX_PACKS = 4;

const BP = 10_000n;
const HALF = 5_000n;

/** Whether a line counts: every fixed one, and the optional ones the client added. */
export const counts = (l: Line) => !l.optional || l.picked;

/** One way of billing, such as "every month" or "once", with its own tax rounded to the cent. They are never mixed. */
export function box(lines: Line[], every: Every, taxBp: number): Box {
  const subtotal = lines.reduce((n, l) => (l.every === every && counts(l) ? n + l.qty * l.price : n), 0);
  const tax = taxesOf(lines, every, taxBp).reduce((n, t) => n + t.tax, 0);
  return { subtotal, tax, total: subtotal + tax };
}
/** The tax in it for each rate, highest first. Each is rounded to the cent by itself. */
export function taxesOf(lines: Line[], every: Every, taxBp: number): { bp: number; tax: number }[] {
  const sums = new Map<number, number>();
  for (const l of lines) if (l.every === every && counts(l)) sums.set(l.tax_bp ?? taxBp, (sums.get(l.tax_bp ?? taxBp) ?? 0) + l.qty * l.price);
  // In big numbers, so a large price times the tax rate stays exact.
  return [...sums].map(([bp, sum]) => ({ bp, tax: Number((BigInt(sum) * BigInt(bp) + HALF) / BP) })).filter((t) => t.tax).sort((a, b) => b.bp - a.bp);
}
/** Whether its services have more than one tax rate. */
export const mixedTax = (lines: Line[], taxBp: number) => new Set(lines.map((l) => l.tax_bp ?? taxBp)).size > 1;
/** One tax rate for every service. */
export const oneTax = (lines: Line[]): Line[] => lines.map((l) => { const own = { ...l }; delete own.tax_bp; return own; });

/** What the lines come to for each way of billing they use. */
export const totalsOf = (lines: Line[], taxBp: number) => EVERIES.flatMap((every) => { const { total } = box(lines, every, taxBp); return total ? [{ every, total }] : []; });
/** "$1,800.00/mo + $600.00/yr" */
export const sumWords = (list: { every: Every; total: number }[], money: (n: number) => string) => list.map((t) => `${money(t.total)}${SHORT[t.every]}`).join(" + ");
/** What the repeating lines are worth a month: a quarter counts as a third and a year as a twelfth. */
export const worthOf = (lines: Line[], taxBp: number) => box(lines, "month", taxBp).total + Math.floor((box(lines, "quarter", taxBp).total + 1) / 3) + Math.floor((box(lines, "year", taxBp).total + 6) / 12);

/** The same lines at the most they can cost. */
export const atMost = (lines: Line[]): Line[] => lines.map((l) => (l.rate ? { ...l, price: Math.max(l.price, l.rate.most) } : l));
/** How much a month can come to above its total, with tax. */
export const roomOf = (lines: Line[], taxBp: number) => box(atMost(lines), "month", taxBp).total - box(lines, "month", taxBp).total;
/** What's missing in a variable price, or null. */
export function rateProblem(l: Pick<Line, "name" | "price" | "rate">): string | null {
  const [r, name] = [l.rate, l.name.trim()];
  if (!r) return null;
  if (!l.price) return `Monthly minimum required for ${name}`;
  if (r.kind === "unit" ? !r.unit.trim() || !r.each : r.kind === "share" ? !r.of.trim() || !r.bp : false) return `Variable price required for ${name}`;
  return r.most <= l.price ? `Maximum above the minimum required for ${name}` : null;
}

/** The package that counts until the client picks one: the recommended one, else the first. */
export const firstPack = (packs: Pack[]) => (packs.find((k) => k.best) ?? packs[0])?.id;
/** The lines with one package picked. */
export const withPack = (lines: Line[], pack: string | undefined): Line[] => lines.map((l) => (l.package ? { ...l, optional: true, picked: l.package === pack } : l));
/** Which package is picked now. */
export const packOf = (lines: Line[], packs: Pack[]) => packs.find((k) => k.id === lines.find((l) => l.package && l.picked)?.package);
/** What one package comes with: its own services as fixed ones, the ones in every package, and the extras. */
export const offerOf = (lines: Line[], pack: string | undefined): Line[] => lines.filter((l) => !l.package || l.package === pack).map(({ package: own, ...l }) => (own ? { ...l, optional: false, picked: false } : l));

const nameOf = (l: Line) => `${l.qty} ${l.name.trim().toLowerCase()}`;
/** How much a year of a package costs less than the same services paid monthly in another one, or 0. */
export function savingOf(lines: Line[], pack: string): number {
  const mine = lines.filter((l) => l.package === pack && l.every === "year" && l.name.trim());
  if (!mine.length) return 0;
  const others = [...new Set(lines.map((l) => l.package))].filter((k) => k && k !== pack);
  const saved = others.map((k) => {
    const monthly = mine.map((l) => lines.find((x) => x.package === k && x.every === "month" && !x.rate && nameOf(x) === nameOf(l)));
    return monthly.every(Boolean) ? monthly.reduce((n, x, i) => n + x!.qty * (x!.price * 12 - mine[i]!.price), 0) : 0;
  });
  return Math.max(0, ...saved);
}

/** What a package costs and comes with, before tax and without extras. */
export function packFacts(lines: Line[], pack: string) {
  const offer = offerOf(lines, pack).filter((l) => !l.optional);
  return { totals: totalsOf(offer, 0), /** Above the month, for variable prices. */ room: roomOf(offer, 0), /** A year of it less than the same services by the month. */ saves: savingOf(lines, pack), items: offer.filter((l) => l.name.trim()).map((l) => (l.qty > 1 ? `${l.qty} × ${l.name.trim()}` : l.name.trim())) };
}

const newPack = (name: string, from: Partial<Pack> = {}): Pack => ({ id: `p-${crypto.randomUUID().slice(0, 8)}`, text: "", best: false, ...from, name });
const fresh = (l: Line, pack: string): Line => ({ ...l, id: crypto.randomUUID().slice(0, 8), optional: true, picked: false, package: pack });
type Offers = { lines: Line[]; packages: Pack[] };
const settled = (o: Offers): Offers => ({ ...o, lines: withPack(o.lines, firstPack(o.packages)) });
export const settle = (lines: Line[], packages: Pack[]) => settled({ lines, packages });

/** One price becomes three packages that start with its services. Extras stay for all of them. */
export function toPacks(lines: Line[]): Offers {
  const packages = [newPack("Basic"), newPack("Standard", { best: true }), newPack("Premium")];
  const [fixed, extras] = [lines.filter((l) => !l.optional), lines.filter((l) => l.optional)];
  // Too many for three copies: the first package gets them.
  const into = fixed.length * 3 + extras.length > MAX_LINES ? packages.slice(0, 1) : packages;
  return settle([...into.flatMap((k) => fixed.map((l) => fresh(l, k.id))), ...extras], packages);
}
/** Back to one price, with the services of one package. */
export const toSingle = (lines: Line[], pack: string | undefined): Offers => ({ lines: offerOf(lines, pack), packages: [] });
/** Another quote's offers with ids of their own. */
export function copyOffers({ lines, packages }: Offers): Offers {
  const made = packages.map((k) => newPack(k.name, { text: k.text, best: k.best }));
  return settle(lines.map((l) => ({ ...l, id: crypto.randomUUID().slice(0, 8), picked: false, ...(l.package ? { package: made[packages.findIndex((k) => k.id === l.package)]!.id } : {}) })), made);
}
/** A copy of a package right after it, or an empty one at the end. */
export function addPack({ lines, packages }: Offers, from?: string): Offers & { id: string } {
  const at = packages.findIndex((k) => k.id === from);
  const pack = newPack(at < 0 ? "" : `${packages[at]!.name} copy`.trim().slice(0, 60), at < 0 ? {} : { text: packages[at]!.text });
  const next = at < 0 ? [...packages, pack] : [...packages.slice(0, at + 1), pack, ...packages.slice(at + 1)];
  return { ...settle(at < 0 ? lines : [...lines, ...lines.filter((l) => l.package === from).map((l) => fresh(l, pack.id))], next), id: pack.id };
}

/** Twelve months at once, less a discount in hundredths of a percent. A price without cents stays one. */
export function yearPrice(price: number, bp: number): number {
  const unit = price % 100 ? 1 : 100;
  return Math.min(MOST, Math.round((price * 12 * (10_000 - bp)) / 10_000 / unit) * unit);
}
export const canPayYearly = (l: Line) => l.every === "month" && !l.rate && !(l.optional && !l.package);
/** The same services paid by the year, as a package beside the monthly one. A single price becomes those two packages. */
export function addYearly(o: Offers, from: string | undefined, bp: number): Offers & { id: string } {
  const packages = o.packages.length ? o.packages : [newPack("Monthly", { best: true })];
  const base = packages.find((k) => k.id === from) ?? packages[0]!;
  const lines = o.packages.length ? o.lines : o.lines.map((l) => (l.optional ? l : { ...l, optional: true, package: base.id }));
  const name = base.name.trim() || "Package";
  const made = newPack(/\bmonthly\b/i.test(name) ? name.replace(/\bmonthly\b/i, (m) => (m[0] === "M" ? "Yearly" : "yearly")) : `${name} yearly`.slice(0, 60), { text: base.text });
  const own = lines.filter((l) => l.package === base.id).map((l) => fresh(canPayYearly(l) ? { ...l, every: "year", price: yearPrice(l.price, bp) } : l, made.id));
  const at = packages.indexOf(base) + 1;
  return { ...settle([...lines, ...own], [...packages.slice(0, at), made, ...packages.slice(at)]), id: made.id };
}

/** A date passes at the end of that day in the agency's time zone. */
export const todayIn = (timeZone: string, now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** `half` is set while the first of two people has signed. */
export function statusOf(q: { status: Saved; expires_on: string | null; paid_at: string | null; withdrawn_at?: string | null; half?: unknown }, today: string): Status {
  if (q.status === "signed") return q.paid_at ? "signed" : q.withdrawn_at ? "withdrawn" : "unpaid";
  return (q.status === "sent" || q.status === "viewed") && q.expires_on && q.expires_on < today ? "expired" : (q.status === "sent" || q.status === "viewed") && q.half ? "partial" : q.status;
}

/** A quote with no date of its own ends this many days after it is sent. */
export const OPEN_DAYS = 30;

/** The ways of billing and their totals, in the same words on every screen, the client's page and the PDF. */
export const BOX: Record<Every, { title: string; total: string }> = {
  month: { title: "Monthly services", total: "Monthly total" },
  quarter: { title: "Quarterly services", total: "Quarterly total" },
  year: { title: "Yearly services", total: "Yearly total" },
  once: { title: "One-time services", total: "One-time total" },
};

export const NO_STRIPE = "Stripe connection required";

export const NEED = { signer: "Signatory with an email address required", title: "Quote title required", service: "Service required", stripe: NO_STRIPE };
/** Everything an unfinished quote still lacks, in the order of the editor, so Send can point at all of it at once. */
export const needsOf = (q: { title: string; lines: unknown[] }, signerEmail: string | null | undefined, stripe: boolean): string[] => [!signerEmail && NEED.signer, !q.title.trim() && NEED.title, !q.lines.length && NEED.service, !stripe && NEED.stripe].filter((x) => typeof x === "string");

/** Why a quote can't be sent yet, or null when it can. */
export function blocked(q: { title: string; lines: Line[]; packages?: Pack[]; tax_bp: number; yearly_bp?: number; expires_on: string | null; currency?: string }, signerEmail: string | null | undefined, today: string, stripe: boolean, failing = false): string | null {
  if (!signerEmail) return NEED.signer;
  if (!q.title.trim()) return NEED.title;
  if (!q.lines.length) return NEED.service;
  if (q.lines.some((l) => !l.name.trim())) return "Service name required";
  for (const l of q.lines) {
    const why = rateProblem(l);
    if (why) return why;
  }
  if (q.yearly_bp && q.lines.some((l) => l.rate) && !q.lines.some((l) => l.every !== "once" && !l.rate)) return "A yearly increase needs a fixed recurring price";
  const packs = q.packages ?? [];
  if (packs.some((k) => !k.name.trim())) return "Package name required";
  // Every offer has to be one a client can pay.
  for (const k of packs.length ? packs : [null]) {
    if (k && !q.lines.some((l) => l.package === k.id)) return `Service required in ${k.name.trim()}`;
    const fixed = offerOf(q.lines, k?.id).map((l) => ({ ...l, picked: false }));
    if (!fixed.some((l) => !l.optional && l.price > 0)) return k ? `Price required in ${k.name.trim()}` : "At least one included service with a price required";
    if (EVERIES.map((e) => box(fixed, e, q.tax_bp).total).some((n) => n > 0 && n < leastIn(q.currency))) return "Total below the card payment minimum";
    const all = atMost(fixed.map((l) => ({ ...l, optional: false })));
    if (totalsOf(all, q.tax_bp).reduce((n, t) => n + t.total, 0) > MOST) return "Total above the card payment limit";
  }
  if (q.expires_on && q.expires_on < today) return "Expiry date in the past";
  if (!stripe) return NO_STRIPE;
  if (failing) return "Unpaid invoice on this client";
  return null;
}

export const newLine = (every: Every, { rate, ...from }: Omit<Partial<Line>, "rate"> & { rate?: Rate | null } = {}): Line => ({ id: crypto.randomUUID().slice(0, 8), name: "", description: "", qty: 1, price: 0, optional: false, picked: false, ...from, every, ...(rate ? { rate } : {}) });

/** A line for one of the agency's saved services. It names the service, so its tasks follow once the quote is paid. */
export const serviceLine = (s: { id: string; name: string; description: string; price: number; every: Every; rate?: Rate | null }, more: Omit<Partial<Line>, "rate"> = {}): Line => newLine(s.every, { name: s.name, description: s.description, price: s.price, rate: s.rate, service: s.id, ...more });

/** Included services without a price: the client gets them for nothing, which someone may not have meant. */
export const freeLines = (lines: Line[]) => [...new Set(lines.filter((l) => !l.price && !l.rate && l.name.trim()).map((l) => l.name.trim()))];
/** What one line costs, in words. Work that comes with the rest is "Included", and an extra without a price is free. */
export const priceWords = (l: Line, money: (n: number) => string) => (l.price || l.rate ? money(l.qty * l.price) : l.optional && !l.package ? "Free" : "Included");
/** Recurring services on a quote that the client pays for already, by name. Signed as they are, they'd be charged twice. */
export function paidTwice(lines: Line[], running: Pick<Line, "name" | "every">[]): string[] {
  const has = new Set(running.filter((l) => l.every !== "once").map((l) => l.name.trim().toLowerCase()));
  return [...new Set(lines.filter((l) => l.every !== "once" && has.has(l.name.trim().toLowerCase())).map((l) => l.name.trim()))];
}
/** The lines and the package a client picked before, when they still are on the quote. */
export function pickedBefore(q: { version: number; lines: Line[]; packages: Pack[] }, asked: string | null): { extras: string[]; pack: string | undefined } | null {
  const [version, ...ids] = (asked ?? "").split(".");
  if (!asked || Number(version) !== q.version) return null;
  return { extras: q.lines.filter((l) => l.optional && !l.package && ids.includes(l.id)).map((l) => l.id), pack: q.packages.find((k) => ids.includes(k.id))?.id };
}
/** How those choices are written in an address. They only count for the version they were made on. */
export const pickWords = (version: number, ids: string[]) => [version, ...ids].join(".");

/** A typed percentage ("8.25", "8,25%") in hundredths of a percent, or null when it isn't one from 0 to 100. */
export function toBp(text: string): number | null {
  const t = text.trim().replace("%", "").replace(",", ".").trim();
  if (!t) return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const bp = Math.round(Number(t) * 100);
  return bp <= 10_000 ? bp : null;
}
export const fromBp = (bp: number) => String(bp / 100);

/** When the recurring charges start, in the words the client reads. */
export const startWords = (starts: Starts) => (starts === "sign" ? "Signature date" : starts === "day" ? "Agreed date" : "First of the following month");
export const stayWords = (months: number) => (months ? `${months} months` : "No minimum");
