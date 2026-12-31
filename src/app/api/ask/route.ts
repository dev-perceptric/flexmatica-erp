import type { AskNews } from "@/lib/ask";
import { aiReady } from "@/lib/server/ai";
import { answer } from "@/lib/server/answer";
import { askAI, stopAsk, type Opened, type Turn } from "@/lib/server/ask";
import { asUser, Refused } from "@/lib/server/db";

const ID = /^[0-9a-f-]{36}$/;
const tokenOf = (req: Request) => /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];

/** Whether there's an AI here at all. Without its settings, no screen mentions it. */
export const GET = () => answer(async () => ({ ready: aiReady() }), "Please try again.");

/** One turn: {ws, chat, text, path} or {ws, chat, yes, call}. The answer is a stream of lines, one JSON each (AskNews in lib/ask.ts). */
export async function POST(req: Request) {
  const token = tokenOf(req);
  let opened: Opened, turn: Turn;
  const started = await answer(async () => {
    if (Number(req.headers.get("content-length") ?? 0) > 60_000) throw new Refused("Question too long");
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const yes = typeof b.yes === "boolean" ? b.yes : null, text = typeof b.text === "string" && yes === null ? b.text.trim().slice(0, 8000) : "";
    if (!token || typeof b.ws !== "string" || !ID.test(b.ws) || (b.chat != null && (typeof b.chat !== "string" || !ID.test(b.chat)))) throw new Refused("Unknown request");
    if (yes === null && !text) throw new Refused("Question required");
    if (!aiReady()) throw new Refused("AI is not available yet");
    turn = { text, yes, path: typeof b.path === "string" ? b.path.slice(0, 200) : "" };
    opened = await asUser<Opened>(token, "ai_open", { p_ws: b.ws, p_chat: b.chat ?? null, p_text: text, p_yes: yes, p_call: typeof b.call === "string" ? b.call.slice(0, 200) : null });
    return {};
  }, "The AI could not answer. Please try again.");
  if (!started.ok) return started;
  const line = new TextEncoder();
  // The person may close the window: the answer goes on, and it's in the chat when they come back.
  let gone = false;
  const body = new ReadableStream<Uint8Array>({
    start(out) {
      const send = (n: AskNews) => { if (!gone) try { out.enqueue(line.encode(`${JSON.stringify(n)}\n`)); } catch { gone = true; } };
      const beat = setInterval(() => send({ t: "wait" }), 10_000);
      void askAI(token!, opened, turn, send).finally(() => { clearInterval(beat); if (!gone) try { out.close(); } catch {} });
    },
    cancel() { gone = true; },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}

/** Stops an answer: {ws, chat}. */
export async function DELETE(req: Request) {
  return answer(async () => {
    const token = tokenOf(req), b = (await req.json().catch(() => ({}))) as { chat?: unknown };
    if (!token || typeof b.chat !== "string" || !ID.test(b.chat)) throw new Refused("Unknown request");
    if (!(await asUser<boolean>(token, "ai_mine", { p_chat: b.chat }))) return { stopped: false };
    return { stopped: stopAsk(b.chat) };
  }, "The answer could not be stopped. Please try again.");
}
