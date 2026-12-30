import "server-only";
import { randomUUID } from "node:crypto";
import { asUser, Refused } from "./db";

// Who has which page open, and what they type, passed on to the others right away. The database decides who may read or write and in
// what order (db/043_pages.sql); this only carries news. When it misses something, like during an update with two apps running,
// everyone's next look at the database makes up for it.

type At = [anchor: number, head: number, version: number];
export type LiveNews =
  | { t: "hello"; key: string }
  | { t: "steps"; epoch: number; from: number; client: string; steps: unknown[] }
  | { t: "state"; epoch: number; version: number; title: string; write: boolean }
  | { t: "who"; seats: { client: string; user: string; at: At | null }[] }
  | { t: "at"; client: string; at: At }
  | { t: "look" }
  /** Something around the text changed, like a comment. */
  | { t: "talk" }
  | { t: "gone" };
type Seat = { client: string; user: string; token: string; key: string; at: At | null; send: (n: LiveNews) => void; end: () => void };
type Since = { epoch: number; version: number; title: string; write: boolean };

const EVERY = 12_000;
const store = globalThis as unknown as { pageRooms?: Map<string, Map<string, Seat>> };
const rooms = (store.pageRooms ??= new Map());

const tell = (page: string, n: LiveNews, but?: string) => { for (const s of rooms.get(page)?.values() ?? []) if (s.client !== but) s.send(n); };
const who = (page: string) => tell(page, { t: "who", seats: [...(rooms.get(page)?.values() ?? [])].map(({ client, user, at }) => ({ client, user, at })) });
const userOf = (token: string) => { try { return String((JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as { sub?: unknown }).sub ?? ""); } catch { return ""; } };

/** What a page is now, for one person. */
const look = (token: string, page: string) => asUser<Since>(token, "page_state", { p_page: page });

/** Opens the line for one window. The database has the last word on whether they may read it, now and every few seconds after. */
export async function openSeat(token: string, page: string, client: string): Promise<ReadableStream<Uint8Array>> {
  const first = await look(token, page);
  // Read only after the database took the token.
  const user = userOf(token);
  if ([...rooms.values()].reduce((n, r) => n + [...r.values()].filter((s) => s.user === user).length, 0) >= 40) throw new Refused("Too many pages are open");
  const line = new TextEncoder();
  let over = false;
  let beat: ReturnType<typeof setInterval> | undefined;
  let seat: Seat;
  const leave = () => {
    if (over) return;
    over = true;
    clearInterval(beat);
    const room = rooms.get(page);
    if (room?.get(client) === seat) room.delete(client);
    if (room && !room.size) rooms.delete(page); else who(page);
  };
  return new ReadableStream<Uint8Array>({
    start(out) {
      const send = (n: LiveNews) => { if (!over) try { out.enqueue(line.encode(`${JSON.stringify(n)}\n`)); } catch { leave(); } };
      const end = () => { leave(); try { out.close(); } catch {} };
      seat = { client, user, token, key: randomUUID(), at: null, send, end };
      const room = rooms.get(page) ?? new Map<string, Seat>();
      rooms.set(page, room);
      room.get(client)?.end();
      rooms.set(page, room.set(client, seat));
      send({ t: "hello", key: seat.key });
      send({ t: "state", ...first });
      who(page);
      beat = setInterval(() => void check(seat, page), EVERY);
    },
    cancel: leave,
  });
}
async function check(seat: Seat, page: string) {
  try {
    const { epoch, version, title, write } = await look(seat.token, page);
    seat.send({ t: "state", epoch, version, title, write });
  } catch (e) {
    if (e instanceof Refused) seat.send({ t: "gone" });
    // A sign-in that ran out comes back with a new one.
    seat.end();
  }
}

export type Wrote = { version?: number; behind?: boolean; again?: boolean };
export async function writePage(token: string, page: string, b: { epoch: number; version: number; steps: unknown[]; doc: unknown; client: string }): Promise<Wrote> {
  const out = await asUser<Wrote>(token, "page_write", { p_page: page, p_epoch: b.epoch, p_version: b.version, p_steps: b.steps, p_doc: b.doc, p_client: b.client });
  if (out.again) tell(page, { t: "look" }, b.client);
  else if (out.version) tell(page, { t: "steps", epoch: b.epoch, from: b.version, client: b.client, steps: b.steps }, b.client);
  return out;
}
/** Where someone's cursor is. Only for a window that has the line open. */
export function moveSeat(page: string, client: string, key: string, at: At) {
  const seat = rooms.get(page)?.get(client);
  if (!seat || seat.key !== key) return;
  seat.at = at;
  tell(page, { t: "at", client, at }, client);
}
/** Something else about the page changed: everyone looks now. Only from someone who can open it. */
export async function lookAll(token: string, page: string) {
  await look(token, page);
  await Promise.all([...(rooms.get(page)?.values() ?? [])].map((s) => check(s, page)));
  tell(page, { t: "talk" });
}

// The app stops at once during an update, in place of waiting for windows that stay open.
if (!(globalThis as { pageStop?: boolean }).pageStop) {
  (globalThis as { pageStop?: boolean }).pageStop = true;
  process.once("SIGTERM", () => { for (const r of rooms.values()) for (const s of [...r.values()]) s.end(); });
}
