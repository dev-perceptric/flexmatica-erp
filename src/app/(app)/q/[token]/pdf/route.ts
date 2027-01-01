import type { NextRequest } from "next/server";
import type { ContractPreview, OpenQuote } from "@/lib/openQuote";
import { pickedBefore, withPack } from "@/lib/quotes";
import { lookOf } from "@/lib/server/look";
import { quoteFile } from "@/lib/server/quoteFile";

/** Everything behind a link as a PDF. The link's own token is the only key, as on the page. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
  const ask = (what: string, body: object) => fetch(`${process.env.REST_URL}/rpc/${what}`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify({ p_token: token, ...body }) });
  const res = await ask("quote_open", {});
  if (!res.ok) return new Response("Try again in a moment", { status: 502 });
  const q = (await res.json()) as OpenQuote | null;
  if (!q || (q.state !== "open" && q.state !== "signed")) return new Response("This quote isn't open", { status: 404 });
  // What the client ticked on the page, as long as it's for this version and nobody signed yet.
  const pick = q.state === "open" && q.turn === "first" && !q.move ? pickedBefore(q, req.nextUrl.searchParams.get("pick")) : null;
  if (pick) {
    q.lines = withPack(q.lines, pick.pack).map((l) => (l.optional && !l.package ? { ...l, picked: pick.extras.includes(l.id) } : l));
    if (q.contract) {
      // The contract names the services and the price, so it has to be the one for these choices.
      const deal = await ask("contract_preview", { p_picked: [...pick.extras, ...(pick.pack ? [pick.pack] : [])].sort() });
      const now = deal.ok ? ((await deal.json()) as ContractPreview | null) : null;
      if (!now) return new Response("Try again in a moment", { status: 502 });
      q.terms = now.terms;
      q.contract = { ...q.contract, values: now.values };
    }
  }
  return new Response(Buffer.from((await quoteFile(token, q, await lookOf("quote", token), Boolean(pick))).file), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${"move" in q && q.move ? "agreement" : "quote"}-${q.number}.pdf"`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
