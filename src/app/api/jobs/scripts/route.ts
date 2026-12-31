import { answer } from "@/lib/server/answer";
import { isJob } from "@/lib/server/job";
import { runScripts } from "@/lib/server/scripts";

/** Runs the scripts automations asked for, once. The app does this by itself (src/instrumentation.ts); this is for tests and by hand. */
export async function POST(req: Request) {
  if (!isJob(req)) return new Response(null, { status: 404 });
  return answer(async () => ({ ran: await runScripts() }), "Scripts failed");
}
