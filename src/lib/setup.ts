// The setup guide's rules without a screen (docs/logic.md, section 18), so they're easy to test.
import type { Every } from "./quotes.ts";

export const STEPS = ["role", "size", "agency", "brand", "services", "payments", "availability", "team"] as const;
export type Step = (typeof STEPS)[number] | "done";
export type Saved = { step: Step; services: string[] };

type Choice<T extends string> = { value: T; label: string };
const list = <T extends string>(all: [T, string][]): Choice<T>[] => all.map(([value, label]) => ({ value, label }));
export const ROLES = list([
  ["founder", "Founder"], ["ceo", "CEO"], ["cmo", "CMO"],
  ["marketing", "Marketing manager"], ["account", "Account manager"], ["operations", "Operations manager"],
  ["specialist", "Specialist"], ["freelancer", "Freelancer"], ["other", "Other"],
]);
export const TEAMS = list([["1", "Just me"], ["2-5", "2–5"], ["6-10", "6–10"], ["11-25", "11–25"], ["26-50", "26–50"], ["51+", "51+"]]);
export const CLIENTS = list([["0", "None yet"], ["1-10", "1–10"], ["11-25", "11–25"], ["26-50", "26–50"], ["51-100", "51–100"], ["101+", "101+"]]);
export const FOCUS = list([["full", "Full service"], ["ads", "Paid advertising"], ["content", "Content"], ["seo", "SEO"], ["social", "Social media"], ["web", "Web design"], ["other", "Other"]]);
/** The specialty of an agency that hasn't picked one. */
export const ANY: NonNullable<Profile["focus"]> = "full";
/** What's kept in workspaces.profile: the owner's role and their agency's size and specialty. Anything can be left out. */
export type Profile = Partial<{ role: (typeof ROLES)[number]["value"]; team: (typeof TEAMS)[number]["value"]; clients: (typeof CLIENTS)[number]["value"]; focus: (typeof FOCUS)[number]["value"] }>;
export function readProfile(raw: unknown): Profile {
  const all = { role: ROLES, team: TEAMS, clients: CLIENTS, focus: FOCUS } as Record<string, Choice<string>[]>;
  const from = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(Object.keys(all).filter((k) => all[k]!.some((c) => c.value === from[k])).map((k) => [k, from[k]])) as Profile;
}
/** The title that goes under the owner's name on a contract. */
export const titleOf = (p: Profile) => (p.role && p.role !== "other" && p.role !== "freelancer" ? ROLES.find((r) => r.value === p.role)!.label : "");

/** What's kept in workspaces.setup. Null when the guide is over. */
export function readSetup(raw: unknown): Saved | null {
  if (!raw || typeof raw !== "object") return null;
  const { step, services } = raw as { step?: unknown; services?: unknown };
  const known = ([...STEPS, "done"] as string[]).includes(step as string);
  return { step: known ? (step as Step) : "role", services: Array.isArray(services) ? services.filter((s): s is string => typeof s === "string").slice(0, 9) : [] };
}
/** The steps this agency gets: no payments where Stripe isn't available, no team for someone on their own. */
export const stepsFor = (stripe: boolean, team?: Profile["team"]) => STEPS.filter((s) => (stripe || s !== "payments") && (team !== "1" || s !== "team"));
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
/** For an agency whose website doesn't list its services, by specialty. */
export const STARTERS: Record<NonNullable<Profile["focus"]>, string[]> = {
  seo: ["SEO retainer", "Local SEO", "Content marketing", "Link building", "SEO audit"],
  ads: ["Google Ads management", "Meta Ads management", "Landing page design", "Reporting", "Ads audit"],
  social: ["Social media management", "Content creation", "Community management", "Influencer marketing", "Social media audit"],
  content: ["Content marketing", "Blog writing", "Email newsletters", "Video production", "Content audit"],
  web: ["Website design", "Website maintenance", "Hosting", "Landing page design", "Website audit"],
  full: ["Marketing retainer", "SEO", "Paid advertising", "Social media management", "Website design"],
  other: ["Monthly retainer", "Consulting", "Reporting", "Strategy workshop", "Audit"],
};

export type Row = { key: string; id?: string; on: boolean; name: string; every: Every; price: number };
/** The list to start from: what's saved already, then the website's services, else the usual ones. Prices are never guessed. */
export function firstRows(saved: { id: string; name: string; every: Every; price: number }[], found: string[], focus: Profile["focus"] = ANY): Row[] {
  const have = new Set(saved.map((s) => s.name.trim().toLowerCase()));
  const more = (found.length ? found : saved.length ? [] : STARTERS[focus]).filter((n) => !have.has(n.toLowerCase()));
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
