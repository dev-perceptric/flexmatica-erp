import { bodyJson } from "@/lib/server/body";
import { receiveMail } from "@/lib/server/clients";

/** Resend's news that an email arrived for one of our projects. Only its id is used: the email is read from Resend itself. */
export async function POST(req: Request) {
  const e = (await bodyJson(req)) as { type?: string; data?: { email_id?: string } };
  const id = e.data?.email_id;
  if (e.type === "email.received" && id && /^[\w-]{1,100}$/.test(id)) {
    try {
      await receiveMail(id);
    } catch (x) {
      console.error("Received email", x instanceof Error ? x.message : x);
      return new Response(null, { status: 500 });
    }
  }
  return new Response(null, { status: 204 });
}
