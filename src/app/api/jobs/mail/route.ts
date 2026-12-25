import { answer } from "@/lib/server/answer";
import { isJob } from "@/lib/server/job";
import { runMail } from "@/lib/server/mail";

/** Works out the reminders and sends what's due, once. The app does this by itself (src/instrumentation.ts); this is for tests and by hand. */
export async function POST(req: Request) {
  if (!isJob(req)) return new Response(null, { status: 404 });
  const { now } = (await req.json().catch(() => ({}))) as { now?: string };
  // Another date only works with the stand-in for Claritia, never with real addresses.
  return answer(() => runMail(now && process.env.CLARITIA_API ? new Date(now) : new Date()), "Emails failed");
}
