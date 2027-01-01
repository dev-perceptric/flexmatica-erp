import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { Refused } from "@/lib/server/db";
import { move, slots } from "@/lib/server/meetings";

/** A booked meeting: the times it can move to, or with {start} the move. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return answer(async () => {
    if (!/^[0-9a-f]{64}$/.test(token)) throw new Refused("Meeting not found");
    const b = (await bodyJson(req)) as { start?: unknown };
    return b.start === undefined ? slots({ token }) : move(token, b.start);
  }, "Rescheduling failed. Please try again.");
}
