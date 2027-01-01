import "server-only";
import { emailHtml, emailText, fingerprinted, letter, sender, subject, type Facts, type Letter, type Mail } from "@/lib/emails";
import { invoicePdf } from "@/lib/invoicePdf";
import type { OpenBill, OpenInvoice } from "@/lib/openBill";
import type { LiveAgreement } from "@/lib/openAgreement";
import type { LiveQuote } from "@/lib/openQuote";
import type { OpenMeeting } from "@/lib/meetings";
import type { OpenSale } from "@/lib/sales";
import type { Look } from "@/lib/brand";
import { rpc } from "./db";
import { lookOf } from "./look";
import { mailConfig } from "./mailConfig";
import { agreementFile, quoteFile } from "./quoteFile";

// Sends the emails the database lists (db/006_emails.sql), one after another. What an email says is looked up at the moment
// it goes, and its id is Claritia's key for it, so asking twice after a lost answer is still one email.

type Config = NonNullable<ReturnType<typeof mailConfig>>;

/** Claritia takes 10 a second on its Pro plan. */
const APART = 125;
/** Claritia takes 10 MB of files in one email. A signed copy with a long contract and many pictures can be more. */
const FILES_MAX = 10_000_000;
const TIMEOUT = 20_000;
/** Seconds until the next try, after each one that failed. Together 17 hours. */
const WAITS = [60, 300, 900, 3600, 10_800, 21_600, 21_600];
const HOUR = 3600;
/** The link in an email about an account works for an hour, so it's tried again within minutes. */
const SOON = 300;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function facts(m: Mail): Promise<{ f: Facts; invoices: Map<string, OpenInvoice> }> {
  const tokens = Array.isArray(m.data.invoices) ? (m.data.invoices as string[]) : [];
  const [quote, agreement, bill, sale, meeting, form, answers, still, ...paid] = await Promise.all([
    m.quote ? rpc<Facts["quote"]>("quote_open", { p_token: m.quote.token }) : null,
    m.agreement ? rpc<Facts["agreement"]>("agreement_open", { p_token: m.agreement.token }) : null,
    m.bill && !m.sale ? rpc<OpenBill | null>("bill_open", { p_token: m.bill }) : null,
    m.sale ? rpc<OpenSale | null>("sale_open", { p_token: m.sale.token }) : null,
    m.meeting ? rpc<OpenMeeting | null>("meeting_open", { p_token: m.meeting.token }) : null,
    m.data.request || m.data.submission ? rpc<Facts["form"]>("form_mail", { p_request: m.data.request ?? null, p_submission: m.data.submission ?? null }) : null,
    m.kind === "client_answer" ? rpc<Facts["answers"]>("answers_open", { p_id: m.id }) : null,
    // What a teammate hears can have changed while it waited.
    m.kind.startsWith("team") ? rpc<Facts["still"]>("mail_still", { p_id: m.id }) : undefined,
    ...tokens.map((t) => rpc<OpenInvoice | null>("invoice_open", { p_token: t })),
  ]);
  const invoices = new Map(tokens.flatMap((t, i) => (paid[i] ? [[t, paid[i]] as const] : [])));
  return { f: { quote, agreement, bill, sale, meeting, form, answers, still, invoices: [...invoices].map(([token, i]) => ({ token, number: i.number })) }, invoices };
}

/** What goes along, and the fingerprint of a signed copy among it. */
async function attachments(l: Letter, f: Facts, invoices: Map<string, OpenInvoice>, look: Look | null, token: string) {
  const files: { filename: string; content: string; content_type: string }[] = [];
  let sha: string | null = null;
  for (const a of l.attach ?? []) {
    if (a.file === "event") files.push({ filename: a.method === "CANCEL" ? "cancelled.ics" : "meeting.ics", content: Buffer.from(a.ics).toString("base64"), content_type: `text/calendar; charset=utf-8; method=${a.method}` });
    else if (a.file === "quote" || a.file === "agreement") {
      const made = a.file === "quote" ? await quoteFile(token, f.quote as LiveQuote, await lookOf("quote", token)) : await agreementFile(token, f.agreement as LiveAgreement, await lookOf("agreement", token));
      sha = made.sha;
      files.push({ filename: a.name, content: Buffer.from(made.file).toString("base64"), content_type: "application/pdf" });
    }
    else {
      const i = invoices.get(a.token) ?? (await rpc<OpenInvoice | null>("invoice_open", { p_token: a.token }));
      if (i) files.push({ filename: `invoice-${i.number}.pdf`, content: Buffer.from(await invoicePdf(i, look)).toString("base64"), content_type: "application/pdf" });
    }
  }
  return { files, sha };
}

const size = (files: { content: string }[]) => files.reduce((n, f) => n + (f.content.length * 3) / 4, 0);

type Result = "sent" | "skipped" | "failed" | "later" | "stop";

async function sendOne(c: Config, m: Mail): Promise<Result> {
  const account = m.kind.startsWith("account_");
  const later = async (problem: string, seconds = Math.min(WAITS[Math.min(m.tries, WAITS.length) - 1]!, account ? SOON : HOUR * 6), free = false) => {
    await rpc("mail_later", { p_id: m.id, p_wait: Math.ceil(seconds), p_problem: problem, p_free: free });
  };
  try {
    const { f, invoices } = await facts(m);
    let l = letter(m, f, c.base);
    if (!l) {
      await rpc("mail_done", { p_id: m.id, p_state: "skipped" });
      return "skipped";
    }
    const look = await lookOf("workspace", m.workspace);
    let { files, sha } = await attachments(l, f, invoices, look, (m.quote ?? m.agreement)?.token ?? "");
    if (size(files) > FILES_MAX) {
      l = letter(m, { ...f, large: true }, c.base)!;
      ({ files, sha } = await attachments(l, f, invoices, look, ""));
    }
    if (sha) l = fingerprinted(l, sha);
    const res = await fetch(`${c.api}/api/v1/emails/send`, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/json", "Idempotency-Key": m.id },
      body: JSON.stringify({
        // The name these are kept under in Claritia. It holds the address they come from.
        email: "flexmatica",
        from_name: sender(m),
        to: m.to,
        ...(m.reply && m.reply !== m.to ? { reply_to: m.reply } : {}),
        subject: subject(l),
        html: emailHtml(m, l, c.base, look?.colors.primary),
        text: emailText(m, l),
        ...(files.length ? { attachments: files } : {}),
        // Comes back with the news about this email.
        tags: [{ name: "flexmatica", value: m.id }],
      }),
    });
    const said = (await res.json().catch(() => null)) as { status?: string; error?: { code?: string; message?: string; errors?: { field: string; message: string }[] } } | null;
    if (res.ok) {
      await rpc("mail_done", { p_id: m.id, p_state: "sent" });
      if (said?.status !== "suppressed") return "sent";
      // Nothing went: an earlier email to this address came back, or was marked as spam.
      await rpc("mail_news", { p_id: m.id, p_state: "bounced", p_problem: "This address refused an earlier email" });
      return "failed";
    }
    const problem = `${said?.error?.code ?? res.status}: ${[said?.error?.message ?? "no reason given", ...(said?.error?.errors ?? []).map((e) => `${e.field}: ${e.message}`)].join(" ")}`;
    console.error("Email", m.id, problem);
    // Nothing wrong with this email: the key, the domain or the plan is. Every other email would hear the same.
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      const asked = Number(res.headers.get("retry-after")) || HOUR;
      // A minute for a new password or a confirmation: the person waits for it, and it shows soon whether emails go again.
      await later(problem, Math.min(account ? 60 : HOUR, asked), true);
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
  // One that fails doesn't keep the others, or the emails already in the list, from going out.
  if (tick) await Promise.all(["mail_tick", "form_tick", "sale_mail_tick", "sale_soon_tick", "agreement_tick"].map((name) => rpc(name, { p_now: tick.toISOString() }).catch((e) => console.error("Email", name, e instanceof Error ? e.message : e))));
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
