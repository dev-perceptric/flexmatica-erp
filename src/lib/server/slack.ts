import "server-only";
import { ComposioError, inside, run } from "@/lib/composio";

// The agency's Slack, through its sign-in at Composio (docs/logic.md, section 33). It lists channels and posts to one of them.

/** The channel is gone, archived, or closed to us. */
export class SlackChannelError extends Error {}
const CLOSED = /not_in_channel|channel_not_found|is_archived|channel_is_archived|restricted_action|no_permission|method_not_supported_for_channel_type/;
export type Channel = { id: string; name: string; private: boolean };

/** The workspace's name. Reading it is also the proof that the sign-in works. */
export async function teamOf(ws: string, account: string): Promise<string | null> {
  for (const x of inside(await run("slack", ws, account, "SLACK_TEST_AUTH", {}, {}))) if (typeof x.team === "string" && x.team.trim()) return x.team.trim().slice(0, 200);
  return null;
}

/** Every channel it can post to: the open ones, and private ones the person or the app is in. */
export async function channelsOf(ws: string, account: string): Promise<Channel[]> {
  const found = new Map<string, Channel>();
  let cursor = "";
  for (let page = 0; page < 20; page++) {
    const data = await run("slack", ws, account, "SLACK_LIST_ALL_CHANNELS", { limit: 1000, types: "public_channel,private_channel", exclude_archived: true, ...(cursor ? { cursor } : {}) }, {});
    cursor = "";
    for (const x of inside(data)) {
      if (typeof x.id === "string" && /^[CG]/.test(x.id) && typeof x.name === "string" && x.is_archived !== true) found.set(x.id, { id: x.id, name: x.name.slice(0, 200), private: x.is_private === true });
      if (typeof x.next_cursor === "string" && x.next_cursor) cursor = x.next_cursor;
    }
    if (!cursor) break;
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Goes into an open channel, so it may post there. A private one can't be joined, only be invited to. */
export async function join(ws: string, account: string, channel: string): Promise<void> {
  await run("slack", ws, account, "SLACK_JOIN_AN_EXISTING_CONVERSATION", { channel }, {}).catch((e: Error) => {
    if (e instanceof ComposioError && e.gone) throw e;
  });
}

export async function postMessage(ws: string, account: string, channel: string, m: { text: string; url: string | null; open: string; test: boolean }): Promise<void> {
  const text = `${m.test ? "Test: " : ""}${m.text}`;
  const line = m.url ? `${text}\n<${m.url}|${m.open}>` : text;
  try {
    await run("slack", ws, account, "SLACK_SEND_MESSAGE", { channel, blocks: [{ type: "section", text: { type: "mrkdwn", text: line.slice(0, 2900) } }], fallback_text: text.replaceAll("*", "").slice(0, 300), unfurl_links: false, unfurl_media: false }, {});
  } catch (e) {
    if (e instanceof ComposioError && CLOSED.test(e.message)) throw new SlackChannelError(e.message);
    throw e;
  }
}
