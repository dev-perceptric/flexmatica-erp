import { answer } from "@/lib/server/answer";
import { chargeSale, freePage, refund, retryNow } from "@/lib/server/billing";
import { bodyJson } from "@/lib/server/body";
import { Refused } from "@/lib/server/db";
import { stripe } from "@/lib/server/stripe";

const UUID = /^[0-9a-f-]{36}$/;

/** What an owner or admin does that needs Stripe: {retry: client}, {complete: invoice, part}, {again: invoice}, {free: {door, id}} or {refund: {id, payment, amount}}. The database checks who they are. */
export async function POST(req: Request) {
  return answer(async () => {
    const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
    const s = stripe();
    if (!token || !s) throw new Refused("Payment service unavailable");
    const b = (await bodyJson(req)) as { retry?: unknown; complete?: unknown; part?: unknown; again?: unknown; free?: { door?: unknown; id?: unknown }; refund?: { id?: unknown; payment?: unknown; amount?: unknown } };
    if (typeof b.retry === "string" && UUID.test(b.retry)) return retryNow(s, token, b.retry);
    if (typeof b.complete === "string" && UUID.test(b.complete) && Number.isInteger(b.part)) return chargeSale(s, token, b.complete, b.part as number);
    if (typeof b.again === "string" && UUID.test(b.again)) return chargeSale(s, token, b.again, null);
    if (b.free && (b.free.door === "sale" || b.free.door === "collection") && typeof b.free.id === "string" && UUID.test(b.free.id)) return freePage(s, token, b.free.door, b.free.id);
    const { id, payment, amount } = b.refund ?? {};
    if (typeof id !== "string" || typeof payment !== "string" || !UUID.test(id) || !UUID.test(payment) || !Number.isSafeInteger(amount)) throw new Refused("Unknown request");
    return refund(s, token, { id, payment, amount: amount as number });
  }, "Payment service unavailable. Please try again.");
}
