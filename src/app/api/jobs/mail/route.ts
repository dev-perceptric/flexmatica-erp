import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { isJob } from "@/lib/server/job";
import { runMail } from "@/lib/server/mail";
import { tell } from "@/lib/server/told";

/** Works out the reminders and sends what's due, once. Then what the onboarding workflows are told. The app does this by itself (src/instrumentation.ts); this is for tests and by hand. */
export async function POST(req: Request) {
  if (!isJob(req)) return new Response(null, { status: 404 });
  const { now } = (await bodyJson(req)) as { now?: string };
  // Another date only works with the stand-in for Claritia, never with real addresses.
  const at = now && process.env.CLARITIA_API ? new Date(now) : new Date();
  return answer(async () => ({ ...(await runMail(at)), told: await tell(at) }), "Emails failed");
}
