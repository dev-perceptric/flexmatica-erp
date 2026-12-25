import type { NextRequest } from "next/server";
import { FONT_FILE, fontCss, fontFile } from "@/lib/server/fonts";

/** /font?name=Manrope is the stylesheet of a brand's font, and /font/s/… one of its files. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path?.join("/");
  if (path) {
    const file = FONT_FILE.test(path) ? await fontFile(path) : null;
    return file?.ok ? new Response(file.body, { headers: { "Content-Type": "font/woff2", "Cache-Control": "public, max-age=31536000, immutable" } }) : new Response(null, { status: 404 });
  }
  const css = await fontCss(req.nextUrl.searchParams.get("name") ?? "");
  return css ? new Response(css, { headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=604800" } }) : new Response(null, { status: 404 });
}
