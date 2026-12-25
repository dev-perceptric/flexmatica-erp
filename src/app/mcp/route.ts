import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { assistantFor } from "@/lib/server/assistant";
import { bodyText } from "@/lib/server/body";
import { challenge, readerOf } from "@/lib/server/connect";

export const dynamic = "force-dynamic";
const MOST = 100_000; // bytes. A question is a few hundred.

/** Where an assistant asks its questions (docs/logic.md, section 22). Each request stands on its own and carries its key. */
export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  const me = await readerOf(req);
  if (!me) return Response.json({ error: "invalid_token" }, { status: 401, headers: { ...headers, "WWW-Authenticate": challenge() } });
  const text = await bodyText(req, MOST);
  if (text === null) return new Response(null, { status: 413, headers });
  const server = assistantFor(me);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  // Read here already, for the limit.
  return transport.handleRequest(new Request(req.url, { method: "POST", headers: req.headers, body: text }));
}
