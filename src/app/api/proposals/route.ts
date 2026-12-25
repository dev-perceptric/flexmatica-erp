import { aiReady, endLost, stopRun, write, type Brief, type Source } from "@/lib/server/ai";
import { answer } from "@/lib/server/answer";
import { asUser, Refused } from "@/lib/server/db";
import type { News } from "@/lib/writing";

const ID = /^[0-9a-f-]{36}$/;
const tokenOf = (req: Request) => /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
const words = (v: unknown, most: number) => (typeof v === "string" ? v.trim().slice(0, most) : "");

/** Writes a proposal from its template, or changes one: {quote, kind, template, guide, brief: {goals, notes} or {ask}}. The
 *  answer is a stream of lines, one JSON each (News in lib/writing.ts). */
export async function POST(req: Request) {
  let src: Source;
  let kind: "build" | "change";
  let brief: Brief;
  const started = await answer(async () => {
    const token = tokenOf(req);
    if (Number(req.headers.get("content-length") ?? 0) > 200_000) throw new Refused("Notes too long");
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!token || typeof b.quote !== "string" || !ID.test(b.quote) || (b.kind !== "build" && b.kind !== "change")) throw new Refused("Unknown request");
    if (!aiReady()) throw new Refused("AI is not available yet");
    const from = (b.brief && typeof b.brief === "object" ? b.brief : {}) as Record<string, unknown>;
    kind = b.kind;
    brief = kind === "build" ? { goals: words(from.goals, 4000), notes: words(from.notes, 40_000) } : { ask: words(from.ask, 2000) };
    if (kind === "change" && !brief.ask) throw new Refused("Request required");
    src = await asUser<Source>(token, "proposal_start", { p_quote: b.quote, p_kind: kind, p_template: words(b.template, 200), p_guide: words(b.guide, 4000), p_brief: brief });
    return {};
  }, "The proposal could not be written. Please try again.");
  if (!started.ok) return started;
  const line = new TextEncoder();
  // The person may close the page: the writing goes on, and the finished proposal is there when they come back.
  let gone = false;
  const body = new ReadableStream<Uint8Array>({
    start(out) {
      const send = (n: News | { t: "wait" }) => {
        if (gone) return;
        try { out.enqueue(line.encode(`${JSON.stringify(n)}\n`)); } catch { gone = true; }
      };
      // Something every few seconds keeps the connection open while the AI thinks.
      const beat = setInterval(() => send({ t: "wait" }), 10_000);
      void write(src, kind, brief, send).finally(() => {
        clearInterval(beat);
        if (!gone) try { out.close(); } catch {}
      });
    },
    cancel() { gone = true; },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}

/** Stops one: {run}. */
export async function DELETE(req: Request) {
  return answer(async () => {
    const token = tokenOf(req);
    const { run } = (await req.json().catch(() => ({}))) as { run?: unknown };
    if (!token || typeof run !== "string" || !ID.test(run)) throw new Refused("Unknown request");
    if (!(await asUser<boolean>(token, "proposal_mine", { p_run: run }))) return { stopped: false };
    if (!stopRun(run)) await endLost(run);
    return { stopped: true };
  }, "The proposal could not be stopped. Please try again.");
}
