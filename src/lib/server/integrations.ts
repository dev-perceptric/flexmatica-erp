import "server-only";
import { randomUUID } from "node:crypto";
import { ComposioError, endSignIn, settledState, slackReady, startSignIn } from "@/lib/composio";
import { EVENTS, SLACK_START, type EventType } from "@/lib/events";
import { Refused, rpc, table } from "./db";
import { checkAddress, newSecret, testHook } from "./events";
import { channelsOf, join, teamOf } from "./slack";

// Webhooks and Slack in Settings (docs/logic.md, section 33). The route has already checked that an owner or admin asks.

const UUID = /^[0-9a-f-]{36}$/;
const MOST = 10;
const EXPIRED = "This sign-in has expired. Connect again.";
type Hook = { id: string; kind: "web" | "slack"; url: string | null; secret: string | null; account: string | null; team: string | null; channel_id: string | null; problem: string | null; types: EventType[]; active: boolean };
const COLUMNS = "id,kind,url,secret,account,team,channel_id,problem,types,active";

const typesOf = (x: unknown): EventType[] => {
  const picked = EVENTS.map((e) => e.value).filter((t) => Array.isArray(x) && x.includes(t));
  if (!picked.length) throw new Refused("At least one event is required");
  return picked;
};
async function hookOf(ws: string, id: unknown): Promise<Hook> {
  const [h] = typeof id === "string" && UUID.test(id) ? await table<Hook[]>(`hooks?id=eq.${id}&workspace_id=eq.${ws}&select=${COLUMNS}`) : [];
  if (!h) throw new Refused("This connection was deleted");
  return h;
}
const slackOf = async (ws: string) => (await table<Hook[]>(`hooks?workspace_id=eq.${ws}&kind=eq.slack&select=${COLUMNS}`))[0] ?? null;
const update = (id: string, body: object) => table(`hooks?id=eq.${id}`, { method: "PATCH", body });
const forget = (account: string) => endSignIn(account).catch((e: Error) => console.error("Slack", e.message));

/** Adds a web address, or changes one. */
export async function saveWeb(ws: string, user: string, m: Record<string, unknown>): Promise<{ id: string }> {
  const types = typesOf(m.types);
  const url = await checkAddress(m.url);
  const known = await table<{ id: string; url: string }[]>(`hooks?workspace_id=eq.${ws}&kind=eq.web&select=id,url`);
  if (known.some((h) => h.url === url && h.id !== m.id)) throw new Refused("This address is already in use");
  if (m.id) {
    const h = await hookOf(ws, m.id);
    if (h.kind !== "web") throw new Refused("This connection was deleted");
    // One that was turned off because nobody answered gets its chance at the new address. One that a person paused stays paused.
    await update(h.id, { url, types, ...(url === h.url ? {} : { problem: null, ...(h.problem === "gone" || h.problem === "failing" ? { active: true } : {}) }) });
    return { id: h.id };
  }
  if (known.length >= MOST) throw new Refused(`Up to ${MOST} webhooks are possible`);
  const [made] = await table<{ id: string }[]>("hooks?select=id", { method: "POST", prefer: "return=representation", body: { workspace_id: ws, kind: "web", url, types, secret: newSecret(), created_by: user } });
  return { id: made!.id };
}

export async function switchHook(ws: string, id: unknown, on: boolean): Promise<void> {
  const h = await hookOf(ws, id);
  // Asked for by a person, so whatever turned it off gets another chance. A sign-in or a channel has to be put right instead.
  await update(h.id, { active: on, ...(on && h.kind === "web" ? { problem: null } : {}) });
}

/** Every secret that was replaced signs along for its own day, so the other side has time to change. */
export async function replaceSecret(ws: string, id: unknown): Promise<void> {
  const h = await hookOf(ws, id);
  await rpc("hook_replace", { p_ws: ws, p_id: h.id, p_secret: newSecret() });
}

export async function removeHook(ws: string, id: unknown): Promise<void> {
  const h = await hookOf(ws, id);
  // Ended at Composio first, so a failure leaves something to try again.
  if (h.account) await endSignIn(h.account);
  await table(`hooks?id=eq.${h.id}`, { method: "DELETE" });
}

export async function test(ws: string, id: unknown) {
  const h = await hookOf(ws, id);
  if (h.kind === "slack" && !h.channel_id) throw new Refused("Channel required");
  return testHook(ws, h.id);
}

export const retry = (ws: string, ids: unknown) =>
  rpc<number>("deliveries_retry", { p_ws: ws, p_ids: Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 1000) : [] });

// Slack ---------------------------------------------------------------------------------------------------------------------

type Attempt = { id: string; account: string; created_at: string };
const drop = async (a: Attempt) => {
  await table(`accounting_attempts?id=eq.${a.id}`, { method: "DELETE" });
  await forget(a.account);
};

/** The page where they sign in. It comes back to `back` with the attempt's id. */
export async function connectSlack(ws: string, user: string, back: string): Promise<string> {
  if (!slackReady()) throw new Refused("Slack is not available yet");
  const old = await table<Attempt[]>(`accounting_attempts?workspace_id=eq.${ws}&provider=eq.slack&created_at=lt.${new Date(Date.now() - 3_600_000).toISOString()}&select=id,account,created_at`);
  await Promise.all(old.map(drop));
  const id = randomUUID();
  const { url, account } = await startSignIn("slack", ws, `${back}?slack=${id}`);
  await table("accounting_attempts", { method: "POST", body: { id, workspace_id: ws, user_id: user, provider: "slack", account } });
  return url;
}

/** Back from signing in. Nothing in the address is believed: Composio says whether it worked and for which workspace. */
export async function finishSlack(ws: string, user: string, id: unknown): Promise<void> {
  const [a] = typeof id === "string" && UUID.test(id) ? await table<Attempt[]>(`accounting_attempts?id=eq.${id}&workspace_id=eq.${ws}&user_id=eq.${user}&provider=eq.slack&select=id,account,created_at`) : [];
  if (!a) throw new Refused(EXPIRED);
  if (Date.now() - Date.parse(a.created_at) > 3_600_000) {
    await drop(a);
    throw new Refused(EXPIRED);
  }
  if ((await settledState("slack", ws, a.account)) !== "active") {
    await drop(a);
    throw new Refused("Slack wasn't connected");
  }
  const team = await teamOf(ws, a.account).catch((e) => {
    if (e instanceof ComposioError && e.gone) return null;
    throw e;
  });
  if (!team) {
    await drop(a);
    throw new Refused("Slack gave no access to a workspace");
  }
  const was = await slackOf(ws);
  // Used once: whoever deletes it finishes.
  const mine = await table<{ id: string }[]>(`accounting_attempts?id=eq.${a.id}&select=id`, { method: "DELETE", prefer: "return=representation" });
  if (!mine.length) throw new Refused(EXPIRED);
  if (!was) await table("hooks", { method: "POST", body: { workspace_id: ws, kind: "slack", types: SLACK_START, account: a.account, team, created_by: user } });
  else {
    // Signing in again to the same workspace keeps the channel. Another one starts over, and gets nothing meant for the old one.
    const same = was.team === team;
    if (!same) await table(`deliveries?hook_id=eq.${was.id}&state=eq.waiting`, { method: "DELETE" });
    await update(was.id, { account: a.account, team, problem: null, active: true, ...(same ? {} : { channel_id: null, channel_name: null }) });
    if (was.account && was.account !== a.account) await forget(was.account);
  }
}

const signedIn = async (ws: string) => {
  const h = await slackOf(ws);
  if (!h) throw new Refused("Slack is not connected");
  return h;
};
/** Notes a sign-in that ended, so the page offers to sign in again. */
const orLapsed = async <T>(h: Hook, work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (e) {
    if (!(e instanceof ComposioError && e.gone)) throw e;
    await update(h.id, { problem: "signed_out" });
    throw new Refused("The sign-in to Slack has expired. Connect again.");
  }
};

export async function slackChannels(ws: string) {
  const h = await signedIn(ws);
  return { channels: await orLapsed(h, () => channelsOf(ws, h.account!)) };
}

const HEARS = ["task.created", "task.moved", "task.done", "task.commented", "task.request"];
/** The channel one project posts to. Without a channel it stops. */
export async function saveProjectSlack(ws: string, m: Record<string, unknown>): Promise<void> {
  const [p] = typeof m.project === "string" && UUID.test(m.project) ? await table<{ id: string }[]>(`projects?id=eq.${m.project}&workspace_id=eq.${ws}&select=id`) : [];
  if (!p) throw new Refused("Project not found");
  if (!m.channel) return void (await table(`project_slack?project_id=eq.${p.id}`, { method: "DELETE" }));
  const types = HEARS.filter((t) => Array.isArray(m.types) && m.types.includes(t));
  if (!types.length) throw new Refused("At least one event is required");
  const h = await signedIn(ws);
  const [was] = await table<{ channel_id: string; problem: string | null }[]>(`project_slack?project_id=eq.${p.id}&select=channel_id,problem`);
  if (was && was.channel_id === m.channel && !was.problem) return void (await table(`project_slack?project_id=eq.${p.id}`, { method: "PATCH", body: { types } }));
  const c = (await orLapsed(h, () => channelsOf(ws, h.account!))).find((x) => x.id === m.channel);
  if (!c) throw new Refused("This channel is not available any more");
  if (!c.private) await orLapsed(h, () => join(ws, h.account!, c.id));
  await table("project_slack?on_conflict=project_id", { method: "POST", prefer: "resolution=merge-duplicates", body: { workspace_id: ws, project_id: p.id, channel_id: c.id, channel_name: c.name, types, problem: null } });
}

/** Picks the channel and what goes there. */
export async function saveSlack(ws: string, m: Record<string, unknown>): Promise<void> {
  const h = await signedIn(ws);
  const types = typesOf(m.types);
  if (m.channel === h.channel_id && h.channel_id && !h.problem) return void (await update(h.id, { types }));
  const c = (await orLapsed(h, () => channelsOf(ws, h.account!))).find((x) => x.id === m.channel);
  if (!c) throw new Refused(m.channel ? "This channel is not available any more" : "Channel required");
  if (!c.private) await orLapsed(h, () => join(ws, h.account!, c.id));
  await update(h.id, { types, channel_id: c.id, channel_name: c.name, problem: null });
}
