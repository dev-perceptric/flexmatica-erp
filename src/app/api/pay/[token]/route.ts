import { answer } from "@/lib/server/answer";
import { Refused } from "@/lib/server/db";
import { payCheck, payStart } from "@/lib/server/pay";
import { appUrl, stripe } from "@/lib/server/stripe";

/** The client's link pays its own quote. {check: true} asks where it stands; {statement, newCard} pays. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return answer(async () => {
    const b = (await req.json().catch(() => ({}))) as { check?: unknown; statement?: unknown; newCard?: unknown };
    const s = stripe();
    if (!s || !/^[0-9a-f]{64}$/.test(token)) throw new Refused("Online payment unavailable");
    if (b.check === true) return payCheck(s, token);
    if (typeof b.statement !== "string") throw new Refused("Online payment unavailable");
    return payStart(s, { token, statement: b.statement, newCard: b.newCard === true, ip: req.headers.get("x-forwarded-for"), browser: req.headers.get("user-agent"), back: `${appUrl(req)}/q/${token}/pay` });
  }, "Payment service unavailable. Please try again.");
}
