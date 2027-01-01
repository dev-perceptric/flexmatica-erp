// A server on this computer that gets webhooks, for the tests and the walk. Its name in the app is https://hooks.test (see
// BRAND_TEST_SITES in .env.local). `answers` says what the next requests to a path hear; after that it's 200.
import { createServer } from "node:http";

export async function hooks(port = 12118) {
  const got = [];
  const answers = {};
  const server = createServer(async (req, res) => {
    const parts = [];
    for await (const c of req) parts.push(c);
    const text = Buffer.concat(parts).toString();
    got.push({ path: req.url, headers: req.headers, text, body: JSON.parse(text) });
    const a = answers[req.url]?.shift() ?? answers[`${req.url} always`] ?? 200;
    if (a === "hang up") return req.socket.destroy();
    if (a === "hang") return;
    res.writeHead(typeof a === "number" ? a : a.status, typeof a === "number" ? {} : a.headers).end("ok");
  });
  await new Promise((ok, no) => server.once("error", no).listen(port, "127.0.0.1", ok));
  return { got, answers, stop: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}
