import { createHmac, timingSafeEqual } from "node:crypto";
import { bodyText } from "@/lib/server/body";
import { rpc } from "@/lib/server/db";

// Claritia's news about emails it took: refused by the address, or marked as spam. Its header is t=<seconds>,v1=<hex HMAC
// of "<t>.<body>">.

const FIVE_MINUTES = 300;
const UUID = /^[0-9a-f-]{36}$/;

function signed(req: Request, body: string): boolean {
  const secret = process.env.CLARITIA_WEBHOOK_SECRET?.trim();
  const [, at, given] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(req.headers.get("claritia-signature") ?? "") ?? [];
  if (!secret || !at || !given || !(Math.abs(Date.now() / 1000 - Number(at)) <= FIVE_MINUTES)) return false;
  return timingSafeEqual(Buffer.from(given, "hex"), createHmac("sha256", secret).update(`${at}.${body}`).digest());
}

type News = { type?: string; data?: { tags?: { name: string; value: string }[]; error?: string | null } };
const NEWS: Record<string, [state: string, problem: string]> = {
  "email.bounced": ["bounced", "The address refused it"],
  "email.suppressed": ["bounced", "This address refused an earlier email"],
  "email.failed": ["failed", "It couldn't be sent"],
  "email.complained": ["spam", "Marked as spam"],
};

export async function POST(req: Request) {
  const body = await bodyText(req, 1_000_000);
  if (body === null) return new Response(null, { status: 413 });
  if (!signed(req, body)) return new Response(null, { status: 400 });
  const e = JSON.parse(body) as News;
  const id = e.data?.tags?.find((t) => t.name === "flexmatica")?.value;
  const what = NEWS[e.type ?? ""];
  if (what && id && UUID.test(id)) {
    try {
      await rpc("mail_news", { p_id: id, p_state: what[0], p_problem: e.data?.error || what[1] });
    } catch (x) {
      console.error("Email news", x instanceof Error ? x.message : x);
      return new Response(null, { status: 500 });
    }
  }
  return new Response(null, { status: 204 });
}
