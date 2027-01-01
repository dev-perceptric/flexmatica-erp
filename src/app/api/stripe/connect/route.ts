import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { asUser, Refused } from "@/lib/server/db";
import { connectLink, refreshAccount } from "@/lib/server/pay";
import { appUrl, stripe } from "@/lib/server/stripe";

const UUID = /^[0-9a-f-]{36}$/;

/** {ws} opens Stripe's set-up page. {ws, refresh: true} only reads the account again. Owners only. */
export const POST = (req: Request) =>
  answer(async () => {
    const { ws, refresh } = (await bodyJson(req)) as { ws?: unknown; refresh?: unknown };
    const token = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (typeof ws !== "string" || !UUID.test(ws) || !token) throw new Refused("Sign in first");
    if (!(await asUser<boolean>(token, "is_owner", { ws }))) throw new Refused("Only the owner can connect Stripe");
    const s = stripe();
    if (!s) throw new Refused("Stripe is not available yet");
    if (refresh) {
      await refreshAccount(s, ws);
      return { ok: true };
    }
    return { url: await connectLink(s, ws, `${appUrl(req)}/settings/payments?stripe=1`) };
  }, "Couldn't reach Stripe. Please try again.");
