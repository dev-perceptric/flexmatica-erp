import { answer } from "@/lib/server/answer";
import { chargeSale, refund, retryNow } from "@/lib/server/billing";
import { Refused } from "@/lib/server/db";
import { stripe } from "@/lib/server/stripe";

const UUID = /^[0-9a-f-]{36}$/;

/** What an owner or admin does that needs Stripe: {retry: client}, {complete: invoice}, {again: invoice} or {refund: {id, payment, amount}}. The database checks who they are. */
export async function POST(req: Request) {
  return answer(async () => {
    const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
    const s = stripe();
    if (!token || !s) throw new Refused("Payment service unavailable");
    const b = (await req.json().catch(() => ({}))) as { retry?: unknown; complete?: unknown; again?: unknown; refund?: { id?: unknown; payment?: unknown; amount?: unknown } };
    if (typeof b.retry === "string" && UUID.test(b.retry)) return retryNow(s, token, b.retry);
    if (typeof b.complete === "string" && UUID.test(b.complete)) return chargeSale(s, token, b.complete, "complete");
    if (typeof b.again === "string" && UUID.test(b.again)) return chargeSale(s, token, b.again, "retry");
    const { id, payment, amount } = b.refund ?? {};
    if (typeof id !== "string" || typeof payment !== "string" || !UUID.test(id) || !UUID.test(payment) || !Number.isSafeInteger(amount)) throw new Refused("Unknown request");
    return refund(s, token, { id, payment, amount: amount as number });
  }, "Payment service unavailable. Please try again.");
}
