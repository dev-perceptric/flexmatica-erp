import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { isJob } from "@/lib/server/job";
import { runPlans } from "@/lib/server/plan";
import { stripe } from "@/lib/server/stripe";

/** Looks after Flexmatica's own plans once. The app does this by itself (src/instrumentation.ts); this is for tests and by hand. */
export async function POST(req: Request) {
  const s = stripe();
  if (!s || !isJob(req)) return new Response(null, { status: 404 });
  const { now } = (await bodyJson(req)) as { now?: string };
  return answer(() => runPlans(s, now && process.env.STRIPE_API ? new Date(now).toISOString() : undefined), "Plans failed");
}
