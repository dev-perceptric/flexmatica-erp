import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { lookup as dns } from "node:dns/promises";
import { isIP } from "node:net";
import { ComposioError } from "@/lib/composio";
import { eventBody, sampleOf, slackMessages, type AppEvent, type EventType } from "@/lib/events";
import { isPublic } from "@/lib/publicIp";
import { Refused, rpc, table } from "./db";
import { lookup, pretend } from "./publicNet";
import { postMessage, SlackChannelError } from "./slack";

// Tells other apps what happened (docs/logic.md, section 33). db/033_events.sql lists what is due, for whom, and when to try
// again. Requests are signed the way standardwebhooks.com describes, so the other side can use a ready-made check.

type Due = { id: string; tries: number; hook: string; ws: string; kind: "web" | "slack"; url: string | null; secrets: string[] | null; account: string | null; channel: string | null; /** The channel is a project's own. */ own?: boolean; event: AppEvent };
const app = () => (process.env.APP_URL?.trim() || "").replace(/\/$/, "");

export const newSecret = () => `whsec_${randomBytes(24).toString("base64")}`;
export const signature = (secret: string, id: string, at: number, body: string) =>
  `v1,${createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${at}.${body}`).digest("base64")}`;

const unusable = (message: string) => new Refused(message);
/** Whether an address can be used: secure, and on the open internet. Checked again at every request. */
export async function checkAddress(typed: unknown): Promise<string> {
  if (typeof typed !== "string" || !typed.trim()) throw unusable("Address required");
  let url: URL;
  try {
    url = new URL(typed.trim());
  } catch {
    throw unusable("This is not a web address");
  }
  if (url.protocol !== "https:") throw unusable("The address must start with https://");
  if (url.username || url.password) throw unusable("The address can't contain a password");
  if (url.href.length > 2000) throw unusable("This address is too long");
  url.hash = "";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (pretend().has(host)) return url.href;
  if (isIP(host)) {
    if (!isPublic(host)) throw unusable("This address is not on the public internet");
    return url.href;
  }
  const found = await dns(host, { all: true }).catch(() => []);
  if (!found.length) throw unusable("This address was not found");
  if (found.some((a) => !isPublic(a.address))) throw unusable("This address is not on the public internet");
  return url.href;
}

/** One request. The answer's status is all that's read: a redirect isn't followed, and what's in the answer is nobody's business. */
function send(address: string, headers: Record<string, string>, body: string): Promise<{ status: number; after: number | null }> {
  const url = new URL(address);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const local = pretend().get(host);
  if (!local && (url.protocol !== "https:" || (isIP(host) && !isPublic(host)))) return Promise.reject(new Error("Not a public address"));
  const at = local ? new URL(`http://${local}${url.pathname}${url.search}`) : url;
  return new Promise((ok, no) => {
    const req = (local ? http : https).request(
      at,
      { method: "POST", agent: false, signal: AbortSignal.timeout(15_000), ...(local ? {} : { lookup }), headers: { ...(local ? { host } : {}), ...headers, "content-type": "application/json", "content-length": Buffer.byteLength(body), "user-agent": "Flexmatica-Webhooks/1" } },
      (res) => {
        const said = res.headers["retry-after"];
        const after = said === undefined ? null : /^\d+$/.test(said) ? Number(said) : Math.ceil((Date.parse(said) - Date.now()) / 1000);
        ok({ status: res.statusCode ?? 0, after: after && after > 0 ? after : null });
        res.destroy();
      },
    );
    req.on("error", no);
    req.end(body);
  });
}

const WHY: Record<string, string> = { ENOTFOUND: "The address was not found", EPRIVATE: "The address is not on the public internet", ECONNREFUSED: "The connection was refused", ECONNRESET: "The connection was closed", CERT_HAS_EXPIRED: "The certificate has expired", ERR_TLS_CERT_ALTNAME_INVALID: "The certificate is for another address", DEPTH_ZERO_SELF_SIGNED_CERT: "The certificate is not trusted" };
const whyOf = (e: unknown) => {
  const { name, code } = e as { name?: string; code?: string };
  return name === "TimeoutError" || name === "AbortError" ? "No answer within 15 seconds" : (WHY[code ?? ""] ?? "The connection failed");
};
const failed = (ids: string[], how: string, answer: number | null, note: string, after: number | null = null) => rpc("delivery_failed", { p_ids: ids, p_how: how, p_answer: answer, p_note: note, p_after: after });

async function toWeb(d: Due): Promise<void> {
  const body = eventBody(d.event, app());
  const at = Math.floor(Date.now() / 1000);
  let got: { status: number; after: number | null };
  try {
    got = await send(d.url!, { "webhook-id": d.event.id, "webhook-timestamp": String(at), "webhook-signature": d.secrets!.map((s) => signature(s, d.event.id, at, body)).join(" ") }, body);
  } catch (e) {
    return void (await failed([d.id], "again", null, whyOf(e)));
  }
  const { status, after } = got;
  if (status >= 200 && status < 300) await rpc("delivery_sent", { p_ids: [d.id], p_answer: status });
  else if (status === 410) await failed([d.id], "gone", status, "The address no longer accepts events");
  else await failed([d.id], "again", status, status >= 300 && status < 400 ? "The address redirects to another one" : `The address answered ${status}`, after);
}

async function toSlack(list: Due[]): Promise<void> {
  const { ws, account, channel } = list[0]!;
  if (!channel) return void (await failed(list.map((d) => d.id), "channel", null, "Channel required"));
  const said = slackMessages(list, app());
  for (const [i, m] of said.entries()) {
    const ids = m.of.map((d) => d.id);
    try {
      await postMessage(ws, account!, channel, m);
      await rpc("delivery_sent", { p_ids: ids, p_answer: null });
    } catch (e) {
      console.error("Slack", ws, e instanceof Error ? e.message : e);
      const how = e instanceof SlackChannelError ? "channel" : e instanceof ComposioError && e.gone ? "signed_out" : "again";
      // The rest would hear the same.
      await failed(how === "again" ? ids : said.slice(i).flatMap((x) => x.of.map((d) => d.id)), how, null, how === "channel" ? "Channel not available" : how === "signed_out" ? "Sign-in expired" : "Slack is not answering");
      if (how !== "again") return;
    }
    // Slack takes about one message a second in a channel.
    if (i < said.length - 1) await new Promise((r) => setTimeout(r, 1100));
  }
}

/** Who is being told right now. Nothing more is taken for them until that's over, and nobody else waits for it. */
const busy = new Set<string>();
/** Takes what's due and starts telling every listener by itself. */
async function start(only: string | null): Promise<{ took: number; told: Promise<void>[] }> {
  const due = await rpc<Due[]>("deliveries_next", { p_only: only, p_skip: only ? [] : [...busy] });
  const by = new Map<string, Due[]>();
  // A project's own channel is a listener by itself.
  for (const d of due) { const to = d.kind === "slack" ? `${d.hook}:${d.own ? d.channel : ""}` : d.hook; by.set(to, [...(by.get(to) ?? []), d]); }
  const told = [...by].map(async ([to, list]) => {
    if (!only) busy.add(to);
    try {
      if (list[0]!.kind === "slack") await toSlack(list);
      else for (const d of list) await toWeb(d);
    } catch (e) {
      console.error("Events", e instanceof Error ? e.message : e);
    } finally {
      if (!only) busy.delete(to);
    }
  });
  return { took: due.length, told };
}
/** Sends what's due and waits until everyone was told. Answers with how many it took. */
export async function runEvents(only: string | null = null): Promise<number> {
  const { took, told } = await start(only);
  await Promise.all(told);
  return took;
}

/** Sends a made-up event and says what came of it. */
export async function testHook(ws: string, id: string): Promise<{ state: string; note: string | null }> {
  const [h] = await table<{ id: string; types: EventType[] }[]>(`hooks?id=eq.${id}&workspace_id=eq.${ws}&select=id,types`);
  if (!h) throw new Refused("This connection was deleted");
  const [w] = await table<{ currency: string }[]>(`workspaces?id=eq.${ws}&select=currency`);
  const type = h.types.includes("quote.signed") ? "quote.signed" : h.types[0]!;
  const made = await rpc<string>("event_test", { p_hook: id, p_type: type, p_data: sampleOf(type, new Date(), w?.currency) });
  await runEvents(made);
  const [d] = await table<{ state: string; note: string | null }[]>(`deliveries?id=eq.${made}&select=state,note`);
  return d!;
}

/** Sends every few seconds, and looks once an hour for agreements about to end, for as long as the server is up. */
export function keepEvents(): void {
  let ticked = 0;
  const go = async () => {
    let more = false;
    try {
      if (Date.now() - ticked > 3_600_000) {
        ticked = Date.now();
        await rpc("events_tick", { p_now: new Date().toISOString() });
      }
      // Not waited for: an address that takes its 15 seconds holds up only itself.
      more = (await start(null)).took > 0;
    } catch (e) {
      console.error("Events", e instanceof Error ? e.message : e);
    }
    setTimeout(() => void go(), more ? 500 : 4_000).unref();
  };
  setTimeout(() => void go(), 5_000).unref();
}
