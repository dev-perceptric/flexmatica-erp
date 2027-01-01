import type { NextRequest } from "next/server";
import type { OpenAgreement } from "@/lib/openAgreement";
import { lookOf } from "@/lib/server/look";
import { agreementFile } from "@/lib/server/quoteFile";

/** A contract as a PDF, with its signing record once it's signed. The link's own token is the only key, as on the page. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
  const res = await fetch(`${process.env.REST_URL}/rpc/agreement_open`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify({ p_token: token }) });
  if (!res.ok) return new Response("Try again in a moment", { status: 502 });
  const a = (await res.json()) as OpenAgreement | null;
  if (!a || (a.state !== "open" && a.state !== "signed")) return new Response("This contract isn't open", { status: 404 });
  return new Response(Buffer.from((await agreementFile(token, a, await lookOf("agreement", token))).file), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="contract.pdf"`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
