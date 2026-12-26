import { check, choose, connect, disconnect, finish } from "@/lib/server/accounting";
import { answer } from "@/lib/server/answer";
import { asUser, Refused } from "@/lib/server/db";
import { appUrl } from "@/lib/server/stripe";

const UUID = /^[0-9a-f-]{36}$/;

/** Who a token belongs to, once the database has accepted it: its middle part holds the id. */
const personOf = (token: string) => (JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as { sub: string }).sub;

/** {ws, step} connects the agency to QuickBooks or Xero, one step at a time. Owners only. */
export const POST = (req: Request) =>
  answer(async () => {
    const { ws, step, provider, attempt, company } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const token = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (typeof ws !== "string" || !UUID.test(ws) || !token) throw new Refused("Sign in first");
    if (!(await asUser<boolean>(token, "is_owner", { ws }))) throw new Refused("Only the owner can connect accounting");
    if (step === "connect") return { url: await connect(ws, personOf(token), provider, `${appUrl(req)}/settings/accounting`) };
    if (step === "finish") await finish(ws, personOf(token), attempt);
    else if (step === "choose") await choose(ws, company);
    else if (step === "disconnect") await disconnect(ws);
    else if (step === "check") return check(ws);
    else throw new Refused("Unknown step");
    return { ok: true };
  }, "Couldn't reach the accounting app. Please try again.");
