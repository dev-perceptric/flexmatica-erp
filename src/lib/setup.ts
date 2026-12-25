// The setup guide's rules without a screen (docs/logic.md, section 18), so they're easy to test.
import type { Every } from "./quotes.ts";

export const STEPS = ["agency", "brand", "services", "payments", "availability", "team"] as const;
export type Step = (typeof STEPS)[number] | "done";
export type Saved = { step: Step; services: string[] };

/** What's kept in workspaces.setup. Null when the guide is over. */
export function readSetup(raw: unknown): Saved | null {
  if (!raw || typeof raw !== "object") return null;
  const { step, services } = raw as { step?: unknown; services?: unknown };
  const known = ([...STEPS, "done"] as string[]).includes(step as string);
  return { step: known ? (step as Step) : "agency", services: Array.isArray(services) ? services.filter((s): s is string => typeof s === "string").slice(0, 9) : [] };
}
/** The steps this agency gets: no payments where Stripe isn't available. */
export const stepsFor = (stripe: boolean) => STEPS.filter((s) => stripe || s !== "payments");
export const after = (step: Step, steps: readonly Step[]): Step => steps[steps.indexOf(step) + 1] ?? "done";
export const before = (step: Step, steps: readonly Step[]): Step | null => steps[steps.indexOf(step) - 1] ?? null;

const FREE = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|mac|proton|protonmail|pm|aol|gmx|mail|zoho|yandex|fastmail|hey|tutanota|tuta|web|qq|163|126|naver)\./;
/** A work email's agency: "ana@bright-search.co.uk" is Bright Search at bright-search.co.uk. Nothing for a personal address. */
export function guessAgency(email: string): { name: string; site: string } {
  const host = (email.trim().toLowerCase().split("@")[1] ?? "").replace(/\.$/, "");
  if (!host.includes(".")) return { name: "", site: "" };
  const parts = host.split(".");
  const own = parts.slice(parts.length > 2 && /^(co|com|org|net|ac|gov|edu)$/.test(parts.at(-2)!) ? -3 : -2);
  if (FREE.test(own.join("."))) return { name: "", site: "" };
  return { name: own[0]!.split(/[-_]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" "), site: own.join(".") };
}

export const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "SGD", "CHF", "SEK", "NOK", "DKK", "PLN", "AED", "INR", "JPY", "HKD", "MXN", "BRL", "ZAR"];
const MONEY: [RegExp, string][] = [
  [/^Europe\/(London|Belfast|Jersey|Guernsey|Isle_of_Man)$/, "GBP"],
  [/^Europe\/(Amsterdam|Athens|Berlin|Bratislava|Brussels|Dublin|Helsinki|Lisbon|Ljubljana|Luxembourg|Madrid|Malta|Monaco|Paris|Riga|Rome|Tallinn|Vienna|Vilnius|Zagreb|Busingen)$|^Atlantic\/(Canary|Madeira)$/, "EUR"],
  [/^Europe\/(Zurich|Vaduz)$/, "CHF"], [/^Europe\/Stockholm$/, "SEK"], [/^Europe\/Oslo$/, "NOK"], [/^Europe\/Copenhagen$/, "DKK"], [/^Europe\/Warsaw$/, "PLN"],
  [/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Moncton|Montreal|Calgary)$/, "CAD"], [/^America\/(Mexico_City|Monterrey|Tijuana|Cancun|Merida|Chihuahua)$/, "MXN"], [/^America\/(Sao_Paulo|Bahia|Fortaleza|Recife|Manaus|Belem)$/, "BRL"],
  [/^Australia\//, "AUD"], [/^Pacific\/Auckland$/, "NZD"], [/^Asia\/Singapore$/, "SGD"], [/^Asia\/Dubai$/, "AED"], [/^Asia\/(Kolkata|Calcutta)$/, "INR"], [/^Asia\/Tokyo$/, "JPY"], [/^Asia\/Hong_Kong$/, "HKD"], [/^Africa\/Johannesburg$/, "ZAR"],
];
export const guessCurrency = (zone: string) => MONEY.find(([where]) => where.test(zone))?.[1] ?? "USD";

/** Work that ends is billed once; the rest is monthly. */
export const guessEvery = (name: string): Every => (/\b(audit|migrat\w*|website|web (design|development)|redesign|landing page|branding|logo|workshop|training|setup|set-up|onboarding|strategy session|build)\b/i.test(name) ? "once" : "month");
/** For an agency whose website doesn't list its services. */
export const STARTERS = ["SEO retainer", "Local SEO", "Content marketing", "Link building", "SEO audit"];

export type Row = { key: string; id?: string; on: boolean; name: string; every: Every; price: number };
/** The list to start from: what's saved already, then the website's services, else the usual ones. Prices are never guessed. */
export function firstRows(saved: { id: string; name: string; every: Every; price: number }[], found: string[]): Row[] {
  const have = new Set(saved.map((s) => s.name.trim().toLowerCase()));
  const more = (found.length ? found : saved.length ? [] : STARTERS).filter((n) => !have.has(n.toLowerCase()));
  return [...saved.map((s) => ({ key: s.id, id: s.id, on: true, name: s.name, every: s.every, price: s.price })), ...more.map((name, i) => ({ key: `new-${i}`, on: false, name, every: guessEvery(name), price: 0 }))];
}
/** The first row that can't be saved yet, and what it needs. */
export function rowProblem(rows: Row[]): { key: string; need: "name" | "price" } | null {
  for (const r of rows) if (r.on) {
    if (!r.name.trim()) return { key: r.key, need: "name" };
    if (r.price < 1) return { key: r.key, need: "price" };
  }
  return null;
}

/** Addresses typed with commas, spaces or lines between them: each once, never your own, ten at most. What isn't one comes back too. */
export function parseEmails(text: string, own: string): { good: string[]; bad: string[] } {
  const all = [...new Set(text.toLowerCase().split(/[\s,;]+/).map((e) => e.replace(/^<|>$/g, "")).filter((e) => e && e !== own.trim().toLowerCase()))];
  const ok = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s.]+$/.test(e) && e.length <= 254;
  return { good: all.filter(ok).slice(0, 10), bad: all.filter((e) => !ok(e)) };
}
