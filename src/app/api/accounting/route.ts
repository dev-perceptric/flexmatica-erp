import { check, choose, connect, disconnect, finish } from "@/lib/server/accounting";
import { answer } from "@/lib/server/answer";
import { bookOptions, pickClient, runOne, saveBooks, switchBooks } from "@/lib/server/books";
import { asUser, Refused, rpc } from "@/lib/server/db";
import { appUrl, stripe } from "@/lib/server/stripe";

const UUID = /^[0-9a-f-]{36}$/;

/** Who a token belongs to, once the database has accepted it: its middle part holds the id. */
const personOf = (token: string) => (JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as { sub: string }).sub;

/** Starts a run and doesn't wait for it: sending can take minutes. A request with `wait` waits, or runs later. */
const go = (ws: string) => void runOne(stripe(), ws, true).catch((e: Error) => console.error("Books", ws, e.message));
const DAILY = ["send", "retry", "skip", "client"];

/** {ws, step} connects the agency to QuickBooks or Xero and sets up what goes there. Owners only. Admins as well for the day-to-day: sending, trying again, leaving out and picking a customer. */
export const POST = (req: Request) =>
  answer(async () => {
    const { ws, step, provider, attempt, company, ...more } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const token = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (typeof ws !== "string" || !UUID.test(ws) || !token) throw new Refused("Sign in first");
    if (typeof step === "string" && DAILY.includes(step)) {
      if (!(await asUser<boolean>(token, "is_admin", { ws }))) throw new Refused("Owner or admin access required");
      const ids = Array.isArray(more.ids) ? more.ids.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 1000) : null;
      if (step === "client") await pickClient(ws, company, more.remote);
      else if (step === "skip") return { count: await rpc<number>("books_skip", { p_ws: ws, p_ids: ids ?? [] }) };
      else if (step === "retry") await rpc("books_retry", { p_ws: ws, p_ids: ids });
      if (more.wait) return runOne(stripe(), ws, true);
      go(ws);
      return { ok: true };
    }
    if (!(await asUser<boolean>(token, "is_owner", { ws }))) throw new Refused("Only the owner can connect accounting");
    if (step === "connect") return { url: await connect(ws, personOf(token), provider, `${appUrl(req)}/settings/accounting`) };
    if (step === "finish") await finish(ws, personOf(token), attempt);
    else if (step === "choose") await choose(ws, company);
    else if (step === "disconnect") await disconnect(ws);
    else if (step === "check") return check(ws);
    else if (step === "options") return bookOptions(ws);
    else if (step === "save") {
      await saveBooks(ws, more);
      if (!more.wait) go(ws);
    } else if (step === "switch") {
      await switchBooks(ws, more.active === true);
      if (more.active === true && !more.wait) go(ws);
    }
    else throw new Refused("Unknown step");
    return { ok: true };
  }, "Couldn't reach the accounting app. Please try again.");
