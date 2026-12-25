import type { NextRequest } from "next/server";
import { rpc } from "@/lib/server/db";

/** An agency's logo as a picture of its own, because email programs don't show one written inside the email. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ workspace: string }> }) {
  const { workspace } = await params;
  const found = /^[0-9a-f-]{36}$/.test(workspace) ? await rpc<string | null>("workspace_logo", { p_ws: workspace }).catch(() => null) : null;
  const png = found?.match(/^data:image\/(png|jpeg);base64,(.+)$/);
  if (!png) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(png[2]!, "base64"), { headers: { "Content-Type": `image/${png[1]}`, "Cache-Control": "public, max-age=86400" } });
}
