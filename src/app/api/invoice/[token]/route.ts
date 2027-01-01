import { answer } from "@/lib/server/answer";
import { billCheck, billStart } from "@/lib/server/billing";
import { bodyJson } from "@/lib/server/body";
import { Refused } from "@/lib/server/db";
import { appUrl, stripe } from "@/lib/server/stripe";

/** The client's page for one invoice. {check: true} asks where a payment stands; {statement, way, early} opens Stripe's page for a new card or bank account. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return answer(async () => {
    const b = (await bodyJson(req)) as { check?: unknown; statement?: unknown; way?: unknown; early?: unknown };
    const s = stripe();
    if (!s || !/^[0-9a-f]{64}$/.test(token)) throw new Refused("Online payment unavailable");
    if (b.check === true) return billCheck(s, "sale", token);
    if (typeof b.statement !== "string") throw new Refused("Online payment unavailable");
    return billStart(s, "sale", { token, statement: b.statement, way: String(b.way ?? "card"), early: b.early === true, ip: req.headers.get("x-forwarded-for"), browser: req.headers.get("user-agent"), back: `${appUrl(req)}/p/${token}` });
  }, "Payment service unavailable. Please try again.");
}
