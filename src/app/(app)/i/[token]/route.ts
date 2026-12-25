import type { NextRequest } from "next/server";
import { invoicePdf } from "@/lib/invoicePdf";
import type { OpenInvoice } from "@/lib/openBill";
import { lookOf } from "@/lib/server/look";

/** An invoice as a PDF. The link's own token is the only key. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
  const res = await fetch(`${process.env.REST_URL}/rpc/invoice_open`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify({ p_token: token }) });
  if (!res.ok) return new Response("Please try again", { status: 502 });
  const i = (await res.json()) as OpenInvoice | null;
  if (!i) return new Response("Invoice not found", { status: 404 });
  return new Response(Buffer.from(await invoicePdf(i, await lookOf("invoice", token))), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="invoice-${i.number}.pdf"`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
