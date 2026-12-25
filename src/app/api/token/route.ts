import { bodyText } from "@/lib/server/body";
import { trade } from "@/lib/server/connect";

/** An assistant's code or older key, for new keys. */
export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store", Pragma: "no-cache" };
  try {
    const text = await bodyText(req, 20_000);
    if (text === null) return Response.json({ error: "invalid_request" }, { status: 400, headers });
    const { status, body } = await trade(new URLSearchParams(text));
    return Response.json(body, { status, headers });
  } catch (e) {
    console.error("Token", e instanceof Error ? e.message : e);
    return Response.json({ error: "server_error" }, { status: 503, headers });
  }
}
