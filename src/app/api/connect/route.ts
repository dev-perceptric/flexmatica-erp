import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { allow } from "@/lib/server/connect";
import { Refused } from "@/lib/server/db";

const UUID = /^[0-9a-f-]{36}$/;

/** {ws, request} from someone who pressed Allow. Gives back the address that finishes the connection. */
export const POST = (req: Request) =>
  answer(async () => {
    const { ws, request } = (await bodyJson(req)) as { ws?: unknown; request?: unknown };
    const token = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (typeof ws !== "string" || !UUID.test(ws) || !token || !request || typeof request !== "object") throw new Refused("Sign in first");
    return { url: await allow(token, ws, request as Record<string, string>) };
  }, "Couldn't connect. Please try again.");
