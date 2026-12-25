import { createHash, timingSafeEqual } from "node:crypto";
import { answer } from "@/lib/server/answer";
import { runBilling } from "@/lib/server/billing";
import { stripe } from "@/lib/server/stripe";

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/** Runs the monthly job once. The app does this by itself (src/instrumentation.ts); this is for tests and by hand. */
export async function POST(req: Request) {
  const secret = process.env.JOB_SECRET?.trim();
  const s = stripe();
  if (!secret || !s || !same(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return new Response(null, { status: 404 });
  const { now } = (await req.json().catch(() => ({}))) as { now?: string };
  // Another date only works with the stand-in for Stripe, never with real cards.
  return answer(() => runBilling(s, now && process.env.STRIPE_API ? new Date(now) : undefined), "Billing failed");
}
