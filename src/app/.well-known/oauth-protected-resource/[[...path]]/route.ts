import { resourceInfo } from "@/lib/server/connect";

export const dynamic = "force-dynamic";
/** Tells an assistant where to sign in. Asked for with and without the path of what it protects. */
export async function GET(_: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path?.join("/") ?? "";
  return path === "" || path === "mcp" ? Response.json(resourceInfo()) : new Response(null, { status: 404 });
}
