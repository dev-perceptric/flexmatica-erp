// Flexmatica's own plans (docs/logic.md, section 51). db/054_plans.sql keeps the limits, and the website shows the same
// names and prices: a test compares the three.

export type PlanId = "solo" | "agency" | "studio";
export type PlanPart = "time" | "workload" | "rules" | "clients" | "roles" | "private";
export type Plan = { id: PlanId; name: string; /** US dollars a month. */ price: number; seats: number; text: string; gives: string[] };

export const PLANS: Plan[] = [
  { id: "solo", name: "Solo", price: 49, seats: 2, text: "For freelancers and new agencies", gives: ["Unlimited clients and projects", "Proposals, contracts and follow-ups", "Monthly billing and invoices", "ChatGPT and Claude access"] },
  { id: "agency", name: "Agency", price: 129, seats: 10, text: "For most agencies", gives: ["Everything in Solo", "Time tracking and workload", "Automations", "Client pages and requests"] },
  { id: "studio", name: "Studio", price: 249, seats: 30, text: "For larger teams", gives: ["Everything in Agency", "Your own roles", "Private projects", "Priority support"] },
];
export const planOf = (id: string | null | undefined) => PLANS.find((p) => p.id === id) ?? null;

/** What plan_now in the database says about an agency. */
export type PlanNow = {
  state: "off" | "gift" | "active" | "late" | "trial" | "ended";
  /** The plan whose limits count. */
  plan: PlanId;
  /** The plan they picked, if they ever did. */
  chosen: PlanId | null;
  ends: string | null;
  cancels: boolean;
  paid: boolean;
  billed: boolean;
  /** Chosen during the trial, and nothing paid yet. */
  free: boolean;
  people: number;
  seats: number;
};

const FROM: Record<PlanPart, PlanId> = { time: "agency", workload: "agency", rules: "agency", clients: "agency", roles: "studio", private: "studio" };
/** The plan a part starts with. */
export const planFor = (part: PlanPart) => planOf(FROM[part])!;
export const planHas = (now: PlanNow | null | undefined, part: PlanPart) => !now || PLANS.findIndex((p) => p.id === now.plan) >= PLANS.findIndex((p) => p.id === FROM[part]);

/** Whole days until a moment, and never fewer than one while it's still ahead. */
export const daysLeft = (iso: string, now = Date.now()) => Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000));

/** The line above every screen, or null when there's nothing to say. A trial is only mentioned in its last five days. */
export function planLine(p: PlanNow | null | undefined, now = Date.now()): string | null {
  if (p?.state === "late") return "Your last payment for Flexmatica didn't go through.";
  if (p?.state === "ended") return "Your trial or plan has ended. Everything is still here, and your clients' payments continue.";
  if (p?.state !== "trial" || !p.ends) return null;
  const n = daysLeft(p.ends, now);
  return n > 5 ? null : `Your trial ends in ${n} ${n === 1 ? "day" : "days"}.`;
}
