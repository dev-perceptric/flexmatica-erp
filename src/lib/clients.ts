// What a client sees of a project, and what they ask for (docs/logic.md, section 39). The database decides what's in it:
// client_view in db/040_clients.sql.
import type { Tone } from "./projects.ts";

export type ClientTask = { id: string; title: string; kind: "todo" | "doing" | "done" | "cancelled"; due: string | null; done: string | null; comments: { id: string; body: string; /** Null: someone at the agency. */ by: string | null; at: string }[] };
export type ClientAsk = { id: string; title: string; body: string; at: string; state: "waiting" | "accepted" | "quoted" | "declined"; reason: string; /** The work is over. */ end?: "done" | "cancelled" | null; /** The token only for the person it was sent to. */ quote?: { state: "open" | "expired" | "declined" | "signed" | null; token: string | null } | null };
export type ClientPage = {
  agency: string; logo: string | null; today: string; project: string;
  /** The project is over, so it can only be read. */
  closed: boolean;
  asks: boolean; talks: boolean; sees: boolean;
  progress: { done: number; total: number } | null;
  tasks: ClientTask[] | null;
  requests: ClientAsk[];
};

export const CLIENT_KINDS: { value: ClientTask["kind"]; label: string; tone: Tone }[] = [
  { value: "doing", label: "In progress", tone: "sky" }, { value: "todo", label: "To do", tone: "gray" }, { value: "done", label: "Done", tone: "green" }, { value: "cancelled", label: "Cancelled", tone: "gray" },
];
/** How a request stands, in the client's words. */
export const ASK: Record<ClientAsk["state"], { label: string; tone: Tone }> = {
  waiting: { label: "Received", tone: "gray" }, accepted: { label: "Accepted", tone: "green" }, quoted: { label: "Quote sent", tone: "sky" }, declined: { label: "Declined", tone: "red" },
};
/** The same, with how its task or its quote ended. */
export function standing(r: ClientAsk): { label: string; tone: Tone } {
  if (r.end) return r.end === "done" ? { label: "Done", tone: "green" } : { label: "Cancelled", tone: "gray" };
  if (r.quote?.state === "declined") return { label: "Quote declined", tone: "red" };
  return r.quote?.state === "expired" ? { label: "Quote expired", tone: "amber" } : ASK[r.state];
}

export type RequestState = "waiting" | "accepted" | "quoted" | "declined" | "duplicate";
export const REQUEST_STATES: { value: RequestState; label: string; tone: Tone }[] = [
  { value: "waiting", label: "Waiting", tone: "amber" }, { value: "accepted", label: "Accepted", tone: "green" }, { value: "quoted", label: "Quote sent", tone: "sky" }, { value: "duplicate", label: "Duplicate", tone: "gray" }, { value: "declined", label: "Declined", tone: "red" },
];
/** A quote that answered a request and won't be paid any more, so the request needs another answer. */
export function quoteOver(r: { state: RequestState; quotes: { status: string; expires_on: string } | null }, today: string): { label: string; tone: Tone } | null {
  if (r.state !== "quoted") return null;
  if (!r.quotes) return { label: "Quote deleted", tone: "red" };
  if (r.quotes.status === "declined") return { label: "Quote declined", tone: "red" };
  return ["sent", "viewed"].includes(r.quotes.status) && r.quotes.expires_on < today ? { label: "Quote expired", tone: "amber" } : null;
}
export const SOURCES: Record<string, string> = { page: "Client page", form: "Form", email: "Email", guest: "Guest", team: "Added by the team" };
/** Still to be answered, and not put off to a later day. */
export const isOpen = (r: { state: RequestState; later_on: string | null }, today: string) => r.state === "waiting" && (!r.later_on || r.later_on <= today);

/** An address in an email's From: `Rosa Diaz <rosa@client.com>`. */
export function readFrom(from: string): { name: string; email: string } | null {
  const [, name = "", inside = from] = /^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/.exec(from) ?? [];
  const email = inside.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? { name: name.trim().slice(0, 120), email } : null;
}
/** The first recipient that's a project's own address at our receiving domain. */
export function projectKey(recipients: unknown, domain: string): string | null {
  for (const r of Array.isArray(recipients) ? recipients : [recipients]) {
    const at = typeof r === "string" ? (readFrom(r)?.email ?? "") : "";
    const [, key, where] = /^([a-z0-9]{16})@(.+)$/.exec(at) ?? [];
    if (key && where === domain.toLowerCase()) return key;
  }
  return null;
}
/** Answers a machine sent by itself: out of office, a delivery failure, a mailing list. */
export function isAutomatic(headers: Record<string, string> | null | undefined, from: string): boolean {
  const h = Object.fromEntries(Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]));
  return (!!h["auto-submitted"] && h["auto-submitted"] !== "no") || !!h["x-autoreply"] || !!h["x-autorespond"] || !!h["list-id"] || ["bulk", "junk", "list", "auto_reply"].includes(h.precedence ?? "") || /^(mailer-daemon|postmaster)@/.test(from);
}
/** What was written this time, without the older email quoted below it. What someone forwards is the request itself. */
export function newWords(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const cut = lines.findIndex((l, i) => i > 0 && (/^On .{5,200}wrote:\s*$/.test(l) || /^-{2,} ?Original message ?-{2,}/i.test(l) || (/^>/.test(l) && lines.slice(i).every((x) => !x.trim() || x.startsWith(">")))));
  const kept = (cut > 0 ? lines.slice(0, cut) : lines).join("\n").trim();
  return kept || text.trim();
}
/** Leaves out the parts of a page nobody reads. One pass each, since a stranger wrote this. */
function without(html: string): string {
  for (const tag of ["head", "style", "script"]) {
    const low = html.toLowerCase();
    const out: string[] = [];
    let at = 0;
    for (let a = low.indexOf(`<${tag}`); a >= 0; a = low.indexOf(`<${tag}`, at)) {
      const b = low.indexOf(`</${tag}>`, a);
      if (b < 0) break;
      out.push(html.slice(at, a));
      at = b + tag.length + 3;
    }
    html = out.join("") + html.slice(at);
  }
  return html;
}
/** Reads an email that came with formatting only. */
export const plainOf = (html: string) =>
  without(html.slice(0, 300_000)).replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi, "\n").replace(/<[^<>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();
