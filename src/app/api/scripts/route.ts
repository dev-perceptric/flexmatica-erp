import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { Refused } from "@/lib/server/db";
import { tryScript } from "@/lib/server/scripts";

const ID = /^[0-9a-f-]{36}$/;
/** What a script would do to a task: {ws, task, code}. Nothing is changed. */
export async function POST(req: Request) {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  return answer(async () => {
    const b = await bodyJson(req, 100_000, "A script can have 20,000 letters");
    if (!token || typeof b.ws !== "string" || !ID.test(b.ws)) throw new Refused("Unknown request");
    if (typeof b.task !== "string" || !ID.test(b.task)) throw new Refused("Pick a task in a project");
    return tryScript(token, b);
  }, "Couldn't run the script. Please try again.");
}
