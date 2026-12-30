import { openFile } from "@/lib/server/pages";

/** A picture or a file in a page that's open to anyone with its link. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string; page: string; file: string }> }) {
  const { token, page, file } = await params;
  const f = await openFile(token, page, file).catch(() => null);
  if (!f) return new Response("Not found", { status: 404 });
  // Whatever a file says it is, only our own pictures are shown. The rest is always a download.
  const head: Record<string, string> = f.picture
    ? { "Content-Type": "image/jpeg" }
    : { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}` };
  return new Response(Buffer.from(f.data, "base64"), { headers: { ...head, "Cache-Control": "private, no-cache", "Content-Security-Policy": "default-src 'none'; sandbox", "Referrer-Policy": "no-referrer" } });
}
