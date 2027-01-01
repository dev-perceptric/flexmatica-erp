import { randomUUID } from "node:crypto";
import { bodyText, SMALL } from "@/lib/server/body";
import { rpc } from "@/lib/server/db";

/** Signing up, in front of the sign-in service. That one answers differently, and sends nothing, when the address already has an
 *  account. Here the answer is the same either way, and the owner of the address hears by email that they can sign in. */
export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  const body = await bodyText(req, SMALL);
  if (body === null) return new Response(null, { status: 413, headers });
  const { search, searchParams } = new URL(req.url);
  const pass = ["content-type", "apikey", "authorization", "x-client-info", "x-supabase-api-version", "x-forwarded-for"].flatMap((k) => { const v = req.headers.get(k); return v ? [[k, v] as [string, string]] : []; });
  const res = await fetch(`${process.env.AUTH_URL}/signup${search}`, { method: "POST", headers: pass, body, cache: "no-store" }).catch(() => null);
  if (!res) return Response.json({ msg: "Couldn't reach the server" }, { status: 502, headers });
  const said = (await res.json().catch(() => ({}))) as { access_token?: string; id?: string; email?: string; identities?: unknown[]; error_code?: string };
  const taken = said.error_code === "user_already_exists" || (res.ok && !said.access_token && said.identities?.length === 0);
  if (!taken && said.error_code !== "over_email_send_rate_limit" && (!res.ok || said.access_token)) return Response.json(said, { status: res.status, headers });
  let email = said.email;
  try { email ??= String((JSON.parse(body) as { email?: unknown }).email ?? ""); } catch { /* The service has read it already. */ }
  if (taken) {
    const to = searchParams.get("redirect_to");
    const next = to && URL.canParse(to) ? new URL(to).pathname + new URL(to).search : null;
    await rpc("account_exists", { p_email: email, p_next: next }).catch((e) => console.error("Sign-up", e instanceof Error ? e.message : e));
  }
  const now = new Date().toISOString();
  return Response.json({ id: randomUUID(), aud: "authenticated", role: "", email, phone: "", app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [], created_at: now, updated_at: now, is_anonymous: false }, { headers });
}
