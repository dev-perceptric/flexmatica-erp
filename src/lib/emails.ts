import { formatMoney } from "./books/money.ts";
import { eventIcs } from "./ics.ts";
import { calendarEvent, PLACE, type OpenMeeting } from "./meetings.ts";
import type { OpenBill } from "./openBill.ts";
import type { LiveAgreement } from "./openAgreement.ts";
import type { LiveQuote, Move } from "./openQuote.ts";
import { onColor } from "./brand.ts";
import { sourceWords, type Kept, type Source } from "./forms/schema.ts";
import { BOX, box, counts, EVERY_LABEL, packOf, PER, roomOf, sumWords, totalsOf, type Every, type Repeat } from "./quotes.ts";
import { type OpenSale, REPEATS } from "./sales.ts";
import { partName, planSums } from "./plans.ts";

// What every email says and how it looks (docs/logic.md, section 10). Each one is a list of parts, and both its versions,
// HTML and plain text, are written from that list. Pure, so tests and the picture script load it directly.

/** One email from the list in the database: mail_next in db/006_emails.sql. */
export type Mail = {
  id: string;
  kind: string;
  to: string;
  name: string;
  reply: string | null;
  data: Record<string, unknown>;
  tries: number;
  made: string;
  workspace: string;
  agency: string;
  /** Changes with the logo. Null when there is none. */
  logo: string | null;
  company: string | null;
  client: string | null;
  quote: { id: string; number: number; title: string; version: number; token: string } | null;
  /** A contract without a quote. */
  agreement?: { id: string; name: string; version: number; token: string } | null;
  bill: string | null;
  /** An invoice the agency wrote. */
  sale?: { id: string; number: number; token: string } | null;
  meeting: { token: string; moves: number; name: string; email: string; phone: string | null; note: string; timezone: string; host: string | null; host_timezone: string | null; by: "client" | "host" | null } | null;
};
/** A form waiting for a client's answers, or one that came in: form_mail in db/016_forms.sql. */
export type FormFacts = { form: string; token?: string; intro?: string; started?: boolean } & Partial<{ id: string; kind: "lead" | "client"; name: string | null; email: string | null; phone: string | null; company: string | null; answers: Kept[]; source: Source }>;
/** What the team answered a client or a guest: answers_open in db/061_portal_care.sql. */
export type AnswerFacts = { project: string; token?: string; guest?: string; answers: { task: string; text: string }[] };
/** What the pages behind the links say right now. Null when the link no longer opens. */
export type Facts = { quote?: { state: string } | LiveQuote | null; agreement?: { state: string } | LiveAgreement | null; bill?: OpenBill | null; sale?: OpenSale | null; meeting?: OpenMeeting | null; form?: FormFacts | null; answers?: AnswerFacts | null; /** What an email to a teammate still says: mail_still in db/064_events_care.sql. Null when nothing in it is true any more. */ still?: Record<string, unknown> | null; invoices?: { number: number; token: string }[]; /** The signed copy is too large to attach. */ large?: boolean };

type Part = { text: string } | { facts: [string, string][] };
type Attach = { file: "quote"; name: string } | { file: "agreement"; name: string } | { file: "invoice"; token: string; name: string } | { file: "event"; ics: string; method: string };
export type Letter = { subject: string; title: string; preview: string; parts: Part[]; button?: { label: string; href: string }; attach?: Attach[] };

const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
const time = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const longDay = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(iso));
const shortDay = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
const card = (c: { brand: string | null; last4: string | null }) => `${(c.brand ?? "card").replace(/\b[a-z]/g, (x) => x.toUpperCase())} ending in ${c.last4}`;
/** "Card", or "Bank account", and which one. */
const method = (c: { kind?: "card" | "bank" | null; brand: string | null; last4: string | null } | null | undefined): [string, string | null] => [c?.kind === "bank" ? "Bank account" : "Card", c?.last4 ? card(c) : null];
const some = (rows: [string, string | null | undefined | false][]) => rows.filter((r): r is [string, string] => Boolean(r[1]));

/** The same email with the fingerprint of the signed copy in it, so either side can show its file is the one that was sent. */
export const fingerprinted = (l: Letter, sha: string): Letter => ({ ...l, parts: [...l.parts, { facts: [["Fingerprint of the signed copy (SHA-256)", sha]] }] });

/** What one email says, or null when it's no longer true and shouldn't go. `base` is the app's address. */
export function letter(m: Mail, f: Facts, base: string): Letter | null {
  if (f.still === null) return null;
  if (f.still) m = { ...m, data: f.still };
  const d = m.data;
  if (m.kind === "invite")
    return !d.token
      ? null
      : {
          subject: `Invitation to ${m.agency}`,
          title: `Invitation to ${m.agency}`,
          preview: `Access to the team of ${m.agency}.`,
          parts: [{ text: `${m.reply ?? "A team owner"} invited you to join the team of ${m.agency} on Flexmatica. The invitation is for ${m.to} and expires in 14 days.` }],
          button: { label: "Accept invitation", href: `${base}/invite/${d.token as string}` },
        };
  if (m.kind === "guest_invite")
    return !d.token ? null : {
      subject: `Your access to ${d.project as string}`, title: d.project as string, preview: `${m.agency} shared a project with you.`,
      parts: [{ text: `${m.agency} invited you to follow ${d.project as string}. Sign in with ${m.to} to open it. The invitation expires in 14 days.` }],
      button: { label: "Open project", href: `${base}/guest/${d.token as string}` },
    };
  if (m.kind === "client_answer") return answerLetter(m, f.answers ?? null, base);
  if (m.kind === "request_answered" || m.kind === "team_request") return requestLetter(m, base);
  if (m.kind.startsWith("account_")) return accountLetter(m, base);
  if (m.kind.startsWith("plan_")) return planLetter(m, base);
  if (["team_task", "team_mention", "team_update", "team_due"].includes(m.kind)) return taskLetter(m, base);
  if (m.kind === "team_week") return weekLetter(m, base);
  if (m.kind === "team_spam" || m.kind === "team_storage") return careLetter(m, base);
  if (m.kind.includes("form")) return formLetter(m, f.form ?? null, base);
  if (m.meeting) return meetingLetter(m, m.meeting, f.meeting ?? null, base);
  if (m.agreement) return agreementLetter(m, m.agreement, f, base);
  if (m.quote) return quoteLetter(m, m.quote, f, base);
  if (m.kind === "refund") return refundLetter(m, base);
  if (m.sale) return saleLetter(m, m.sale, f, base);
  return billLetter(m, f, base);
}

/** Tasks: one given to a teammate, one that names them, what changed on one they follow, and what's due. */
function taskLetter(m: Mail, base: string): Letter {
  const d = m.data as { project: string | null; by: string | null; count: number; tasks: { id: string; name: string | null; title: string; due: string; project: string | null }[]; id: string; name: string | null; title: string; text: string; where?: string; today: string; lines: { by: string | null; text: string }[] };
  const by = d.by ?? "A teammate";
  const off = { text: "These emails can be changed under Notifications in My tasks." };
  if (m.kind === "team_mention") {
    const what = [d.name, d.title].filter(Boolean).join(" ");
    return { subject: `${by} mentioned you: ${what}`, title: "New mention", preview: d.text, parts: [{ text: `${by} mentioned you in ${d.where === "description" ? "the description of a task" : "a comment"}.` }, { facts: [["Task", what], ...(d.project ? [["Project", d.project] as [string, string]] : []), [d.where === "description" ? "Description" : "Comment", d.text]] }, off], button: { label: "Open task", href: `${base}/tasks/${d.id}` } };
  }
  if (m.kind === "team_update") {
    const what = [d.name, d.title].filter(Boolean).join(" ");
    const more = d.count - d.lines.length;
    return { subject: `${d.count === 1 ? "1 update" : `${d.count} updates`}: ${what}`, title: "Task updates", preview: d.lines[0]?.text ?? "", parts: [{ facts: [["Task", what], ...(d.project ? [["Project", d.project] as [string, string]] : [])] }, { facts: [...d.lines.map((l): [string, string] => [l.by ?? "A teammate", l.text]), ...(more > 0 ? [["More in the task", String(more)] as [string, string]] : [])] }, off], button: { label: "Open task", href: `${base}/tasks/${d.id}` } };
  }
  if (m.kind === "team_due") {
    const only = d.count === 1 ? d.tasks[0]! : null;
    const name = (t: (typeof d.tasks)[number]) => [t.name, t.title].filter(Boolean).join(" ");
    const more = d.count - d.tasks.length;
    return { subject: only ? `Due ${only.due === d.today ? "today" : day(only.due)}: ${name(only)}` : `${d.count} tasks are due soon`, title: only ? "Task due soon" : "Tasks due soon", preview: d.tasks.map(name).join(", ").slice(0, 200), parts: [{ facts: [...d.tasks.map((t): [string, string] => [t.due === d.today ? "Today" : day(t.due), [name(t), t.project].filter(Boolean).join(", ")]), ...(more > 0 ? [["More in My tasks", String(more)] as [string, string]] : [])] }, off], button: only ? { label: "Open task", href: `${base}/tasks/${only.id}` } : { label: "Open My tasks", href: `${base}/tasks` } };
  }
  const one = d.count === 1 ? d.tasks[0]! : null;
  const what = one ? `${one.name} ${one.title}` : `${d.count} tasks in ${d.project}`;
  return {
    subject: `Assigned to you: ${what}`,
    title: one ? "New task" : "New tasks",
    preview: `${by}, ${d.project}.`,
    parts: [{ text: `${by} assigned ${one ? "a task" : `${d.count} tasks`} to you in ${d.project}.` }, { facts: [...d.tasks.map((t): [string, string] => [t.name ?? "Task", t.title]), ...(d.count > d.tasks.length ? [["More in My tasks", String(d.count - d.tasks.length)] as [string, string]] : [])] }, off],
    button: one ? { label: "Open task", href: `${base}/tasks/${one.id}` } : { label: "Open My tasks", href: `${base}/tasks` },
  };
}

/** What a client asked for: the news of it for the team, and the answer for the client. */
function requestLetter(m: Mail, base: string): Letter {
  const d = m.data as { project: string; project_id: string; title: string; text: string; by: string | null; answer: "accepted" | "declined" | "duplicate"; reason: string | null; token: string | null; guest: string | null };
  if (m.kind === "team_request")
    return { subject: `New request: ${d.title}`, title: "New request", preview: d.text || d.project, parts: [{ facts: some([["Project", d.project], ["From", d.by], ["Request", d.title], ["Details", d.text]]) }], button: { label: "Open requests", href: `${base}/projects/${d.project_id}/requests` } };
  const page = d.token ? `${base}/c/${d.token}` : d.guest ? `${base}/shared/${d.guest}` : null;
  const said = { accepted: "We've accepted your request and added it to the project.", duplicate: "We're already working on this, so your request joins the work that's under way.", declined: "We can't take this one on." }[d.answer];
  return {
    subject: `${d.answer === "declined" ? "About your request" : "Request accepted"}: ${d.title}`, title: d.answer === "declined" ? "About your request" : "Request accepted", preview: d.reason ?? said,
    parts: [{ text: m.name ? `Hi ${m.name}, thanks for your message. ${said}` : `Thanks for your message. ${said}` }, { facts: some([["Request", d.title], ["Project", d.project], ["Reason", d.reason]]) }],
    ...(page ? { button: { label: "Open project", href: page } } : {}),
  };
}

/** The team's answers to what a client or a guest wrote under tasks. Null when they're all hidden or deleted by now, or the project isn't open to them any more. */
function answerLetter(m: Mail, a: AnswerFacts | null, base: string): Letter | null {
  if (!a?.answers.length) return null;
  const n = a.answers.length;
  return {
    subject: `${n === 1 ? "New answer" : `${n} new answers`}: ${a.project}`, title: n === 1 ? "New answer" : `${n} new answers`, preview: a.answers[0]!.text,
    parts: [{ text: `${m.agency} answered your ${n === 1 ? "comment" : "comments"} in ${a.project}.` }, { facts: a.answers.slice(0, 10).map((x) => [x.task, x.text]) }, ...(n > 10 ? [{ text: `And ${n - 10} more in the project.` }] : [])],
    button: { label: "Open project", href: a.token ? `${base}/c/${a.token}` : `${base}/shared/${a.guest}` },
  };
}

/** Flexmatica's own plan: a trial that's nearly over, one that has ended, and a card that was refused. */
function planLetter(m: Mail, base: string): Letter {
  const button = { label: m.kind === "plan_late" ? "Update payment details" : "See the plans", href: `${base}/settings/plan` };
  const keep = "Your clients' payments continue either way, and the money keeps going to your own account.";
  if (m.kind === "plan_late") return { subject: "Your Flexmatica payment didn't go through", title: "Payment didn't go through", preview: "A new card fixes it.", parts: [{ text: `The payment for ${m.agency} was declined. We'll try the card again over the next days, so you may want to check it or add another one.` }, { text: keep }], button };
  const ends = day(m.data.ends as string);
  if (m.kind === "plan_soon") return { subject: `Your Flexmatica trial ends on ${ends}`, title: "Your trial ends soon", preview: "Choose a plan to keep going without a break.", parts: [{ text: `The trial for ${m.agency} ends on ${ends}. If you'd like to keep working without a break, you can choose a plan now and only pay once the trial is over.` }, { text: `After that day, new quotes, projects and tasks wait until you choose a plan. ${keep}` }], button };
  return { subject: "Your Flexmatica trial has ended", title: "Your trial has ended", preview: "Everything is still there.", parts: [{ text: `The trial for ${m.agency} has ended. Everything you made is still there, and new quotes, projects and tasks wait until you choose a plan.` }, { text: keep }], button };
}

/** What an owner should know before something goes missing: submissions held as spam, and storage that's nearly full. */
function careLetter(m: Mail, base: string): Letter {
  if (m.kind === "team_storage")
    return { subject: `File storage of ${m.agency} is over 80 percent full`, title: "File storage nearly full", preview: "New files can't be added once it's full.", parts: [{ text: `The file storage of ${m.agency} is over 80 percent full. Once it's full, new files can't be added, also by clients. Deleting files that are no longer needed makes room.` }], button: { label: "Open Flexmatica", href: base } };
  const d = m.data as { count: number; forms: string[] };
  const one = d.count === 1;
  return {
    subject: one ? "1 form submission held as spam" : `${d.count} form submissions held as spam`, title: "Held as spam", preview: d.forms.slice(0, 5).join(", "),
    parts: [{ text: `${one ? "A new form submission looks" : `${d.count} new form submissions look`} like spam, so nothing else was done with ${one ? "it" : "them"}. A real lead can be among ${one ? "what's held" : "them"}, so please take a look.` }, { facts: [[d.forms.length === 1 ? "Form" : "Forms", d.forms.slice(0, 5).join(", ") + (d.forms.length > 5 ? ` and ${d.forms.length - 5} more` : "")]] }],
    button: { label: "Review submissions", href: `${base}/forms/submissions?view=spam` },
  };
}

const HOUR = 3_600_000;
/** What someone asked for while signing in. Its link works for an hour, so a later one is of no use. */
function accountLetter(m: Mail, base: string): Letter | null {
  // Someone tried to sign up with an address that has an account. Nothing secret is in it, and it's theirs to ignore.
  if (m.kind === "account_exists")
    return { subject: "You already have a Flexmatica account", title: "You already have an account", preview: "Sign in with the password you have.", parts: [{ text: `Someone, probably you, tried to make a new Flexmatica account for ${m.to}. There already is one, so please sign in with its password. If you forgot it, choose Reset password there.` }], button: { label: "Sign in", href: `${base}/login${typeof m.data.next === "string" ? `?${new URLSearchParams({ next: m.data.next })}` : ""}` } };
  const token = m.data.token as string | undefined;
  if (!token || Date.now() - Date.parse(m.made) > HOUR) return null;
  const link = (page: string, next?: unknown) => `${base}/${page}?${new URLSearchParams({ token, ...(typeof next === "string" && next !== "/" ? { next } : {}) })}`;
  if (m.kind === "account_password")
    return { subject: "New password for Flexmatica", title: "New password", preview: "The link expires in one hour.", parts: [{ text: `A new password was requested for ${m.to}. The link works once and expires in one hour.` }], button: { label: "Set new password", href: link("password", m.data.next) } };
  if (m.kind === "account_leave" || m.kind === "account_move") {
    const other = m.data.other as string;
    return { subject: "New email address for Flexmatica", title: "New email address", preview: "Both addresses have to agree.", parts: [{ text: `Your Flexmatica account is moving ${m.kind === "account_leave" ? `from ${m.to} to ${other}` : `from ${other} to ${m.to}`}. We sent a link to both addresses, and the change happens once both are used. This one works once and expires in one hour.` }], button: { label: "Agree to the change", href: `${link("confirm", m.data.next)}&change` } };
  }
  return { subject: "Email confirmation for Flexmatica", title: "Email confirmation", preview: "One step left to open your account.", parts: [{ text: `Please confirm ${m.to} to open your Flexmatica account. The link works once and expires in one hour.` }], button: { label: "Confirm email", href: link("confirm", m.data.next) } };
}

function quoteLetter(m: Mail, q: NonNullable<Mail["quote"]>, f: Facts, base: string): Letter | null {
  const mine = `${base}/quotes/${q.id}`;
  if (m.kind === "team_declined") {
    const reason = m.data.reason as string | null;
    if (m.data.move) return { subject: `Change requested by ${m.client}`, title: "Change requested", preview: reason ?? "", parts: [{ text: `${m.client} has not confirmed the monthly services yet and asked for a change.` }, { facts: some([["Client", m.client], ["Services", q.title], ["Message", reason ?? "Not provided"]]) }], button: { label: "Review client", href: `${base}/clients/moves/${q.id}` } };
    return { subject: `Quote ${q.number} declined by ${m.client}`, title: "Quote declined", preview: reason ?? q.title, parts: [{ facts: some([["Client", m.client], ["Quote", `${q.number}, ${q.title}`], ["Decline reason", reason ?? "Not provided"]]) }], button: { label: "Review quote", href: mine } };
  }
  if (m.kind === "team_failed") {
    const d = m.data as { failure: string; amount: number; currency: string };
    return { subject: `Payment failed: ${m.client}`, title: "Payment failed", preview: `${d.failure}.`, parts: [{ text: "The bank did not complete this payment, so the quote is unpaid. The client was asked to pay again." }, { facts: some([["Client", m.client], ["Quote", `${q.number}, ${q.title}`], ["Amount due", formatMoney(d.amount, d.currency)], ["Reason", d.failure]]) }], button: { label: "Open quote", href: mine } };
  }
  const o = f.quote;
  if (!o || !("lines" in o) || (o.state !== "open" && o.state !== "signed")) return null;
  const money = (n: number) => formatMoney(n, o.currency);
  const link = `${base}/q/${q.token}`;
  const copy: Attach = { file: "quote", name: `${o.move ? "agreement" : "quote"}-${o.number}.pdf` };

  if (m.kind === "quote" || m.kind === "quote_reminder") {
    if (o.state !== "open" || o.version !== m.data.version || o.turn !== o.as) return null;
    if (o.move) return moveLetter(m, o, o.move, link);
    const [once, room] = [box(o.lines, "once", o.tax_bp).total, roomOf(o.lines, o.tax_bp)];
    const sums = totalsOf(o.lines, o.tax_bp).filter((t) => t.every !== "once");
    // Before they pick a package there's no total yet.
    const open = o.as === "first" && o.packages.length > 0;
    const facts = { facts: some([["Quote", o.title], open ? ["Packages", o.packages.map((k) => k.name).join(", ")] : ["Package", packOf(o.lines, o.packages)?.name], ...(open ? [] : sums.flatMap((t): [string, string][] => (t.every === "month" && room ? [["Monthly minimum", money(t.total)], ["Monthly maximum", money(t.total + room)]] : [[BOX[t.every].total, money(t.total)]]))), ["One-time total", !open && once > 0 && money(once)], ["Payment plan", !open && once > 0 && o.plan.length > 0 && `${o.plan.length} payments, ${money(planSums(o.plan, once)[0]!)} at signing`], ["Expiry date", day(o.expires_on)]]) };
    const button = { label: "Review quote", href: link };
    if (o.as === "second") return secondLetter(m, { noun: "quote", name: o.title, by: o.signed_by!, client: o.client, until: o.expires_on, opened: o.opened, facts, button });
    if (m.kind === "quote_reminder") {
      const last = m.data.why === "expiring";
      return {
        subject: last ? `Quote expiring tomorrow: ${o.title}` : `Reminder: quote from ${m.agency}`,
        title: last ? "Quote expiring tomorrow" : "Quote reminder",
        preview: `${o.title}, open until ${day(o.expires_on)}.`,
        parts: [{ text: last ? `The quote from ${m.agency} for ${o.client} expires tomorrow. It can be reviewed and signed online until the end of the day.` : `The quote from ${m.agency} for ${o.client} is awaiting your review. It can be signed online.` }, facts],
        button,
      };
    }
    const again = o.version > 1;
    return {
      subject: `${again ? "Updated quote" : "Quote"} from ${m.agency}: ${o.title}`,
      title: again ? "Updated quote" : `Quote from ${m.agency}`,
      preview: `${o.title}, open until ${day(o.expires_on)}.`,
      parts: [{ text: o.intro.trim() || `${m.agency} has prepared ${again ? "an updated quote" : "a quote"} for ${o.client}. It can be reviewed and signed online.` }, ...replaced("quote", o.replaced), ...(again && o.changes ? [{ text: `Changed since the last version: ${o.changes}` }] : []), facts],
      button,
    };
  }

  if (o.state !== "signed") return null;
  if (m.kind === "quote_copy")
    return copyLetter(m, { noun: "quote", name: o.title, facts: { facts: some([["Quote", `${o.number}, ${o.title}`], ...signers(o)]) }, link, large: f.large, attach: { ...copy, name: `signed-${copy.name}` } });
  // Signed half an hour ago and not paid since. Once it is, quote_paid and team_paid say more.
  if (m.kind === "team_signed") {
    if (!o.pay) return null;
    return { subject: `Quote ${o.number} signed by ${o.client}, payment pending`, title: "Quote signed, payment pending", preview: `${o.client}, ${o.title}.`, parts: [{ facts: some([["Client", o.client], ["Quote", `${o.number}, ${o.title}`], ...signers(o), ["Due now", o.pay.due > 0 && money(o.pay.due)], ...payRows(o.pay.repeats, money), ["Payment deadline", day(o.pay.pay_by)]]) }], button: { label: "Open quote", href: mine } };
  }
  if (m.kind === "quote_signed") {
    if (!o.pay) return null;
    return {
      subject: `Signed copy: ${o.title}`,
      title: "Signature complete",
      preview: `Signed copy of ${o.title}.`,
      parts: [{ text: `Thank you. The quote from ${m.agency} is signed. ${f.large ? "The signed copy can be downloaded from the quote." : "The signed copy is attached."}${o.pay.late ? "" : " The work begins once the payment step is complete."}` }, { facts: some([["Quote", `${o.number}, ${o.title}`], ...signers(o), ["Due now", o.pay.due > 0 && money(o.pay.due)], ["Payment deadline", day(o.pay.pay_by)]]) }],
      button: { label: o.pay.late ? "Open quote" : "Complete payment", href: link },
      attach: f.large ? [] : [{ ...copy, name: `signed-${copy.name}` }],
    };
  }
  if (m.kind === "quote_ready") {
    if (!o.pay || o.pay.late) return null;
    return {
      attach: f.large ? [] : [{ ...copy, name: `signed-${copy.name}` }],
      subject: `Signatures complete: ${o.title}`,
      title: "Signatures complete",
      preview: "The payment step is open.",
      parts: [{ text: `Your quote from ${m.agency} has both signatures. ${f.large ? "The signed copy can be downloaded from the quote." : "The signed copy is attached."} The work begins once the payment step is complete.` }, { facts: some([["Quote", o.title], ...signers(o), ["Due now", o.pay.due > 0 && money(o.pay.due)], ...payRows(o.pay.repeats, money), ["Payment deadline", day(o.pay.pay_by)]]) }],
      button: { label: "Complete payment", href: link },
    };
  }
  if (m.kind === "quote_unpaid") {
    if (!o.pay || o.pay.late) return null;
    if (o.move) return moveLetter(m, o, o.move, link);
    return {
      subject: `Payment pending: ${o.title}`,
      title: "Payment pending",
      preview: `The signed quote starts once payment is complete.`,
      parts: [
        { text: `Your quote from ${m.agency} is signed. The work begins once the payment step is complete.` },
        { facts: some([["Quote", o.title], ["Due now", o.pay.due > 0 && money(o.pay.due)], ...payRows(o.pay.repeats, money), ["Payment deadline", day(o.pay.pay_by)]]) },
      ],
      button: { label: "Complete payment", href: link },
    };
  }
  if (m.kind === "quote_failed") {
    if (!o.pay) return null;
    const back = (m.data.failure as string).includes("returned");
    return {
      subject: `Payment unsuccessful: ${money(o.pay.due)} to ${m.agency}`,
      title: "Payment unsuccessful",
      preview: `${m.data.failure as string}.`,
      parts: [{ text: `Your bank ${back ? "returned" : "did not complete"} the payment to ${m.agency}. It can be paid again online, from another account or by another method.` }, { facts: some([["Quote", `${o.number}, ${o.title}`], ["Amount due", money(o.pay.due)], ["Reason", m.data.failure as string], ["Payment deadline", day(o.pay.pay_by)]]) }],
      button: { label: "Complete payment", href: link },
    };
  }
  const r = o.receipt;
  if (!r) return null;
  const waits = r.state === "processing";
  // What's still to come of a payment plan.
  const rest = (r.plan ?? []).filter((p) => p.state === "coming").map((p): [string, string] => [p.name, `${money(p.amount)}, ${p.on ? day(p.on) : "on completion of the work"}`]);
  // With a quarter or a year in it, the next payment isn't what every payment is.
  const mixed = o.lines.some((l) => counts(l) && (l.every === "quarter" || l.every === "year"));
  const next: [string, string | null] = [rest.length ? "Next recurring payment" : "Next payment", r.next_on ? `${mixed && r.monthly ? `${money(r.monthly)} on ` : ""}${day(r.next_on)}` : null];
  if (m.kind === "receipt") {
    if (r.state !== "paid" || !r.amount || !r.invoice) return null;
    return {
      subject: `Receipt from ${m.agency}: ${o.title}`,
      title: "Payment received",
      preview: `${money(r.amount)} for ${o.title}.`,
      parts: [{ text: `Thank you. The bank confirmed your payment to ${m.agency}. The paid invoice is attached.` }, { facts: some([["Payment", money(r.amount)], ["Quote", `${o.number}, ${o.title}`], method(r), next, ...rest]) }],
      button: r.bill ? { label: "Billing page", href: `${base}/b/${r.bill}` } : r.sale ? { label: "Payment plan", href: `${base}/p/${r.sale}` } : { label: "Open quote", href: link },
      attach: [{ file: "invoice", token: r.invoice, name: "invoice.pdf" }],
    };
  }
  if (o.move) return movedLetter(m, o, o.move, r, { link, mine: `${base}/clients/moves/${q.id}`, base, large: f.large });
  const facts = { facts: some([["Quote", `${o.number}, ${o.title}`], ["Package", packOf(o.lines, o.packages)?.name], ...signers(o), ["Payment", r.amount ? money(r.amount) : null], method(r), ["Expected confirmation", r.expected_on ? day(r.expected_on) : null], [mixed ? "" : "Monthly payment", !mixed && r.monthly ? money(r.monthly) : null], next, ...rest]) };
  const attach: Attach[] = f.large ? [] : [{ ...copy, name: `signed-${copy.name}` }];
  if (m.kind === "team_paid")
    return { subject: `Quote ${o.number} signed by ${o.client}`, title: waits ? "Quote signed, payment processing" : r.amount && r.state === "paid" ? (rest.length ? "Quote signed, first payment received" : "Quote signed and paid") : "Quote signed", preview: `${o.client}, ${o.title}.`, parts: [...(waits ? [{ text: "The client paid from their bank account. The bank usually confirms within 4 business days." }] : []), { facts: [["Client", o.client], ...facts.facts] }], button: { label: "Open quote", href: mine }, attach };
  const paid = r.state === "paid" ? "paid invoice" : "invoice";
  if (r.invoice) attach.push({ file: "invoice", token: r.invoice, name: "invoice.pdf" });
  return {
    subject: waits ? `Payment processing: ${money(r.amount!)} to ${m.agency}` : `${r.amount && r.state === "paid" ? "Payment" : "Agreement"} confirmation from ${m.agency}`,
    title: waits ? "Payment processing" : r.amount && r.state === "paid" ? "Payment confirmed" : "Agreement confirmed",
    preview: `Signed copy of ${o.title}.`,
    parts: [{ text: `Thank you. Your agreement with ${m.agency} is complete. ${waits ? "The bank usually confirms your payment within 4 business days, and a receipt will follow. " : ""}${f.large ? `The signed copy can be downloaded from the quote.${r.invoice ? ` The ${paid} is attached.` : ""}` : r.invoice ? `The signed copy and the ${paid} are attached.` : "The signed copy is attached."}` }, facts],
    button: f.large ? { label: "Open quote", href: link } : r.bill ? { label: "Billing page", href: `${base}/b/${r.bill}` } : r.sale ? { label: "Payment plan", href: `${base}/p/${r.sale}` } : { label: "Open quote", href: link },
    attach,
  };
}

/** To a client who already pays the agency somewhere else: please confirm it, or add the payment method that's still missing. */
function moveLetter(m: Mail, o: LiveQuote, move: Move, link: string): Letter {
  const total = formatMoney(box(o.lines, "month", o.tax_bp).total, o.currency);
  const facts = { facts: some([["Services", o.title], ["Monthly price", total], ["Next payment", day(move.on)], ["Current payment", move.stop === "agency" ? `${m.agency} will end it` : "Please cancel it"]]) };
  const signed = m.kind === "quote_unpaid";
  const again = m.kind === "quote_reminder";
  return {
    subject: signed ? `Payment method required: your monthly payment to ${m.agency}` : `${again ? "Reminder: " : o.version > 1 ? "Updated: " : ""}${again || o.version > 1 ? "your" : "Your"} monthly payment to ${m.agency}`,
    title: signed ? "Payment method required" : again ? "Confirmation pending" : "Your monthly payment",
    preview: `${total} a month, next payment on ${day(move.on)}.`,
    parts: [{ text: signed ? `Thank you for confirming your services with ${m.agency}. The payment method is still missing. Nothing is charged before ${day(move.on)}.` : `You already pay ${m.agency} ${total} a month. Payments are moving to a new system, and your services and price stay the same. Please confirm them and add a payment method. Nothing is charged before ${day(move.on)}.` }, facts],
    button: { label: signed ? "Add payment method" : "Confirm and add payment method", href: link },
  };
}
/** Confirmed, with a payment method: to the client, and to the agency. */
function movedLetter(m: Mail, o: LiveQuote, move: Move, r: NonNullable<LiveQuote["receipt"]>, at: { link: string; mine: string; base: string; large?: boolean }): Letter {
  const facts = some([["Services", o.title], ["Monthly payment", r.monthly ? formatMoney(r.monthly, o.currency) : null], ["First payment", r.next_on ? day(r.next_on) : null], method(r), ["Confirmed by", o.signed_by]]);
  const attach: Attach[] = at.large ? [] : [{ file: "quote", name: `services-${o.number}.pdf` }];
  if (m.kind === "team_paid")
    return { subject: `Confirmed by ${o.client}`, title: "Client confirmed", preview: `${o.client}, first payment on ${day(move.on)}.`, parts: [{ text: move.stop === "agency" ? `The payment method is saved. Please end the old payment before ${day(move.on)}.` : `The payment method is saved. ${o.client} was asked to cancel the old payment before ${day(move.on)}.` }, { facts: [["Client", o.client], ...facts] }], button: { label: "Open client", href: at.mine }, attach };
  return {
    subject: `Confirmation from ${m.agency}`,
    title: "Payment method saved",
    preview: `First payment on ${day(move.on)}.`,
    parts: [{ text: `Thank you. Your monthly payment to ${m.agency} is set up.${move.stop === "client" ? ` Please cancel your current payment before ${day(move.on)}.` : ""}` }, { facts }],
    button: r.bill ? { label: "Billing page", href: `${at.base}/b/${r.bill}` } : { label: "Open page", href: at.link },
    attach,
  };
}

/** What comes back, one line each. */
const payRows = (list: Repeat[], money: (n: number) => string) => list.map((r): [string, string] => [`${EVERY_LABEL[r.every]} payment`, money(r.amount)]);
const sums = (list: Repeat[], money: (n: number) => string) => sumWords(list.map((r) => ({ every: r.every, total: r.amount })), money);

/** Who signed: one person, or both. */
const signers = (o: Pick<LiveQuote, "signed_by" | "second">): [string, string | null][] => (o.second?.name ? [["First signature", o.signed_by], ["Second signature", o.second.name]] : [["Signed by", o.signed_by]]);
/** Said to someone whose signature on the last version was taken back by this one. */
const replaced = (noun: Doc["noun"], was: LiveQuote["replaced"]): Part[] => (was ? [{ text: `This version replaces the ${noun} that ${was.name} signed on ${day(was.at)}. That signature no longer counts, so this one needs a new signature.` }] : []);

type Doc = { noun: "quote" | "contract"; name: string; /** They have opened it before. */ opened?: boolean };

/** To the second person: the first one signed, so it's their turn. */
function secondLetter(m: Mail, d: Doc & { by: string; client: string; until: string; facts: Part; button: Letter["button"] }): Letter {
  const again = m.kind.endsWith("_reminder");
  const last = m.data.why === "expiring";
  return {
    subject: last ? `Signature required by tomorrow: ${d.name}` : `${again ? "Reminder: second" : "Second"} signature required: ${d.name}`,
    title: last ? "Signature required by tomorrow" : "Second signature required",
    preview: `Signed by ${d.by}, open until ${day(d.until)}.`,
    parts: [{ text: `${d.by} signed the ${d.noun} from ${m.agency} for ${d.client}. ${again && d.opened === false ? "It hasn't been opened from your link yet. " : ""}Your signature completes it, and it can be added online.` }, d.facts],
    button: d.button,
  };
}

/** Everyone's signature is in: their own copy. */
const copyLetter = (m: Mail, d: Doc & { facts: Part; link: string; large?: boolean; attach: Attach }): Letter => ({
  subject: `Signed copy: ${d.name}`,
  title: "Signature complete",
  preview: `Signed copy of ${d.name}.`,
  parts: [{ text: `Thank you. The ${d.noun} from ${m.agency} is signed. ${d.large ? `The signed copy can be downloaded from the ${d.noun}.` : "The signed copy is attached."}` }, d.facts],
  button: { label: `Open ${d.noun}`, href: d.link },
  attach: d.large ? [] : [d.attach],
});

/** A contract without a quote. */
function agreementLetter(m: Mail, a: NonNullable<Mail["agreement"]>, f: Facts, base: string): Letter | null {
  const mine = `${base}/contracts/sign/${a.id}`;
  if (m.kind === "team_refused") {
    const d = m.data as { reason?: string | null; by?: string | null };
    return { subject: `Contract declined by ${m.client}`, title: "Contract declined", preview: d.reason ?? a.name, parts: [{ facts: some([["Client", m.client], ["Contract", a.name], ["Declined by", d.by], ["Decline reason", d.reason ?? "Not provided"]]) }], button: { label: "Review contract", href: mine } };
  }
  const o = f.agreement;
  if (!o || !("contract" in o) || o.version !== m.data.version) return null;
  const link = `${base}/s/${a.token}`;
  const attach: Attach = { file: "agreement", name: "signed-contract.pdf" };
  if (m.kind === "agreement" || m.kind === "agreement_reminder") {
    if (o.state !== "open" || o.turn !== o.as) return null;
    const facts = { facts: some([["Contract", o.name], ["Expiry date", day(o.expires_on)]]) };
    const button = { label: "Review contract", href: link };
    if (o.as === "second") return secondLetter(m, { noun: "contract", name: o.name, by: o.signed_by!, client: o.client, until: o.expires_on, opened: o.opened, facts, button });
    const preview = `${o.name}, open until ${day(o.expires_on)}.`;
    if (m.kind === "agreement_reminder") {
      const last = m.data.why === "expiring";
      return { subject: last ? `Contract expiring tomorrow: ${o.name}` : `Reminder: contract from ${m.agency}`, title: last ? "Contract expiring tomorrow" : "Contract reminder", preview, parts: [{ text: last ? `The contract from ${m.agency} for ${o.client} expires tomorrow. It can be reviewed and signed online until the end of the day.` : `The contract from ${m.agency} for ${o.client} is awaiting your signature. It can be signed online.` }, facts], button };
    }
    const again = o.version > 1;
    return { subject: `${again ? "Updated contract" : "Contract"} from ${m.agency}: ${o.name}`, title: again ? "Updated contract" : `Contract from ${m.agency}`, preview, parts: [{ text: `${m.agency} has prepared ${again ? "an updated contract" : "a contract"} for ${o.client}. It can be reviewed and signed online.` }, ...replaced("contract", o.replaced), facts], button };
  }
  if (o.state !== "signed") return null;
  const facts = { facts: some([["Client", m.kind === "team_agreement" && o.client], ["Contract", o.name], ...signers(o)]) };
  if (m.kind === "team_agreement") return { subject: `Contract signed by ${o.client}: ${o.name}`, title: "Contract signed", preview: `${o.client}, ${o.name}.`, parts: [facts], button: { label: "Open contract", href: mine }, attach: f.large ? [] : [attach] };
  return copyLetter(m, { noun: "contract", name: o.name, facts, link, large: f.large, attach });
}

function formLetter(m: Mail, o: FormFacts | null, base: string): Letter | null {
  if (m.kind === "form_thanks") {
    const form = m.data.form as string;
    return { subject: `${form}: answers received`, title: "Answers received", preview: `${m.agency} has your answers.`, parts: [{ text: `Thank you. ${m.agency} received your answers and will contact you about the next steps. A reply to this email reaches them directly.` }, { facts: [["Form", form]] }] };
  }
  if (!o) return null;
  if (m.kind === "team_form") {
    const who = m.client ?? o.company ?? o.name ?? o.email ?? "Unknown sender";
    // The first answers, short enough to read on a phone. The rest are behind the button.
    const line = (v: string | string[], type: string) => { const s = type === "file" ? `${(v as string[]).length} ${(v as string[]).length === 1 ? "file" : "files"}` : Array.isArray(v) ? v.join(", ") : v; return s.length > 300 ? `${s.slice(0, 299)}…` : s; };
    return {
      subject: `${o.form}: ${who}`,
      title: "New submission",
      preview: `${o.form}, ${who}.`,
      parts: [{ facts: [["Form", o.form], ...(o.answers ?? []).slice(0, 12).map((a): [string, string] => [a.label, line(a.value, a.type)]), ...(o.kind === "lead" ? [["Source", sourceWords(o.source ?? {})] as [string, string]] : [])] }],
      button: { label: "Open submission", href: `${base}/forms/submissions?open=${o.id}` },
    };
  }
  const again = m.kind === "form_reminder";
  return {
    subject: again ? `Reminder: ${o.form} from ${m.agency}` : `${o.form} from ${m.agency}`,
    title: again ? `${o.form} reminder` : o.form,
    preview: again && o.started ? "Your answers so far are saved." : `Requested by ${m.agency}.`,
    parts: [{ text: again ? `${m.agency} is waiting for your answers. ${o.started ? "Your progress is saved, so you can continue at any time." : "The form can be completed online, and progress is saved."}` : o.intro?.trim() || `${m.agency} requests a few details. The form can be completed online, and progress is saved.` }],
    button: { label: again && o.started ? "Continue form" : "Open form", href: `${base}/r/${o.token}` },
  };
}

const accountText = (agency: string) => `${agency} now receives payments through a new Stripe account, and saved payment methods can't be moved to it. Please add your card or bank account again on the secure payment page.`;

/** Money an agency gave back. */
function refundLetter(m: Mail, base: string): Letter {
  const d = m.data as { amount: number; currency: string; paid: number; back: number; method: { kind: "card" | "bank"; brand: string; last4: string }; numbers: number[] };
  const money = (n: number) => formatMoney(n, d.currency);
  const page = m.sale ? `${base}/p/${m.sale.token}` : m.bill ? `${base}/b/${m.bill}` : null;
  return {
    subject: `Refund from ${m.agency}: ${money(d.amount)}`,
    title: "Payment refunded",
    preview: `${money(d.amount)} from ${m.agency}.`,
    parts: [{ text: `${m.agency} refunded ${d.back < d.paid ? "part of your payment" : "your payment"}. It usually arrives within 5 to 10 business days.` }, { facts: some([["Refund", money(d.amount)], [d.numbers.length > 1 ? "Invoices" : "Invoice", d.numbers.join(", ")], ["Payment", money(d.paid)], ["Refunded in total", d.back > d.amount && money(d.back)], method(d.method)]) }],
    ...(page ? { button: { label: m.sale ? "Open invoice" : "Billing page", href: page } } : {}),
  };
}

/** An invoice the agency wrote: asking for it, reminding, a receipt, and a charge that failed. */
function saleLetter(m: Mail, w: NonNullable<Mail["sale"]>, f: Facts, base: string): Letter | null {
  const s = f.sale;
  if (!s) return null;
  const d = m.data as { amount?: number; currency?: string; next?: string | null; card?: boolean | { kind: "card" | "bank"; brand: string; last4: string }; kind?: "card" | "bank" | null; expected?: string };
  const money = (n: number) => formatMoney(n, s.currency);
  const [page, mine] = [`${base}/p/${w.token}`, `${base}/invoices/${w.id}`];
  const what = s.lines.map((l) => l.name).join(", ");
  const { later, plan } = s.terms;
  // What comes after this: the repeat, or the payments of the plan that are still to come.
  const next = plan.find((p) => p.on) ?? plan[0];
  const rest: [string, string][] = later ? [[`${REPEATS[later.every].label} payment`, `${money(later.amount)} from ${day(later.on)}`]] : m.kind === "invoice" ? plan.map((p) => [p.name, `${money(p.amount)}, ${p.on ? day(p.on) : "on completion of the work"}`]) : next ? [["Next payment", `${next.name}, ${money(next.amount)}, ${next.on ? day(next.on) : "on completion of the work"}`]] : [];

  if (m.kind === "receipt" || m.kind === "processing" || m.kind === "team_invoice") {
    const waits = m.kind === "processing";
    const paid = f.invoices ?? [];
    const names = [...new Set(paid.map((i) => i.number))].join(", ");
    const amount = formatMoney(d.amount!, d.currency!);
    const facts = some([["Client", m.kind === "team_invoice" && m.client], ["Payment", amount], [names.includes(",") ? "Invoices" : "Invoice", names], ["Services", what], method(typeof d.card === "object" ? d.card : null), ["Expected confirmation", waits && d.expected ? day(d.expected) : null], ...rest]);
    if (m.kind === "team_invoice") return { subject: `Invoice ${names} paid by ${m.client}`, title: "Payment received", preview: `${amount}, ${what}.`, parts: [{ facts }], button: { label: "Open invoice", href: mine } };
    return {
      subject: waits ? `Payment processing: ${amount} to ${m.agency}` : `Receipt from ${m.agency}: invoice ${names}`,
      title: waits ? "Payment processing" : "Payment received",
      preview: `${amount}, invoice ${names}.`,
      parts: [{ text: waits ? `Thank you. The bank usually confirms your payment to ${m.agency} within 4 business days, and a receipt will follow.` : `Thank you. ${m.agency} received your payment. ${paid.length > 1 ? "The paid invoices are attached." : "The paid invoice is attached."}` }, { facts }],
      button: { label: "Open invoice", href: page },
      attach: waits ? [] : paid.slice(0, 5).map((i) => ({ file: "invoice", token: i.token, name: `invoice-${i.number}.pdf` })),
    };
  }

  if (m.kind === "invoice_soon" || m.kind === "invoice_moved") {
    const p = plan.find((x) => x.part === m.data.part);
    if (!p?.on) return null;
    const moved = m.kind === "invoice_moved";
    const was = m.data.was as string | undefined;
    const saved = s.card && !s.needs_card && s.terms.ready ? s.card : null;
    return {
      subject: moved ? `New payment date: invoice ${s.number} from ${m.agency}` : `Upcoming payment: ${money(p.amount)} to ${m.agency} on ${day(p.on)}`,
      title: moved ? "New payment date" : "Upcoming payment",
      preview: `${money(p.amount)}, ${day(p.on)}.`,
      parts: [
        { text: moved ? `${m.agency} moved this payment to ${day(p.on)}. The amount is the same.` : saved ? `This payment to ${m.agency} will be charged automatically. No action is needed.` : `This payment to ${m.agency} is due soon. A payment link will follow on the due date.` },
        { facts: some([["Payment", p.name], ["Amount", money(p.amount)], ["Previous date", moved && was ? day(was) : null], [moved ? "New date" : "Payment date", day(p.on)], ["Invoice", String(s.number)], ["Services", what], method(saved)]) },
      ],
      button: { label: "Open invoice", href: page },
    };
  }

  if (m.data.why === "account")
    return s.status !== "sent" || !s.needs_card ? null : {
      subject: `New payment method required by ${m.agency}`,
      title: "New payment method required",
      preview: `Invoice ${s.number} from ${m.agency}.`,
      parts: [{ text: accountText(m.agency) }, { facts: some([["Invoice", String(s.number)], ["Services", what], ["Amount due", s.terms.due > 0 && money(s.terms.due)], ...rest]) }],
      button: { label: "Add payment method", href: page },
    };

  // Everything else asks for money. Paid or cancelled since, there's nothing to ask.
  const due = s.charges.filter((c) => c.status === "due");
  if (m.kind === "invoice_failed" && !due.length && s.failure && plan.length)
    // What was paid early came back from the bank, so the plan goes on as agreed.
    return { subject: `Payment unsuccessful: invoice ${s.number} from ${m.agency}`, title: "Payment unsuccessful", preview: `${s.failure}.`, parts: [{ text: `Your bank did not complete the early payment to ${m.agency}. The payment plan continues as agreed.` }, { facts: some([["Invoice", String(s.number)], ["Reason", s.failure], ...rest]) }], button: { label: "Open invoice", href: page } };
  if (s.status !== "sent" || !due.length) return null;
  const numbers = [...new Set(due.map((c) => c.number))].join(", ");
  const one = due.length === 1 ? due[0]! : null;
  const name = one ? partName(s.plan, one.part) : "Payment";
  const asked = some([["Client", m.kind === "team_invoice_failed" && m.client], [numbers.includes(",") ? "Invoices" : "Invoice", numbers], ["Services", what], [name === "Payment" ? "Amount due" : `${name} due`, money(s.terms.due)]]);
  const on = due[0]!.due_on;

  if (m.kind === "invoice_failed" || m.kind === "team_invoice_failed") {
    if (!s.failure) return null;
    const bank = (d.kind ?? "card") === "bank";
    const back = s.failure.includes("returned");
    const facts = [...asked, ...some([["Reason", s.failure], method(s.card), ["Next attempt", d.next ? day(d.next) : null]])];
    if (m.kind === "team_invoice_failed")
      return { subject: `Payment failed: ${m.client}, invoice ${numbers}`, title: "Payment failed", preview: `${money(s.terms.due)} unpaid.`, parts: [{ text: back ? "The bank returned this payment to the client, so it is unpaid again. This can't be contested. The client was asked to pay again." : "No further attempts are planned. The client was asked for a new payment method." }, { facts }], button: { label: "Open invoice", href: mine } };
    return {
      subject: `Payment unsuccessful: ${money(s.terms.due)} to ${m.agency}`,
      title: "Payment unsuccessful",
      preview: `${s.failure}.`,
      parts: [{ text: `${bank ? `Your bank ${back ? "returned" : "did not complete"} the payment to ${m.agency}` : `Your payment to ${m.agency} was declined`}. ${d.next ? `We will try the same ${bank ? "account" : "card"} again on ${day(d.next)}. Another payment method can be used at any time.` : "It can be paid online with another payment method."}` }, { facts }],
      button: { label: "Pay invoice", href: page },
    };
  }

  const again = m.kind === "invoice_reminder";
  const second = s.plan.length > 0 && due.every((c) => c.part > 1);
  const when: [string, string] = ["Due date", one && on === s.sent_on ? "On receipt" : day(on)];
  return {
    subject: `${again ? "Reminder: invoice" : second ? "Payment due: invoice" : "Invoice"} ${numbers} from ${m.agency}`,
    title: again ? "Invoice reminder" : second ? "Payment due" : `Invoice from ${m.agency}`,
    preview: `${money(s.terms.due)}, ${what}.`,
    parts: [
      { text: again ? `Invoice ${numbers} from ${m.agency} is awaiting payment. It can be paid online.` : second ? `A payment of invoice ${numbers} from ${m.agency} is now due. It can be paid online.` : s.note.trim() || `${m.agency} has sent an invoice to ${s.client}. It can be paid online.` },
      { facts: [...asked, when, ...rest] },
    ],
    button: { label: "Pay invoice", href: page },
  };
}

function billLetter(m: Mail, f: Facts, base: string): Letter | null {
  const d = m.data as { why?: "account" | "late"; lost?: boolean; paused?: boolean; amount?: number; currency?: string; failure?: string; next?: string | null; card?: boolean | { kind: "card" | "bank"; brand: string; last4: string }; kind?: "card" | "bank" | null; expected?: string; change?: string; was?: number; monthly?: number; repeats?: Repeat[]; on?: string; names?: string[] };
  const team = `${base}/clients/${m.company}/billing`;
  if (m.kind === "team_dispute")
    return {
      subject: `Payment disputed by ${m.client}`,
      title: "Payment disputed",
      preview: "Response required in Stripe.",
      parts: [{ text: "The client disputed this payment with their bank. Their billing is paused, and the bank expects a response in Stripe." }, { facts: some([["Client", m.client], ["Payment", formatMoney(d.amount!, d.currency!)], ["Payment date", day(d.on!)]]) }],
      button: { label: "Open Stripe", href: "https://dashboard.stripe.com/disputes" },
    };
  if (m.kind === "team_dispute_end")
    return {
      subject: `Dispute ${d.lost ? "lost" : "won"}: ${m.client}`,
      title: d.lost ? "Dispute lost" : "Dispute won",
      preview: d.lost ? "The bank returned the payment to the client." : "The payment stays with you.",
      parts: [{ text: `${d.lost ? "The bank decided for the client and returned the payment to them." : "The bank decided in your favor, so the payment stays with you."}${d.paused ? " Their billing is still paused. It can be resumed or ended on their billing page." : ""}` }, { facts: some([["Client", m.client], ["Payment", formatMoney(d.amount!, d.currency!)], ["Payment date", day(d.on!)]]) }],
      button: { label: "Client billing", href: team },
    };
  if (m.kind === "team_price_declined") {
    const { reason, items = [], currency } = m.data as { reason?: string | null; items?: { service: string; qty: number; was: number; price: number }[]; currency: string };
    return {
      subject: `Price increase declined by ${m.client}`,
      title: "Price increase declined",
      preview: reason ?? "Current prices stay in place.",
      parts: [{ text: `${m.client} declined the new prices. Current prices stay in place.` }, { facts: some([["Client", m.client], ...items.map((i): [string, string] => [i.service, `${formatMoney(i.was * i.qty, currency)}, new price ${formatMoney(i.price * i.qty, currency)}`]), ["Reason", reason ?? "Not provided"]]) }],
      button: { label: "Client billing", href: team },
    };
  }
  const b = f.bill;
  if (!b) return null;
  const money = (n: number) => formatMoney(n, b.currency);
  const page = `${base}/b/${m.bill}`;
  const active = b.status === "active";
  switch (m.kind) {
    case "processing":
    case "receipt": {
      const waits = m.kind === "processing";
      const from = method(typeof d.card === "object" ? d.card : b.card);
      const paid = f.invoices ?? [];
      const names = paid.map((i) => i.number).join(", ");
      const many = paid.length > 1;
      return {
        subject: `${waits ? `Payment processing: ${formatMoney(d.amount!, d.currency!)} to` : "Receipt from"} ${m.agency}${waits ? "" : ": "}${waits ? "" : `${many ? "invoices" : "invoice"} ${names}`}`,
        title: waits ? "Payment processing" : "Payment received",
        preview: `${formatMoney(d.amount!, d.currency!)}, ${many ? "invoices" : "invoice"} ${names}.`,
        parts: [{ text: waits ? `Thank you. The bank usually confirms your payment to ${m.agency} within 4 business days, and a receipt will follow.` : `Thank you. ${m.agency} received your payment. ${many ? "The paid invoices are attached." : "The paid invoice is attached."}` }, { facts: some([["Payment", formatMoney(d.amount!, d.currency!)], [many ? "Invoices" : "Invoice", names], from, ["Expected confirmation", waits && d.expected ? day(d.expected) : null], ["Next payment", active ? day(b.next_on) : null]]) }],
        button: { label: "Billing page", href: page },
        attach: waits ? [] : paid.slice(0, 5).map((i) => ({ file: "invoice", token: i.token, name: `invoice-${i.number}.pdf` })),
      };
    }
    case "card_failed":
    case "team_card": {
      if (d.why === "account")
        return !b.needs_card || (b.status === "ended" && !b.terms.owed) ? null : {
          subject: `New payment method required by ${m.agency}`,
          title: "New payment method required",
          preview: `For your billing with ${m.agency}.`,
          parts: [{ text: accountText(m.agency) }, { facts: some([["Amount due", b.terms.owed > 0 && money(b.terms.owed)], ["Next payment", active && day(b.next_on)]]) }],
          button: { label: "Add payment method", href: page },
        };
      // Paid since, or paid another way.
      if (!b.failure || !b.terms.owed) return null;
      const bank = (d.kind ?? "card") === "bank";
      const back = b.failure.includes("returned");
      const facts = some([["Client", m.kind === "team_card" && m.client], ["Amount due", money(b.terms.owed)], ["Reason", b.failure], method(b.card), ["Next attempt", d.next ? day(d.next) : null]]);
      if (m.kind === "team_card")
        return { subject: `Payment failed: ${m.client}`, title: "Payment failed", preview: `${money(b.terms.owed)} unpaid.`, parts: [{ text: back ? "The bank returned this payment to the client, so it is unpaid again. This can't be contested. The client was asked for a new payment method." : d.card ? `The ${bank ? "bank account" : "card"} can no longer be used. The client was asked for a new ${bank ? "payment method" : "one"}.` : "All attempts were declined, and no further ones are planned. The client was asked for a new card." }, { facts }], button: { label: "Client billing", href: team } };
      if (d.why === "late")
        return {
          subject: `Reminder: ${money(b.terms.owed)} due to ${m.agency}`,
          title: "Payment reminder",
          preview: `${money(b.terms.owed)} unpaid.`,
          parts: [{ text: `A payment to ${m.agency} is still open. It can be paid online with a card or another payment method.` }, { facts }],
          button: { label: "Pay now", href: page },
        };
      return {
        subject: `Payment unsuccessful: ${money(b.terms.owed)} to ${m.agency}`,
        title: "Payment unsuccessful",
        preview: `${b.failure}. A new ${bank ? "payment method" : "card"} can be added online.`,
        parts: [{ text: bank
          ? `Your bank ${back ? "returned" : "did not complete"} the payment to ${m.agency}${d.next ? `. We will try the same account again on ${day(d.next)}. Another payment method can be used at any time.` : ", and this account will not be charged again. A new payment method is required to pay the amount due."}`
          : d.next ? `Your payment to ${m.agency} was declined. We will try the same card again on ${day(d.next)}. A new card pays the amount immediately.` : `Your payment to ${m.agency} was declined, and this card will not be charged again. A new card is required to pay the amount due.` }, { facts }],
        button: { label: bank ? "Pay another way" : "Update card", href: page },
      };
    }
    case "price_change":
    case "price_reminder": {
      const c = b.change;
      if (!c || c.id !== d.change) return null;
      const [one, ...more] = c.items;
      const again = m.kind === "price_reminder";
      const per = (i: { every?: Every }) => PER[i.every ?? "month"];
      const first = c.repeats.some((r) => r.on === c.on);
      const totals = [...c.repeats.map((r): [string, string] => [`New ${EVERY_LABEL[r.every].toLowerCase()} total`, `${money(r.amount)}${r.on && r.on !== c.on ? ` from ${day(r.on)}` : ""}`]), ["Effective date", first && (active || c.on > b.next_on ? day(c.on) : "With the resumed billing")]] as [string, string | false][];
      return {
        subject: `${again ? "Reminder: price" : "Price"} change from ${m.agency}: approval required`,
        title: "Price change",
        preview: more.length ? `New total: ${sums(c.repeats, money)}.` : `${one!.service}: ${money(one!.price * one!.qty)} ${per(one!)}.`,
        parts: [{ text: `${m.agency} proposes ${more.length ? "new prices. The current prices stay" : "a new price. The current price stays"} in place until you approve${more.length ? "" : " it"}.` }, { facts: more.length
          ? some([...c.items.map((i): [string, string] => [i.service, `${money(i.was * i.qty)} → ${money(i.price * i.qty)} ${per(i)}`]), ...totals])
          : some([["Service", one!.service], ["Current price", `${money(one!.was * one!.qty)} ${per(one!)}`], ["New price", `${money(one!.price * one!.qty)} ${per(one!)}`], ...totals]) }],
        button: { label: "Review change", href: page },
      };
    }
    case "usage_told": {
      const u = m.data as { on: string; amount: number; currency: string; items: { name: string; days: string; note: string; amount: number }[] };
      const sum = formatMoney(u.amount, u.currency);
      return {
        subject: `Upcoming charge from ${m.agency}: ${sum} on ${day(u.on)}`,
        title: "Upcoming charge",
        preview: `${sum} on ${day(u.on)}, above the monthly minimum.`,
        parts: [{ text: `This is the amount above the monthly minimum for services with a variable price. ${active && b.next_on === u.on ? "It is charged together with your monthly payment." : "It is charged to the saved payment method."} No action is required.` },
          { facts: [...u.items.flatMap((i): [string, string][] => [[i.name, i.days], ["Calculation", i.note], ...(u.items.length > 1 ? [["Amount", formatMoney(i.amount, u.currency)] as [string, string]] : [])]), ["Total", sum], ["Charge date", day(u.on)], ...some([method(b.card)])] }],
        button: { label: "Billing page", href: page },
      };
    }
    case "usage_ask": {
      const u = b.asks?.find((x) => x.id === m.data.usage);
      if (!u) return null;
      return {
        subject: `${m.data.again ? "Reminder: approval" : "Approval"} required by ${m.agency}: ${u.name}, ${money(u.amount)}`,
        title: "Approval required",
        preview: `${u.name}: ${money(u.amount)} instead of the agreed maximum of ${money(u.most)}.`,
        parts: [{ text: `${m.agency} asks for your approval to charge more than the agreed maximum. Without it, no more than the maximum is charged.` }, { facts: [["Service", u.name], ["Period", u.days], ["Calculation", u.words], ["Agreed maximum", money(u.most)], ["Already charged", money(u.least)], ["Charge after approval", money(u.total)]] }],
        button: { label: "Review amount", href: page },
      };
    }
    case "team_usage": {
      const u = m.data as { yes: boolean; name: string; days: string; amount: number; currency: string };
      return {
        subject: `${m.client} ${u.yes ? "approved" : "declined"} ${u.yes ? formatMoney(u.amount, u.currency) : "the amount"} for ${u.name}`,
        title: u.yes ? "Amount approved" : "Amount declined",
        preview: u.yes ? "The full amount is charged." : "The agreed maximum is charged instead.",
        parts: [{ text: u.yes ? "The full amount is charged." : "The agreed maximum is charged instead." }, { facts: [["Client", m.client ?? ""], ["Service", u.name], ["Period", u.days], [u.yes ? "Approved amount" : "Agreed maximum", formatMoney(u.amount, u.currency)]] }],
        button: { label: "Client billing", href: team },
      };
    }
    case "yearly_increase": {
      const plain = !d.repeats?.some((r) => r.every !== "month");
      if (b.status === "ended" || b.ending) return null;
      return {
        subject: `Yearly price increase from ${m.agency} on ${day(d.on!)}`,
        title: "Yearly price increase",
        preview: `${plain ? `${money(d.monthly!)} per month` : sums(d.repeats!, money)} from ${day(d.on!)}.`,
        parts: [{ text: `Your agreement with ${m.agency} includes a yearly increase. No action is required.` }, { facts: plain ? [["Current monthly total", money(d.was!)], ["New monthly total", money(d.monthly!)], ["Effective date", day(d.on!)]] : d.repeats!.map((r) => [`New ${EVERY_LABEL[r.every].toLowerCase()} total`, `${money(r.amount)}${r.on ? ` from ${day(r.on)}` : ""}`]) }],
        button: { label: "Billing page", href: page },
      };
    }
    case "price_lower":
      // Raised back again before this went out.
      if (b.monthly >= d.was! || b.status === "ended") return null;
      if (b.repeats.some((r) => r.every !== "month"))
        return {
          subject: `Lower price from ${m.agency}`,
          title: "Lower price",
          preview: `${sums(b.repeats, money)}.`,
          parts: [{ text: `${m.agency} reduced your price. No action is required.` }, { facts: b.repeats.map((r) => [`New ${EVERY_LABEL[r.every].toLowerCase()} total`, `${money(r.amount)}${active && r.on ? `, next payment ${day(r.on)}` : ""}`]) }],
          button: { label: "Billing page", href: page },
        };
      return {
        subject: `Lower monthly total from ${m.agency}`,
        title: "Lower monthly total",
        preview: `${money(b.monthly)} per month.`,
        parts: [{ text: `${m.agency} reduced your monthly total. No action is required.` }, { facts: some([["Previous total", money(d.was!)], ["New total", money(b.monthly)], ["Effective date", active ? day(b.next_on) : "With the resumed billing"]]) }],
        button: { label: "Billing page", href: page },
      };
    case "year_ahead": {
      // Moved, removed or ended since.
      const all = b.repeats.filter((r) => r.on === d.on);
      if (!active || b.ending || !all.some((r) => r.every === "year")) return null;
      return {
        subject: `Yearly payment to ${m.agency}: ${money(d.amount!)} on ${day(d.on!)}`,
        title: "Yearly payment",
        preview: `${money(d.amount!)} on ${day(d.on!)}.`,
        parts: [{ text: `Your yearly payment to ${m.agency} is due soon. It is charged to the saved payment method, and no action is required.` }, { facts: some([[d.names!.length > 1 ? "Services" : "Service", d.names!.join(", ")], ["Amount", money(d.amount!)], ["Payment date", day(d.on!)], ["Total on that date", all.length > 1 && money(all.reduce((n, r) => n + r.amount, 0))], method(b.card)]) }],
        button: { label: "Billing page", href: page },
      };
    }
    case "amount_notice":
      if (!active || b.next_on !== d.on || b.next_amount === d.was) return null;
      return {
        subject: `Upcoming payment to ${m.agency}: ${money(b.next_amount)} on ${day(b.next_on)}`,
        title: "Upcoming payment",
        preview: `${money(b.next_amount)} on ${day(b.next_on)}.`,
        parts: [{ text: `Your next payment to ${m.agency} differs from the previous one. No action is required.` }, { facts: some([["Payment date", day(b.next_on)], ["Amount", money(b.next_amount)], ["Previous amount", money(d.was!)], method(b.card)]) }],
        button: { label: "Billing page", href: page },
      };
  }
  return null;
}

type WeekRow = { name: string; amount: number; currency: string; day?: string; final?: boolean };
/** Monday's summary for the owners: agreements ending, increases waiting for an answer, and payments that failed. */
function weekLetter(m: Mail, base: string): Letter | null {
  const d = m.data as { ending: WeekRow[]; pending: number; failed: WeekRow[]; /** Months of variable prices without a number. */ numbers?: number; /** Increases answered in the last seven days. */ approved?: number; declined?: number };
  const [ending, failed] = [d.ending ?? [], d.failed ?? []];
  if (!ending.length && !failed.length && !d.pending && !d.numbers && !d.approved && !d.declined) return null;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const said = [failed.length && count(failed.length, "failed payment", "failed payments"), ending.length && count(ending.length, "agreement ending", "agreements ending"), d.pending && count(d.pending, "price increase pending", "price increases pending"), d.approved && count(d.approved, "price increase approved", "price increases approved"), d.declined && count(d.declined, "price increase declined", "price increases declined"), d.numbers && count(d.numbers, "amount to enter", "amounts to enter")].filter((x): x is string => Boolean(x)).join(", ");
  const rows = (title: string, list: WeekRow[], say: (r: WeekRow) => string): Part[] =>
    list.length ? [{ text: `${title}: ${list.length}` }, { facts: [...list.slice(0, WEEK_ROWS).map((r): [string, string] => [r.name, say(r)]), ...(list.length > WEEK_ROWS ? [["More on Home", String(list.length - WEEK_ROWS)] as [string, string]] : [])] }] : [];
  return {
    subject: `Weekly summary: ${said}`,
    title: "Weekly summary",
    preview: `${said}.`,
    parts: [
      ...rows("Failed payments", failed, (r) => `${formatMoney(r.amount, r.currency)} unpaid`),
      ...rows("Ending agreements", ending, (r) => `${day(r.day!)}, ${formatMoney(r.amount, r.currency)} per month${r.final ? ", final payment" : ""}`),
      ...(d.pending ? [{ text: `Price increases awaiting approval: ${d.pending}` }] : []),
      ...(d.approved ? [{ text: `Price increases approved in the last week: ${d.approved}` }] : []),
      ...(d.declined ? [{ text: `Price increases declined in the last week: ${d.declined}` }] : []),
      ...(d.numbers ? [{ text: `Variable amounts to enter: ${d.numbers}` }] : []),
    ],
    button: { label: "Open Home", href: `${base}/` },
  };
}
const WEEK_ROWS = 8;

function meetingLetter(m: Mail, w: NonNullable<Mail["meeting"]>, o: OpenMeeting | null, base: string): Letter | null {
  // Moved or cancelled since: a newer email says so.
  if (!o || w.moves !== m.data.moves) return null;
  const [side, what] = m.kind.split("_") as ["meeting" | "team", "booked" | "moved" | "changed" | "cancelled" | "reminder"];
  if (o.state !== (what === "cancelled" ? "cancelled" : "booked")) return null;
  const host = side === "team";
  const tz = host ? (w.host_timezone ?? w.timezone) : w.timezone;
  const link = `${base}/book/m/${w.token}`;
  const where = o.place === "phone" ? `Phone call to ${w.phone}` : o.place === "video" ? (what === "cancelled" ? PLACE.video : o.place_at) : o.place_at || PLACE.address;
  const at = `${shortDay(o.start, tz)} at ${time(o.start, tz)}`;
  const word = { booked: "confirmed", moved: "rescheduled", changed: "updated", cancelled: "cancelled", reminder: "reminder" }[what];
  // Someone else took it over, so it leaves this host's calendar.
  const gone = host && m.data.gone === true;
  const facts: Part = {
    facts: some([
      ["Meeting", o.title],
      ["Client", host && [w.name, m.client !== w.name && m.client].filter(Boolean).join(", ")],
      ["Date", longDay(o.start, tz)],
      ["Time", `${time(o.start, tz)} to ${time(o.end, tz)} (${tz.replaceAll("_", " ")})`],
      ["Previous time", what === "moved" && m.data.was ? `${shortDay(m.data.was as string, tz)} at ${time(m.data.was as string, tz)}` : null],
      ["Location", where],
      ["Email", host && w.email],
      ["Phone", host && o.place !== "phone" && w.phone],
      ["Note", host && w.note],
    ]),
  };
  const sure = calendarEvent(gone ? { ...o, state: "cancelled" } : o, w.token, link);
  // The guest's file is an invitation their calendar takes in by itself, and replaces when a later one comes. The host's
  // names the client, and doesn't carry the client's private link.
  const event: Attach = host
    ? { file: "event", method: "PUBLISH", ics: eventIcs({ ...sure, uid: `host-${sure.uid}`, title: `${o.title} with ${w.name}`, notes: [w.email, w.phone, w.note].filter(Boolean).join("\n") }, m.made, { method: "PUBLISH" }) }
    : { file: "event", method: what === "cancelled" ? "CANCEL" : "REQUEST", ics: eventIcs(sure, m.made, w.host ? { method: what === "cancelled" ? "CANCEL" : "REQUEST", organizer: { name: m.agency, email: w.host }, attendee: { name: w.name, email: w.email } } : { method: "PUBLISH" }) };
  if (gone) return { subject: `Meeting handed over: ${w.name}, ${at}`, title: "Meeting handed over", preview: `${o.title}, ${at}.`, parts: [{ text: `${w.host ?? "Another teammate"} is the host now.` }, facts], button: { label: "Open meetings", href: `${base}/meetings` }, attach: [event] };
  if (host)
    return { subject: `${{ booked: "New meeting", moved: "Meeting rescheduled", changed: m.data.host ? "Meeting assigned to you" : "Meeting updated", cancelled: "Meeting cancelled", reminder: "Meeting reminder" }[what]}: ${w.name}, ${at}`, title: what === "booked" ? "New meeting" : what === "changed" && m.data.host ? "Meeting assigned to you" : `Meeting ${word}`, preview: `${o.title}, ${at}.`, parts: [facts], button: { label: m.company ? "Open client" : "Open meetings", href: m.company ? `${base}/clients/${m.company}` : `${base}/meetings` }, attach: [event] };
  const text = {
    booked: `Your meeting with ${m.agency} is confirmed. It can be rescheduled or cancelled online until it starts.`,
    moved: `Your meeting with ${m.agency} has a new time.`,
    changed: [
      m.data.place ? (o.place === "video" ? `Your meeting with ${m.agency} has a new video link.` : o.place === "phone" ? `Your meeting with ${m.agency} is a phone call to ${w.phone}.` : `Your meeting with ${m.agency} has a new location.`) : "",
      m.data.host ? `${m.data.place ? "It" : `Your meeting with ${m.agency}`} has a new host${w.host ? `: ${w.host}` : ""}.` : "",
      "The time stays the same.",
    ].filter(Boolean).join(" "),
    cancelled: w.by === "client" ? `Your meeting with ${m.agency} is cancelled, as requested.` : `${m.agency} cancelled this meeting.`,
    reminder: `Your meeting with ${m.agency} is coming up. It can be rescheduled or cancelled online until it starts.`,
  }[what];
  return {
    subject: what === "reminder" ? `Reminder: ${o.title} with ${m.agency}, ${at}` : `Meeting ${word}: ${o.title} with ${m.agency}, ${at}`,
    title: `Meeting ${word}`,
    preview: `${o.title}, ${at}.`,
    parts: [{ text }, facts],
    button: what === "cancelled" ? (o.slug ? { label: "New booking", href: `${base}/book/${o.slug}` } : undefined) : { label: "Meeting details", href: link },
    // A reminder is about an event that's already in their calendar.
    attach: what === "reminder" ? [] : [event],
  };
}

// The look -------------------------------------------------------------------------------------------------------------
// Built for email programs: tables, styles on each element, one column, and nothing that needs a script.

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const [INK, BODY, FAINT, LINE, SHELL] = ["#1b1b1b", "#444444", "#767676", "#ebebeb", "#fafafa"];
const p = (html: string, style: string) => `<p style="margin:0;font-family:${FONT};${style}">${html}</p>`;
/** Any address in what someone typed stays plain text: only our own button is a link. */
const typed = (s: string) => esc(s).replace(/\r\n?|\n/g, "<br>");

const isTeam = (m: Mail) => /^(team|account)_|^invite$/.test(m.kind);
const footer = (m: Mail) => (m.kind === "invite" ? `This invitation was sent to ${m.to}. If it is unexpected, no action is required.` : m.kind.startsWith("account_") ? `Sent by Flexmatica to ${m.to}. If you did not request it, no action is required.` : isTeam(m) ? `Sent by Flexmatica to the team of ${m.agency}.` : `${m.reply ? "Replies to this email go to " + m.agency + ". " : ""}Sent by Flexmatica on behalf of ${m.agency}.`);

/** `color` is the agency's main color, for the button in what its clients get. */
export function emailHtml(m: Mail, l: Letter, base: string, color?: string): string {
  const [fill, words] = color && !isTeam(m) ? [color, onColor(color)] : [INK, "#ffffff"];
  const parts = l.parts
    .map((x) =>
      "text" in x
        ? p(typed(x.text), `padding:12px 0 0;font-size:15px;line-height:24px;color:${BODY}`)
        : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0">${x.facts
            .map(([k, v]) => `<tr><td valign="top" style="width:36%;padding:10px 16px 10px 0;border-top:1px solid ${LINE};font-family:${FONT};font-size:14px;line-height:20px;color:${FAINT}">${esc(k)}</td><td valign="top" style="padding:10px 0;border-top:1px solid ${LINE};font-family:${FONT};font-size:14px;line-height:20px;color:${INK};word-break:break-word">${typed(v)}</td></tr>`)
            .join("")}</table>`,
    )
    .join("");
  const button = l.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0"><tr><td bgcolor="${fill}" style="border-radius:8px;background:${fill}"><a href="${esc(l.button.href)}" target="_blank" style="display:inline-block;padding:12px 20px;font-family:${FONT};font-size:14px;line-height:20px;font-weight:600;color:${words};text-decoration:none">${esc(l.button.label)}</a></td></tr></table>`
    : "";
  const src = isTeam(m) ? `${base}/site/mail/logo.png` : m.logo ? `${base}/logo/${m.workspace}?v=${m.logo}` : null, from = isTeam(m) ? "Flexmatica" : m.agency, high = isTeam(m) ? 28 : 32;
  const brand = src ? `<img src="${esc(src)}" alt="${esc(from)}" height="${high}" style="display:block;height:${high}px;width:auto;max-width:200px;border:0;font-family:${FONT};font-size:15px;font-weight:600;color:${INK}">` : p(esc(from), `font-size:15px;line-height:24px;font-weight:600;color:${INK}`);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(l.subject)}</title></head>
<body style="margin:0;padding:0;background:${SHELL}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(l.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${SHELL}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td bgcolor="#ffffff" style="padding:32px;background:#ffffff;border:1px solid ${LINE};border-radius:12px">
${brand}
<h1 style="margin:24px 0 0;font-family:${FONT};font-size:22px;line-height:28px;font-weight:600;color:${INK}">${esc(l.title)}</h1>
${parts}
${button}
</td></tr><tr><td style="padding:20px 8px 0">${p(esc(footer(m)), `font-size:12px;line-height:18px;color:${FAINT}`)}</td></tr></table>
</td></tr></table>
</body></html>`;
}

export function emailText(m: Mail, l: Letter): string {
  const parts = l.parts.map((x) => ("text" in x ? x.text : x.facts.map(([k, v]) => `${k}: ${v}`).join("\n")));
  return `${[l.title, ...parts, ...(l.button ? [`${l.button.label}: ${l.button.href}`] : []), `--\n${footer(m)}`].join("\n\n")}\n`;
}

/** The sender's name in front of our address, with nothing in it that could change the address. */
export const sender = (m: Mail) => (isTeam(m) ? "Flexmatica" : m.agency).replace(/["\\<>]|\p{Cc}/gu, "").trim().slice(0, 100) || "Flexmatica";
/** A subject is one line. */
export const subject = (l: Letter) => l.subject.replace(/\s+/g, " ").trim().slice(0, 200);
