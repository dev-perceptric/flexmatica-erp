import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { asUser, Refused } from "@/lib/server/db";
import { connectSlack, finishSlack, removeHook, replaceSecret, retry, saveProjectSlack, saveSlack, saveWeb, slackChannels, switchHook, test } from "@/lib/server/integrations";
import { appUrl } from "@/lib/server/stripe";
import { personOf } from "@/lib/server/token";

const UUID = /^[0-9a-f-]{36}$/;

/** {ws, step} sets up who is told about events: web addresses and a Slack channel. Owners and admins. */
export const POST = (req: Request) =>
  answer(async () => {
    const { ws, step, ...m } = await bodyJson(req, 200_000);
    const token = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (typeof ws !== "string" || !UUID.test(ws) || !token) throw new Refused("Sign in first");
    if (!(await asUser<boolean>(token, "is_admin", { ws }))) throw new Refused("Owner or admin access required");
    if (step === "save") return saveWeb(ws, personOf(token), m);
    if (step === "test") return test(ws, m.id);
    if (step === "retry") return { count: await retry(ws, m.ids) };
    if (step === "slack_connect") return { url: await connectSlack(ws, personOf(token), `${appUrl(req)}/settings/integrations`) };
    if (step === "slack_channels") return slackChannels(ws);
    if (step === "slack_finish") await finishSlack(ws, personOf(token), m.attempt);
    else if (step === "slack_save") await saveSlack(ws, m);
    else if (step === "slack_project") await saveProjectSlack(ws, m);
    else if (step === "switch") await switchHook(ws, m.id, m.active === true);
    else if (step === "secret") await replaceSecret(ws, m.id);
    else if (step === "remove") await removeHook(ws, m.id);
    else throw new Refused("Unknown step");
    return { ok: true };
  }, "Couldn't save the change. Please try again.");
