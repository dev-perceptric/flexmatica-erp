// What Flexmatica tells other apps, in words (docs/logic.md, section 33). What an event holds is decided in db/033_events.sql.
// No imports, so tests load it directly.

export type EventType = "client.added" | "quote.viewed" | "quote.signed" | "quote.declined" | "payment.received" | "payment.failed" | "agreement.ending" | TaskEvent;
/** What a project tells its own Slack channel, and what an automation tells a web address. Nobody picks these from the list below. */
type TaskEvent = "task.created" | "task.moved" | "task.done" | "task.commented" | "task.request" | "task.rule";
/** As they're listed on screen. */
export const EVENTS: { value: EventType; label: string }[] = [
  { value: "client.added", label: "Client added" },
  { value: "quote.viewed", label: "Quote viewed" },
  { value: "quote.signed", label: "Quote signed" },
  { value: "quote.declined", label: "Quote declined" },
  { value: "payment.received", label: "Payment received" },
  { value: "payment.failed", label: "Payment failed" },
  { value: "agreement.ending", label: "Agreement ending" },
];
export const TASK_EVENTS: { value: EventType; label: string }[] = [{ value: "task.created", label: "Task added" }, { value: "task.moved", label: "Task moved" }, { value: "task.done", label: "Task done" }, { value: "task.commented", label: "Task comment" }, { value: "task.request", label: "Client request" }, { value: "task.rule", label: "Automation" }];
export const EVENT_LABEL = Object.fromEntries([...EVENTS, ...TASK_EVENTS].map((e) => [e.value, e.label])) as Record<EventType, string>;
/** The ones a channel starts with. Every quote that's opened would be a lot of messages. */
export const SLACK_START: EventType[] = EVENTS.map((e) => e.value).filter((t) => t !== "quote.viewed");

export type Client = { id: string; name: string; website: string | null; contact_name: string | null; contact_email: string | null };
type Quote = { id: string; number: number; title: string; currency: string; monthly: number; quarterly: number; yearly: number; one_time: number };
type Payment = { id: string; amount: number; currency: string; method: string; invoices: number[] };
type Named = { id: string; name: string };
export type EventData = {
  /** On everything but what's about a project. */
  client?: Client;
  project?: Named;
  task?: { id: string; code: string; title: string };
  request?: { id: string; title: string };
  automation?: Named;
  /** Who did it: a teammate, a client or an automation. */
  by?: string;
  now?: string;
  text?: string;
  quote?: Quote;
  payment?: Payment;
  agreement?: { ends_on: string; final_payment: boolean; monthly: number; currency: string };
  reason?: string | null;
  signed_by?: string;
  signed_at?: string;
  viewed_at?: string;
  declined_at?: string;
  paid_at?: string;
};
export type AppEvent = { id: string; type: EventType; at: string; path: string; data: EventData; test: boolean };

/** What an address gets. `url` is the page about it in the app, for people who are signed in. */
export const eventBody = (e: AppEvent, app: string) =>
  JSON.stringify({ id: e.id, type: e.type, timestamp: new Date(e.at).toISOString(), test: e.test, url: e.path ? `${app}${e.path}` : null, data: e.data });

/** An event with made-up facts, so the other app can see every field. */
export function sampleOf(type: EventType, now: Date, currency = "USD"): EventData {
  const at = now.toISOString();
  const client: Client = { id: "00000000-0000-4000-8000-000000000001", name: "Example Client", website: "example.com", contact_name: "Alex Example", contact_email: "alex@example.com" };
  const quote: Quote = { id: "00000000-0000-4000-8000-000000000002", number: 104, title: "Marketing retainer", currency, monthly: 1800, quarterly: 0, yearly: 0, one_time: 500 };
  const payment: Payment = { id: "00000000-0000-4000-8000-000000000003", amount: 1800, currency, method: "card", invoices: [1042] };
  switch (type) {
    case "client.added":
      return { client };
    case "quote.viewed":
      return { client, quote, viewed_at: at };
    case "quote.signed":
      return { client, quote, signed_by: "Alex Example", signed_at: at };
    case "quote.declined":
      return { client, quote, reason: "The timing isn't right", declined_at: at };
    case "payment.received":
      return { client, payment, paid_at: at };
    case "payment.failed":
      return { client, payment, reason: "Card declined" };
    case "agreement.ending":
      return { client, agreement: { ends_on: new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10), final_payment: false, monthly: 1800, currency } };
    default:
      // Nobody can pick a project's own events there, so there's nothing to try out.
      return { client };
  }
}

const money = (n: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
/** Slack's own three signs, so a client's name can't mention a channel or make a link. Its formatting signs are left out. */
export const slackSafe = (s: string) => s.replace(/[*~`\r\n]+/g, " ").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").trim();

function taskLine({ type, data: d }: AppEvent): { text: string; open: string } {
  const by = slackSafe(d.by ?? "Someone");
  const task = `*${slackSafe(`${d.task?.code ?? ""} ${d.task?.title ?? ""}`)}*`;
  const quote = d.text?.trim() ? `\n>${slackSafe(d.text).slice(0, 500)}` : "";
  const open = "Open task";
  if (type === "task.request") return { text: `New request from ${by}: *${slackSafe(d.request?.title ?? "")}*`, open: "Open requests" };
  if (type === "task.commented") return { text: `${by} commented on ${task}${quote}`, open };
  if (type === "task.done") return { text: `${by} finished ${task}`, open };
  if (type === "task.moved") return { text: `${by} moved ${task} to ${slackSafe(d.now ?? "another column")}`, open };
  return { text: `${by} added ${task}`, open };
}

/** One line for people, and the name of the page it's about. */
export function slackLine(e: AppEvent): { text: string; open: string } {
  const d = e.data;
  const who = `*${slackSafe(d.client?.name ?? "")}*`;
  const why = d.reason ? `\n>${slackSafe(d.reason).slice(0, 500)}` : "";
  const q = d.quote;
  const sums = q ? [q.monthly && `${money(q.monthly, q.currency)} monthly`, q.quarterly && `${money(q.quarterly, q.currency)} quarterly`, q.yearly && `${money(q.yearly, q.currency)} yearly`, q.one_time && `${money(q.one_time, q.currency)} one-time`].filter(Boolean).join(", ") : "";
  const p = d.payment;
  const bills = p?.invoices.length ? ` for ${p.invoices.length === 1 ? "invoice" : "invoices"} ${p.invoices.join(", ")}` : "";
  switch (e.type) {
    case "client.added":
      return { text: `New client: ${who}`, open: "Open client" };
    case "quote.viewed":
      return { text: `${who} viewed quote ${q!.number}`, open: "Open quote" };
    case "quote.signed":
      return { text: `${who} signed quote ${q!.number}${sums ? `: ${sums}` : ""}`, open: "Open quote" };
    case "quote.declined":
      return { text: `${who} declined quote ${q!.number}${why}`, open: "Open quote" };
    case "payment.received":
      return { text: `${who} paid ${money(p!.amount, p!.currency)}${bills}`, open: "Open billing" };
    case "payment.failed":
      return { text: `Payment of ${money(p!.amount, p!.currency)} from ${who}${bills} failed${why}`, open: "Open billing" };
    case "agreement.ending":
      return { text: d.agreement!.final_payment ? `Final payment of ${who} is on ${day(d.agreement!.ends_on)}` : `Agreement with ${who} ends on ${day(d.agreement!.ends_on)}`, open: "Open billing" };
    default:
      return taskLine(e);
  }
}

/** A list brought in at once is one message, not hundreds. */
const MANY = 5;
export type Message<T> = { of: T[]; text: string; url: string | null; open: string; test: boolean };
export function slackMessages<T extends { event: AppEvent }>(list: T[], app: string): Message<T>[] {
  const added = list.filter((x) => x.event.type === "client.added" && !x.event.test);
  const lump = added.length > MANY;
  const about = (x: T) => (["task.created", "task.moved", "task.done"].includes(x.event.type) ? `${x.event.type}:${x.event.data.project?.id}` : "");
  const same = new Map<string, T[]>();
  for (const x of list) if (about(x)) same.set(about(x), [...(same.get(about(x)) ?? []), x]);
  const out: Message<T>[] = [];
  for (const x of list) {
    const alike = same.get(about(x)) ?? [];
    if (alike.length > MANY) {
      const p = x.event.data.project!;
      if (x === alike[0]) out.push({ of: alike, text: `${alike.length} tasks ${{ "task.created": "added", "task.moved": "moved", "task.done": "finished" }[x.event.type as "task.done"]} in *${slackSafe(p.name)}*`, url: `${app}/projects/${p.id}`, open: "Open project", test: false });
      continue;
    }
    if (lump && added.includes(x)) {
      if (x !== added[0]) continue;
      const names = added.slice(0, 3).map((a) => `*${slackSafe(a.event.data.client!.name)}*`);
      out.push({ of: added, text: `${added.length} clients added: ${names.join(", ")} and ${added.length - 3} more`, url: `${app}/clients`, open: "Open clients", test: false });
    } else {
      const { text, open } = slackLine(x.event);
      out.push({ of: [x], text, url: x.event.path ? `${app}${x.event.path}` : null, open, test: x.event.test });
    }
  }
  return out;
}

export type DeliveryState = "waiting" | "sent" | "failed";
export const DELIVERY: Record<DeliveryState, { label: string; tone: "sky" | "green" | "red" }> = {
  waiting: { label: "Pending", tone: "sky" },
  sent: { label: "Delivered", tone: "green" },
  failed: { label: "Failed", tone: "red" },
};
export type Problem = "failing" | "gone" | "signed_out" | "channel";
export const PROBLEM: Record<Problem, string> = {
  failing: "Turned off after three days without a delivery",
  gone: "Turned off. The address no longer accepts events",
  signed_out: "Sign-in expired",
  channel: "Channel not available",
};
/** The rest of it, cut short: enough to tell two on one host apart. */
export const pathOf = (url: string) => {
  const rest = url.slice(url.indexOf(hostOf(url)) + hostOf(url).length).replace(/\/$/, "");
  return rest.length > 24 ? `${rest.slice(0, 11)}…${rest.slice(-6)}` : rest;
};
/** The address without what's after it, which is often a key. */
export const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
