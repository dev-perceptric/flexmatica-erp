import type { NextRequest } from "next/server";
import { image } from "@/lib/server/quoteFile";

/** A picture from a proposal. Its id can't be guessed, and what's behind it never changes. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const data = await image((await params).id);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(data), { headers: { "Content-Type": data[0] === 0xff ? "image/jpeg" : "image/png", "Cache-Control": "public, max-age=31536000, immutable", "X-Robots-Tag": "noindex", "Content-Security-Policy": "default-src 'none'" } });
}
