import { answer } from "@/lib/server/answer";
import { runBilling } from "@/lib/server/billing";
import { bodyJson } from "@/lib/server/body";
import { isJob } from "@/lib/server/job";
import { stripe } from "@/lib/server/stripe";

/** Runs the monthly job once. The app does this by itself (src/instrumentation.ts); this is for tests and by hand. */
export async function POST(req: Request) {
  const s = stripe();
  if (!s || !isJob(req)) return new Response(null, { status: 404 });
  const { now } = (await bodyJson(req)) as { now?: string };
  // Another date only works with the stand-in for Stripe, never with real cards.
  return answer(() => runBilling(s, now && process.env.STRIPE_API ? new Date(now) : undefined), "Billing failed");
}
