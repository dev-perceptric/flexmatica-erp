import type { NextRequest } from "next/server";
import type { OpenQuote } from "@/lib/openQuote";
import { lookOf } from "@/lib/server/look";
import { quoteFile } from "@/lib/server/quoteFile";

/** Everything behind a link as a PDF. The link's own token is the only key, as on the page. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
  const res = await fetch(`${process.env.REST_URL}/rpc/quote_open`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify({ p_token: token }) });
  if (!res.ok) return new Response("Try again in a moment", { status: 502 });
  const q = (await res.json()) as OpenQuote | null;
  if (!q || (q.state !== "open" && q.state !== "signed")) return new Response("This quote isn't open", { status: 404 });
  return new Response(Buffer.from((await quoteFile(token, q, await lookOf("quote", token))).file), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${"move" in q && q.move ? "agreement" : "quote"}-${q.number}.pdf"`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
