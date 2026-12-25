import type Stripe from "stripe";
import { handleEvent } from "@/lib/server/pay";
import { isLive, stripe } from "@/lib/server/stripe";

// Stripe tells us about payments here. In Stripe: Developers, Webhooks, a Connect endpoint ("events on connected
// accounts") at <app>/api/stripe/webhook with the events handleEvent knows. An error makes Stripe send it again.
export async function POST(req: Request) {
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!s || !secret) return Response.json({ error: "Not set up" }, { status: 503 });
  let event: Stripe.Event;
  try {
    event = await s.webhooks.constructEventAsync(await req.text(), req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return Response.json({ error: "Bad signature" }, { status: 400 });
  }
  // A live Connect endpoint also hears about test payments, which our live key can't read.
  if (event.livemode !== isLive()) return Response.json({ received: true });
  try {
    await handleEvent(s, event);
    return Response.json({ received: true });
  } catch (e) {
    console.error("Stripe webhook", event.type, event.id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Try again" }, { status: 500 });
  }
}
