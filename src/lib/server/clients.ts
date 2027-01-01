import "server-only";
import { MAX } from "@/lib/forms/schema";
import { UPLOADS } from "@/lib/openForm";
import { isAutomatic, newWords, plainOf, projectKey, readFrom } from "@/lib/clients";
import { asUser, Refused, rpc, table } from "./db";

// What a client sends from a project's page: a request, a comment or a file. The door is the page's private token, or the
// project's id for a guest, who is signed in.

const isToken = (door: string) => /^[0-9a-f]{64}$/.test(door);
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);
const text = (v: unknown, most: number) => (typeof v === "string" ? v.trim().slice(0, most) : "");
type Who = { ip: string | null; bearer: string | null };

/** A name without anything that means something in a path, and a type we take. */
function named(name: string): string | null {
  const plain = name.replace(/[\u0000-\u001f/\\]/g, "").trim().slice(-200) || "File";
  return UPLOADS.some((x) => plain.toLowerCase().endsWith(x)) ? plain : null;
}

/** The page's own function for a visitor, the guest's for someone signed in. */
function call<T>(door: string, who: Who, page: [string, object], guest: [string, object]): Promise<T> {
  if (isToken(door)) return rpc<T>(page[0], { p_token: door, p_ip: who.ip, ...page[1] });
  if (isId(door) && who.bearer) return asUser<T>(who.bearer, guest[0], { p_project: door, ...guest[1] });
  throw new Refused("This page is closed");
}

export async function askFrom(door: string, b: Record<string, unknown>, who: Who) {
  // A field nobody sees. Only a program fills it in, and it hears that all went well.
  if (text(b.trap, 1)) return { done: true };
  if (!isId(b.once)) throw new Refused("Please reload the page and try again");
  const d = { title: text(b.title, 300), body: text(b.body, 20_000), name: text(b.name, 120), email: text(b.email, 320), once: b.once, files: Array.isArray(b.files) ? b.files.filter(isId).slice(0, MAX.files) : [] };
  if (!d.title) throw new Refused("Title required");
  if (isToken(door) && !d.name) throw new Refused("Name required");
  if (isToken(door) && !d.email) throw new Refused("Email required");
  await call(door, who, ["client_ask", { d }], ["guest_ask", { d }]);
  return { done: true };
}
export async function sayFrom(door: string, b: Record<string, unknown>, who: Who) {
  if (text(b.trap, 1)) return { done: true };
  const words = text(b.body, 5001);
  if (!isId(b.task) || !words) throw new Refused("Write something first");
  await call(door, who, ["client_comment", { p_task: b.task, p_name: text(b.name, 120), p_body: words, p_email: text(b.email, 320) || null }], ["guest_comment", { p_task: b.task, p_body: words }]);
  return { done: true };
}
export async function fileFrom(door: string, req: Request, who: Who) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX.bytes + 100_000) throw new Refused("Files can be up to 10 MB");
  const f = (await req.formData().catch(() => null))?.get("file");
  if (!(f instanceof File) || !f.size) throw new Refused("File required");
  if (f.size > MAX.bytes) throw new Refused("Files can be up to 10 MB");
  const name = named(f.name);
  if (!name) throw new Refused("This file type is not supported");
  const d = { p_name: name, p_data: Buffer.from(await f.arrayBuffer()).toString("base64") };
  return { id: await call<string>(door, who, ["client_file", d], ["guest_file", d]), name };
}

// Requests by email. Resend receives them for our domain and tells us an id, and we read the email from Resend with our own
// key, so a made-up message reads nothing. Until both are set, no project offers an address.

export function requestMail(): { domain: string; key: string; api: string } | null {
  const [domain, key] = [process.env.REQUESTS_DOMAIN?.trim().toLowerCase(), process.env.RESEND_API_KEY?.trim()];
  return domain && key ? { domain, key, api: (process.env.RESEND_API?.trim() || "https://api.resend.com").replace(/\/$/, "") } : null;
}
type Received = { from?: string; to?: string[] | string; cc?: string[] | null; subject?: string | null; text?: string | null; html?: string | null; headers?: Record<string, string> | null; attachments?: { id: string; filename?: string | null; size?: number }[] | null };

export async function receiveMail(id: string): Promise<void> {
  const c = requestMail();
  if (!c) return;
  const headers = { Authorization: `Bearer ${c.key}` };
  const get = async <T>(path: string) => {
    const res = await fetch(`${c.api}/emails/receiving/${encodeURIComponent(id)}${path}`, { headers, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    // One that isn't there was never sent to us. Anything else is tried again by Resend.
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Resend answered ${res.status}`);
    return (await res.json()) as T;
  };
  const m = await get<Received>("");
  const from = readFrom(m?.from ?? "");
  const key = m ? (projectKey(m.to, c.domain) ?? projectKey(m.cc ?? [], c.domain)) : null;
  if (!m || !from || !key || isAutomatic(m.headers, from.email)) return;
  const said = newWords(m.text?.trim() ? m.text : plainOf(m.html ?? ""));
  const files = m.attachments ?? [];
  const taken = files.filter((a) => named(a.filename ?? "") && (a.size ?? 0) <= MAX.bytes).slice(0, MAX.files);
  // Files we can't take are named, so the team can ask for them another way.
  const left = files.filter((a) => !taken.includes(a)).map((a) => (a.filename ?? "").slice(0, 100) || "a file without a name");
  const body = left.length ? `${said.slice(0, 18_000)}\n\nNot added, too large or of another type: ${left.slice(0, 10).join(", ")}`.trim() : said;
  const title = (m.subject ?? "").replace(/^((re|fw|fwd):\s*)+/i, "").trim() || said.split("\n")[0]?.slice(0, 120) || "Email without a subject";
  let request: string | null;
  try {
    request = await rpc<string | null>("request_mail", { p_key: key, d: { title, body, ...from, once: id } });
  } catch (e) {
    // The project had its limit for the day, or its files are full. Asking again changes nothing.
    if (e instanceof Refused) return console.error("Request by email", e.message);
    throw e;
  }
  if (!request) return;
  // Tried once more, it brings only what isn't in yet.
  const [{ got } = { got: [] }] = await table<{ got: string[] }[]>(`requests?id=eq.${request}&select=got`);
  const missing: string[] = [];
  let again: string | null = null;
  for (const a of taken.filter((x) => !got.includes(x.id))) {
    const name = named(a.filename ?? "")!;
    try {
      const at = await get<{ download_url?: string }>(`/attachments/${encodeURIComponent(a.id)}`);
      const url = at?.download_url ? new URL(at.download_url) : null;
      if (!url || (url.protocol !== "https:" && !process.env.RESEND_API)) throw new Error("No address for this file");
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`The file answered ${res.status}`);
      const data = Buffer.from(await res.arrayBuffer());
      if (!data.length || data.length > MAX.bytes) throw new Refused("Empty or too large");
      await rpc("request_attach", { p_request: request, p_name: name, p_data: data.toString("base64"), p_from: a.id });
    } catch (e) {
      missing.push(name);
      // A full storage or an empty file is the same the next time.
      if (!(e instanceof Refused)) again = e instanceof Error ? e.message : String(e);
      console.error("File of a request", e instanceof Error ? e.message : e);
    }
  }
  // The request names what's missing from the first try on, and no longer once it's there. So it's right whenever Resend gives up.
  await rpc("request_missing", { p_request: request, p_names: missing });
  if (again) throw new Error(again);
}
