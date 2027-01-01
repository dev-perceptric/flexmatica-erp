import { PLANS } from "@/lib/plan";
import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { Refused } from "@/lib/server/db";
import { choosePlan, planBack, planPortal, plansOpen } from "@/lib/server/plan";
import { appUrl, stripe } from "@/lib/server/stripe";

const UUID = /^[0-9a-f-]{36}$/;

/** What an owner does with Flexmatica's own plan: {ws, plan} chooses one, {ws, portal: true} opens Stripe's page for the card and invoices, {ws, back: true} reads Stripe again. The database checks who they are. */
export const POST = (req: Request) =>
  answer(async () => {
    const { ws, plan, portal, back } = (await bodyJson(req)) as { ws?: unknown; plan?: unknown; portal?: unknown; back?: unknown };
    const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
    if (typeof ws !== "string" || !UUID.test(ws) || !token) throw new Refused("Sign in first");
    const s = stripe();
    if (!s || !plansOpen()) throw new Refused("Plans can't be chosen yet");
    const here = `${appUrl(req)}/settings/plan`;
    if (back) return planBack(s, token, ws);
    if (portal) return planPortal(s, token, ws, here);
    const picked = PLANS.find((p) => p.id === plan);
    if (!picked) throw new Refused("Choose a plan");
    return choosePlan(s, token, ws, picked.id, here);
  }, "Couldn't reach Stripe. Please try again.");
