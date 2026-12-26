import "server-only";
import { canTakePayments } from "@/lib/countries";
import { rpc } from "./db";
import { mailConfig } from "./mailConfig";

// Tells Claritia what happened to the people who use Flexmatica (db/021_told.sql). Its workflows send the onboarding emails
// from that: the welcome, the setup steps still open, the first payment.

type Due = { user: string; email: string; event: string; facts: Record<string, string | number> | null; country: string | null; key: string };

/** Claritia takes 120 of these a minute. */
const APART = 500;
const HOUR = 3_600_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let quietUntil = 0;

/** Tells everything there is to tell by a moment. Answers how many it told. */
export async function tell(now: Date): Promise<number> {
  const c = mailConfig();
  if (!c || Date.now() < quietUntil) return 0;
  let told = 0;
  for (const d of await rpc<Due[]>("told_due", { p_now: now.toISOString() })) {
    // Nobody is asked to connect Stripe where Stripe has no accounts.
    const fields = d.facts && d.facts.stripe_connected === "no" && d.country && !canTakePayments(d.country) ? { ...d.facts, stripe_connected: "unavailable" } : (d.facts ?? {});
    const res = await fetch(`${c.api}/api/v1/events`, {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/json", "Idempotency-Key": d.key },
      body: JSON.stringify({ event: d.event, email: d.email, properties: d.facts ? { agency: d.facts.agency } : {}, fields, add_contact: true, consent: "soft_opt_in" }),
    });
    if (!res.ok) {
      const said = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      console.error("Workflow event", d.event, `${said?.error?.code ?? res.status}: ${said?.error?.message ?? "no reason given"}`);
      // The key, the plan, a paused workflow or a field that isn't there yet, not this person: everyone else would hear the same.
      if (said?.error?.code === "unknown_field" || res.status === 401 || res.status === 403 || res.status === 409 || res.status === 429) {
        quietUntil = Date.now() + Math.min(HOUR, Number(res.headers.get("retry-after")) * 1000 || HOUR);
        return told;
      }
      if (res.status >= 500) return told;
    } else told++;
    // One Claritia won't take is told too: asking again gets the same answer.
    await rpc("told_done", { p_user: d.user, p_event: d.event, p_facts: d.facts });
    await wait(APART);
  }
  return told;
}

/** Tells what's new once a minute, for as long as the server is up. */
export function keepTelling(): void {
  if (!mailConfig()) return;
  const go = async () => {
    await tell(new Date()).catch((e) => console.error("Workflow event", e instanceof Error ? e.message : e));
    setTimeout(() => void go(), 60_000).unref();
  };
  void go();
}
