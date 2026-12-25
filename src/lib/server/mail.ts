import "server-only";
import { emailHtml, emailText, letter, sender, subject, type Facts, type Letter, type Mail } from "@/lib/emails";
import { invoicePdf } from "@/lib/invoicePdf";
import type { OpenBill, OpenInvoice } from "@/lib/openBill";
import type { LiveQuote } from "@/lib/openQuote";
import type { OpenMeeting } from "@/lib/meetings";
import type { Look } from "@/lib/brand";
import { rpc } from "./db";
import { lookOf } from "./look";
import { mailConfig } from "./mailConfig";
import { quoteFile } from "./quoteFile";

// Sends the emails the database lists (db/006_emails.sql), one after another. What an email says is looked up at the moment
// it goes, and its id is Resend's key for it, so asking twice after a lost answer is still one email.

type Config = NonNullable<ReturnType<typeof mailConfig>>;

/** Resend takes 10 a second from one account. */
const APART = 125;
const TIMEOUT = 20_000;
/** Seconds until the next try, after each one that failed. Together 17 hours: Resend remembers a key for 24. */
const WAITS = [60, 300, 900, 3600, 10_800, 21_600, 21_600];
const HOUR = 3600;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function facts(m: Mail): Promise<{ f: Facts; invoices: Map<string, OpenInvoice> }> {
  const tokens = Array.isArray(m.data.invoices) ? (m.data.invoices as string[]) : [];
  const [quote, bill, meeting, ...paid] = await Promise.all([
    m.quote ? rpc<Facts["quote"]>("quote_open", { p_token: m.quote.token }) : null,
    m.bill ? rpc<OpenBill | null>("bill_open", { p_token: m.bill }) : null,
    m.meeting ? rpc<OpenMeeting | null>("meeting_open", { p_token: m.meeting.token }) : null,
    ...tokens.map((t) => rpc<OpenInvoice | null>("invoice_open", { p_token: t })),
  ]);
  const invoices = new Map(tokens.flatMap((t, i) => (paid[i] ? [[t, paid[i]] as const] : [])));
  return { f: { quote, bill, meeting, invoices: [...invoices].map(([token, i]) => ({ token, number: i.number })) }, invoices };
}

async function attachments(l: Letter, f: Facts, invoices: Map<string, OpenInvoice>, look: Look | null, quote: string) {
  const files = [];
  for (const a of l.attach ?? []) {
    if (a.file === "event") files.push({ filename: a.method === "CANCEL" ? "cancelled.ics" : "meeting.ics", content: Buffer.from(a.ics).toString("base64"), content_type: `text/calendar; charset=utf-8; method=${a.method}` });
    else if (a.file === "quote") files.push({ filename: a.name, content: Buffer.from(await quoteFile(quote, f.quote as LiveQuote, look)).toString("base64"), content_type: "application/pdf" });
    else {
      const i = invoices.get(a.token) ?? (await rpc<OpenInvoice | null>("invoice_open", { p_token: a.token }));
      if (i) files.push({ filename: `invoice-${i.number}.pdf`, content: Buffer.from(await invoicePdf(i, look)).toString("base64"), content_type: "application/pdf" });
    }
  }
  return files;
}

type Result = "sent" | "skipped" | "failed" | "later" | "stop";

async function sendOne(c: Config, m: Mail): Promise<Result> {
  const later = async (problem: string, seconds = WAITS[Math.min(m.tries, WAITS.length) - 1]!, free = false) => {
    await rpc("mail_later", { p_id: m.id, p_wait: Math.ceil(seconds), p_problem: problem, p_free: free });
  };
  try {
    const { f, invoices } = await facts(m);
    const l = letter(m, f, c.base);
    if (!l) {
      await rpc("mail_done", { p_id: m.id, p_state: "skipped" });
      return "skipped";
    }
    const look = await lookOf("workspace", m.workspace);
    const files = await attachments(l, f, invoices, look, m.quote?.token ?? "");
    const res = await fetch(`${c.api}/emails`, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/json", "Idempotency-Key": m.id },
      body: JSON.stringify({
        from: sender(m, c.from),
        to: [m.to],
        ...(m.reply && m.reply !== m.to ? { reply_to: m.reply } : {}),
        subject: subject(l),
        html: emailHtml(m, l, c.base, look?.colors.primary),
        text: emailText(m, l),
        ...(files.length ? { attachments: files } : {}),
        // Comes back with the news about this email.
        tags: [{ name: "email", value: m.id }],
      }),
    });
    const said = (await res.json().catch(() => null)) as { name?: string; message?: string } | null;
    // The second says this very email went out before, only with a word or a date changed since.
    if (res.ok || said?.name === "invalid_idempotent_request") {
      await rpc("mail_done", { p_id: m.id, p_state: "sent" });
      return "sent";
    }
    const problem = `${said?.name ?? res.status}: ${said?.message ?? "no reason given"}`;
    console.error("Email", m.id, problem);
    // Nothing wrong with this email: the account is out of sends, or its key is. Every other email would hear the same.
    if (/quota_exceeded$/.test(said?.name ?? "") || res.status === 401 || res.status === 403) {
      await later(problem, HOUR, true);
      return "stop";
    }
    if (res.status === 429) {
      await later(problem, Math.max(1, Number(res.headers.get("retry-after")) || 1), true);
      return "stop";
    }
    if (res.status === 409 || res.status >= 500) {
      await later(problem);
      return "later";
    }
    await rpc("mail_done", { p_id: m.id, p_state: "failed", p_problem: problem });
    return "failed";
  } catch (e) {
    const problem = e instanceof Error ? e.message : String(e);
    console.error("Email", m.id, problem);
    await later(problem);
    return "later";
  }
}

export type MailSum = Record<Exclude<Result, "stop">, number>;

/** Sends everything that's due. With a date, what's due by then is worked out first. */
export async function runMail(tick: Date | null): Promise<MailSum> {
  const c = mailConfig();
  const sum: MailSum = { sent: 0, skipped: 0, failed: 0, later: 0 };
  if (!c) return sum;
  if (tick) await rpc("mail_tick", { p_now: tick.toISOString() });
  for (;;) {
    const m = await rpc<Mail | null>("mail_next", {});
    if (!m) return sum;
    const how = await sendOne(c, m);
    if (how === "stop") {
      sum.later++;
      return sum;
    }
    sum[how]++;
    if (how !== "skipped") await wait(APART);
  }
}

const EVERY = 5_000;
const TICK = 60_000;

/** Looks for emails to send for as long as the server is up: every few seconds, and once a minute for reminders. */
export function keepMail(): void {
  const on = mailConfig() !== null;
  let switched = false;
  let ticked = 0;
  const go = async () => {
    try {
      if (!switched) {
        // The database lists nothing while the server can't send.
        await rpc("mail_switch", { p_on: on });
        switched = true;
      }
      if (!on) return;
      const tick = Date.now() - ticked >= TICK;
      if (tick) ticked = Date.now();
      await runMail(tick ? new Date() : null);
    } catch (e) {
      console.error("Email", e instanceof Error ? e.message : e);
    }
    setTimeout(() => void go(), switched ? EVERY : 1_000).unref();
  };
  void go();
}
