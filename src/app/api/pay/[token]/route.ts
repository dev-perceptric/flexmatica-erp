import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { Refused } from "@/lib/server/db";
import { payCheck, payStart } from "@/lib/server/pay";
import { appUrl, stripe } from "@/lib/server/stripe";

/** The client's link pays its own quote. {check: true} asks where it stands; {statement, way} pays: with what they saved, a bank account or a card. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return answer(async () => {
    const b = (await bodyJson(req)) as { check?: unknown; statement?: unknown; way?: unknown };
    const s = stripe();
    if (!s || !/^[0-9a-f]{64}$/.test(token)) throw new Refused("Online payment unavailable");
    if (b.check === true) return payCheck(s, token);
    if (typeof b.statement !== "string") throw new Refused("Online payment unavailable");
    return payStart(s, { token, statement: b.statement, way: String(b.way ?? "card"), ip: req.headers.get("x-forwarded-for"), browser: req.headers.get("user-agent"), back: `${appUrl(req)}/q/${token}/pay` });
  }, "Payment service unavailable. Please try again.");
}
