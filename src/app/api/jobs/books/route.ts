import { answer } from "@/lib/server/answer";
import { runBooks } from "@/lib/server/books";
import { isJob } from "@/lib/server/job";
import { stripe } from "@/lib/server/stripe";

/** Sends what's due to QuickBooks and Xero, once. The app does this by itself (src/instrumentation.ts); this is for tests and by hand. */
export async function POST(req: Request) {
  if (!isJob(req)) return new Response(null, { status: 404 });
  return answer(() => runBooks(stripe()), "Accounting failed");
}
