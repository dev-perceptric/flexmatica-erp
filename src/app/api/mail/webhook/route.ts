import { createHmac, timingSafeEqual } from "node:crypto";
import { rpc } from "@/lib/server/db";

// Resend's news about emails it took: refused by the address, or marked as spam. Signed the Standard Webhooks way.

const FIVE_MINUTES = 300;
const UUID = /^[0-9a-f-]{36}$/;

function signed(req: Request, body: string): boolean {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  const of = (name: string) => req.headers.get(`svix-${name}`) ?? req.headers.get(`webhook-${name}`) ?? "";
  const [id, at, given] = [of("id"), of("timestamp"), of("signature")];
  if (!secret || !id || !(Math.abs(Date.now() / 1000 - Number(at)) <= FIVE_MINUTES)) return false;
  const want = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${at}.${body}`).digest();
  return given.split(" ").some((s) => {
    const got = Buffer.from(s.replace(/^v1,/, ""), "base64");
    return s.startsWith("v1,") && got.length === want.length && timingSafeEqual(got, want);
  });
}

type News = { type?: string; data?: { tags?: Record<string, string>; bounce?: { message?: string }; failed?: { reason?: string }; suppressed?: { message?: string } } };

export async function POST(req: Request) {
  const body = await req.text();
  if (!signed(req, body)) return new Response(null, { status: 400 });
  const e = JSON.parse(body) as News;
  const id = e.data?.tags?.email;
  const news: Record<string, [string, string | undefined]> = {
    "email.bounced": ["bounced", e.data?.bounce?.message],
    "email.suppressed": ["bounced", e.data?.suppressed?.message],
    "email.failed": ["failed", e.data?.failed?.reason],
    "email.complained": ["spam", "Marked as spam"],
  };
  const what = news[e.type ?? ""];
  if (what && id && UUID.test(id)) {
    try {
      await rpc("mail_news", { p_id: id, p_state: what[0], p_problem: what[1] ?? "" });
    } catch (x) {
      console.error("Email news", x instanceof Error ? x.message : x);
      return new Response(null, { status: 500 });
    }
  }
  return new Response(null, { status: 204 });
}
