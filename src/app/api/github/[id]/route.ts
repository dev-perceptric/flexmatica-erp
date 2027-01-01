import { createHmac, timingSafeEqual } from "node:crypto";
import { pullIn } from "@/lib/github";
import { bodyBytes } from "@/lib/server/body";
import { rpc } from "@/lib/server/db";

const MOST = 5_000_000;
/** GitHub's news about pull requests, signed with the agency's secret. Nothing in it is read before the signature fits. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const given = /^sha256=([0-9a-f]{64})$/.exec(req.headers.get("x-hub-signature-256") ?? "")?.[1];
  const no = () => new Response(null, { status: 401 });
  if (!given || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) || Number(req.headers.get("content-length") ?? 0) > MOST) return no();
  try {
    const secret = await rpc<string | null>("github_secret", { p_id: id });
    if (!secret) return no();
    const body = await bodyBytes(req, MOST);
    if (!body || !timingSafeEqual(createHmac("sha256", secret).update(body).digest(), Buffer.from(given, "hex"))) return no();
    // Sent as JSON, or as a form, which is what GitHub picks by itself.
    const text = body.toString("utf8"), form = req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded");
    let news: unknown = null;
    try { news = JSON.parse(form ? (new URLSearchParams(text).get("payload") ?? "") : text); } catch { return new Response(null, { status: 400 }); }
    await rpc("github_heard", { p_id: id, p: req.headers.get("x-github-event") === "pull_request" ? pullIn(news) : null });
    return new Response(null, { status: 204 });
  } catch (e) {
    console.error("GitHub", e instanceof Error ? e.message : e);
    return new Response(null, { status: 500 });
  }
}
