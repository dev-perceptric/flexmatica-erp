import { answer } from "@/lib/server/answer";
import { Refused } from "@/lib/server/db";
import { lookAll, moveSeat, openSeat, writePage } from "@/lib/server/live";

const ID = /^[0-9a-f-]{36}$/, CLIENT = /^[\w-]{6,40}$/;
const whole = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/**
 * Writing in a page together: {op, page, client}. "open" answers with a stream of lines, one JSON each (LiveNews), "write" sends what
 * was typed, "here" where the cursor is, and "look" says that something else about the page changed.
 */
export async function POST(req: Request) {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  let line: ReadableStream<Uint8Array> | null = null;
  const out = await answer(async () => {
    if (Number(req.headers.get("content-length") ?? 0) > 6_000_000) throw new Refused("This page is too long. Move a part of it to a page inside it");
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const { op, page, client } = b;
    if (!token || typeof page !== "string" || !ID.test(page) || typeof client !== "string" || !CLIENT.test(client)) throw new Refused("Unknown request");
    if (op === "open") { line = await openSeat(token, page, client); return {}; }
    if (op === "write") {
      if (!whole(b.epoch) || !whole(b.version) || !Array.isArray(b.steps)) throw new Refused("Unknown request");
      return writePage(token, page, { epoch: b.epoch, version: b.version, steps: b.steps, doc: b.doc, client });
    }
    if (op === "here") {
      if (typeof b.key === "string" && Array.isArray(b.at) && b.at.length === 3 && b.at.every(whole)) moveSeat(page, client, b.key, b.at as [number, number, number]);
      return {};
    }
    if (op === "look") { await lookAll(token, page); return {}; }
    throw new Refused("Unknown request");
  }, "Couldn't save the page");
  if (!line || !out.ok) return out;
  return new Response(line, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
