"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Ban, Banknote, Bell, Building, Calculator, CalendarClock, CalendarDays, Check, CheckSquare, CircleAlert, CircleDashed, Clock, CreditCard, ExternalLink, Eye, FileIcon, FormIcon, Home, Hourglass, Inbox, LinkIcon, ListIcon, Package, Pencil, Picture, Plus, Presentation, Receipt, Refresh, Repeat, ScrollText, Send, SlackLogo, Trending, Users, Webhook } from "../Icons";
import { Menu } from "../RecordBits";
import { allRows } from "../Records";
import { Badge, Button, Checkbox, CompanyLogo, Empty, ErrorNote, Loading, must, Page, Section, announceChange, useApp, useLoad, type Tone } from "../ui";
import { may } from "@/lib/roles";
import { useMail } from "../Db";
import { notify } from "../Undo";
import { plainError } from "@/lib/retry";
import { formatMoney } from "@/lib/books/money";
import { NAMES } from "@/lib/composio";
import { fmtTime } from "@/lib/format";
import { PLACE, type Place } from "@/lib/meetings";
import { box, todayIn, type Line, worthOf, sumWords, EVERIES } from "@/lib/quotes";
import { needWords, placeOf, type Kind, type Need } from "@/lib/home";
import { agreementLink, NewContract } from "./Agreement";
import { Join } from "./Meetings";
import { billLink } from "./payBits";
import { attempt, copyLink, makeQuote, NewQuote, quoteLink } from "./quoteBits";
import { makeSale, saleLink } from "./saleBits";
import { RenewDialog } from "./RenewDialog";
import { ServiceForm } from "./SettingsQuotes";
import { day, NewRecord } from "./shared";

type Due = { id: string; title: string; due_at: string; state_id: string | null; projects: { id: string; name: string } | null; companies: { id: string; name: string } | null };
type Sum = { amount: number; clients: number };
type Renewal = { quote: string; number: number; status: string };
type Row = { /** A renewal that's written or sent, and not signed yet. */ renewal?: Renewal | null; id?: string; sale?: string; company: string; name: string; day: string; amount: number; currency: string; final?: boolean };
type Today = { id: string; company: string | null; client: string | null; person: string; title: string; start: string; end: string; place: Place; place_at: string; phone: string | null };
type Loaded = { /** Without the money, for a role that doesn't include all of it. */ limited?: boolean; today: string; monthly: Sum; paid: number; unpaid: Sum; stripe: boolean; start: { logo: boolean; service: boolean; hours: boolean; client: boolean; quote: boolean } | null; processing: Sum; arriving: Row[]; needs: Need[]; meetings: Today[]; ending: Row[]; next: Row[] };

const KINDS: Record<Kind, { label: string; tone: Tone }> = {
  failed: { label: "Payment failed", tone: "red" },
  overdue: { label: "Overdue", tone: "red" },
  dispute: { label: "Payment dispute", tone: "red" },
  held: { label: "On hold", tone: "amber" },
  trouble: { label: "Billing problem", tone: "red" },
  cards: { label: "Payment method required", tone: "amber" },
  paused: { label: "Billing paused", tone: "amber" },
  unpaid: { label: "Payment pending", tone: "amber" },
  declined: { label: "Declined", tone: "red" },
  price_no: { label: "Increase declined", tone: "red" },
  expired: { label: "Expired", tone: "amber" },
  waiting: { label: "Signature pending", tone: "violet" },
  approval: { label: "Price approval pending", tone: "violet" },
  raise: { label: "Price approval pending", tone: "violet" },
  books: { label: "Accounting sync", tone: "amber" },
  move: { label: "Confirmation pending", tone: "violet" },
  old_payment: { label: "Old payment active", tone: "amber" },
  usage: { label: "Amount required", tone: "amber" },
  over: { label: "Amount approval pending", tone: "violet" },
  hook: { label: "Not delivering", tone: "amber" },
  met: { label: "Meeting complete", tone: "green" },
  undelivered: { label: "Email not delivered", tone: "red" },
  mate: { label: "Team email not delivered", tone: "red" },
  lead: { label: "New lead", tone: "sky" },
};
const total = (list: { lines: Line[]; tax_bp: number }[], every: "month" | "once") => list.reduce((n, q) => n + (every === "month" ? worthOf(q.lines, q.tax_bp) : box(q.lines, every, q.tax_bp).total), 0);
/** Late tasks shown at most, and as many of today's. */
const MOST_DUE = 25;
/** Rows shown before "Show all". */
const FEW = 8;
const clients = (n: number) => `${n} ${n === 1 ? "client" : "clients"}`;

/** The first screen: this month's money, what needs someone, and what's coming. A new agency sees its setup first. */
export function HomeScreen() {
  const { sb, ws, session } = useApp();
  const [all, setAll] = useState(false);
  const rec = useLoad(
    async () => {
      const { data, error } = await sb.rpc("home", { p_ws: ws.id });
      if (error) throw new Error(error.message);
      return data as Loaded;
    },
    `home:${ws.id}`,
    `scr:${ws.id}:home`,
  );
  const today = todayIn(ws.timezone);
  // What's due, and what clients could still sign: straight from the tables.
  const more = useLoad(
    async () => {
      // Today's and the late ones are counted apart, so a long list of late ones never pushes out what's due today.
      const due = async (late: boolean) => {
        const of = (what: string) => {
          const all = sb.from("tasks").select(`id, title, due_at, state_id, companies(id, name), ${what}`, { count: "exact" }).eq("workspace_id", ws.id).is("done_at", null);
          return (late ? all.lt("due_at", today) : all.eq("due_at", today)).order("due_at").order("id").limit(MOST_DUE);
        };
        const [own, inProjects] = await Promise.all([of("projects(id, name)").is("project_id", null), of("projects!inner(id, name)").is("projects.archived_at", null).contains("assignees", [session.user.id])]);
        const rows = [...(must(own) as unknown as Due[]), ...(must(inProjects) as unknown as Due[])].sort((a, b) => a.due_at.localeCompare(b.due_at)).slice(0, MOST_DUE);
        return { rows, count: (own.count ?? 0) + (inProjects.count ?? 0) };
      };
      const [late, now, sent] = await Promise.all([
        due(true),
        due(false),
        allRows<{ lines: Line[]; tax_bp: number }>((a, b) => sb.from("quotes").select("lines, tax_bp").eq("workspace_id", ws.id).neq("starts", "day").in("status", ["sent", "viewed"]).eq("currency", ws.currency).or(`expires_on.is.null,expires_on.gte.${today}`).order("id").range(a, b)),
      ]);
      return { tasks: [...late.rows, ...now.rows], count: late.count + now.count, sent: { count: sent.length, month: total(sent, "month"), once: total(sent, "once") } };
    },
    `home:${ws.id}:more:${today}`,
    `scr:${ws.id}:home-due`,
  );
  const [adding, setAdding] = useState<"client" | "quote" | "invoice" | "contract" | null>(null);
  const router = useRouter();
  const h = rec.data;
  if (!h)
    return (
      <Page icon={<Home size={14} />} title="Home">
        {rec.error ? <ErrorNote message={rec.error} /> : <Loading />}
      </Page>
    );
  const money = (n: number) => formatMoney(n, ws.currency);
  // Five figures in a row leave room for a short month only.
  const month = new Intl.DateTimeFormat("en-US", { month: h.processing.amount ? "short" : "long", timeZone: "UTC" }).format(new Date(`${h.today}T00:00:00Z`));
  const sent = more.data?.sent;
  const figures: { icon: React.ReactNode; label: string; value: number | null; sub: string; bad?: boolean }[] = [
    { icon: <Repeat />, label: "Monthly revenue", value: h.monthly.amount, sub: `${clients(h.monthly.clients)}, before tax` },
    { icon: <Banknote />, label: `Received in ${month}`, value: h.paid, sub: "After refunds" },
    // Only there when a bank is working on something.
    ...(h.processing.amount ? [{ icon: <Clock />, label: "Processing", value: h.processing.amount, sub: clients(h.processing.clients) }] : []),
    { icon: <FileIcon />, label: "Pending quotes", value: sent ? sent.month || sent.once : null, sub: sent ? `${sent.count} ${sent.count === 1 ? "quote" : "quotes"}${sent.month ? ", per month" : ""}` : "\u00a0" },
    { icon: <CircleAlert />, label: "Unpaid", value: h.unpaid.amount, sub: clients(h.unpaid.clients), bad: h.unpaid.amount > 0 },
  ];
  // Only what their role lets them make.
  const fresh = ([
            { area: "clients", label: "Client", icon: <Building size={14} />, onClick: () => setAdding("client") },
            { area: "sales", label: "Quote", icon: <FileIcon size={14} />, onClick: () => setAdding("quote") },
            { area: "billing", label: "Invoice", icon: <Receipt size={14} />, onClick: () => setAdding("invoice") },
            { area: "sales", label: "Proposal", icon: <Presentation size={14} />, onClick: () => router.push("/proposals/new") },
            { area: "sales", label: "Contract", icon: <ScrollText size={14} />, onClick: () => setAdding("contract") },
            { area: "clients", label: "Form", icon: <FormIcon size={14} />, onClick: () => router.push("/forms/templates") },
          ] as const).filter((n) => may(ws.can, n.area, true)).map(({ label, icon, onClick }) => ({ label, icon, onClick }));
  const needs = all ? h.needs : h.needs.slice(0, FEW);
  return (
    <Page
      icon={<Home size={14} />}
      title="Home"
      actions={
        fresh.length ? <Menu face label="New" icon={<Plus size={14} />} items={fresh} /> : null
      }
    >
      {adding === "client" ? <NewRecord type="company" onClose={() => setAdding(null)} onMade={(id) => router.push(`/clients/${id}`)} /> : null}
      {adding === "invoice" ? <NewQuote noun="invoice" make={makeSale} onClose={() => setAdding(null)} onMade={(id) => router.push(`/invoices/${id}`)} /> : null}
      {adding === "contract" ? <NewContract onClose={() => setAdding(null)} /> : null}
      {adding === "quote" ? <NewQuote onClose={() => setAdding(null)} onMade={(id) => router.push(`/quotes/${id}`)} /> : null}
      <div className="space-y-10">
        {rec.error ? <ErrorNote message={rec.error} /> : null}
        {h.start ? (
          <Start start={h.start} stripe={h.stripe} reload={rec.reload} />
        ) : (
          <>
            {h.stripe || h.limited ? null : (
              <section role="alert" aria-label="Stripe connection" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-danger-soft px-4 py-3">
                <CircleAlert size={18} className="text-danger" />
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium">Stripe disconnected</p>
                  <p className="text-body">{ws.role === "owner" ? "All payments are stopped until it is reconnected. With the same account, clients keep their saved payment methods." : "All payments are stopped. Only the agency owner can reconnect it."}</p>
                </div>
                {ws.role === "owner" ? <Go href="/settings/payments"><LinkIcon size={14} /> Reconnect</Go> : null}
              </section>
            )}
            {h.limited ? null : <dl aria-label="Revenue" className={`grid grid-cols-2 gap-x-6 gap-y-6 ${figures.length > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4"} lg:gap-x-0 lg:divide-x lg:divide-line`}>
              {figures.map((f) => (
                <div key={f.label} className="flex min-w-0 flex-col lg:px-5 lg:first:pl-0 lg:last:pr-0">
                  <dt className="flex items-start gap-1.5 text-muted [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:text-faint">
                    {f.icon} <span className="min-w-0">{f.label}</span>
                  </dt>
                  <dd className={`mt-1 slab text-[29px] leading-[1.15] max-md:text-[24px] tabular-nums wrap-anywhere ${f.bad ? "text-danger" : ""}`}>{f.value === null ? <span aria-hidden className="bone inline-block h-5 w-24" /> : money(f.value)}</dd>
                  <dd className="text-[12px] text-faint">{f.sub}</dd>
                </div>
              ))}
            </dl>}
          </>
        )}
        {h.meetings.length ? (
          <Section icon={<CalendarDays />} label="Today's meetings" count={h.meetings.length}>
            <ul className="mt-1 divide-y divide-line-light">
              {h.meetings.map((m) => (
                <li key={m.id} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <span className="w-20 font-medium tabular-nums">{fmtTime(m.start)}</span>
                  <span className="min-w-0 flex-1 basis-48">
                    {m.company ? (
                      <Link href={`/clients/${m.company}`} className="font-medium wrap-anywhere hover:underline">
                        {m.person}
                      </Link>
                    ) : (
                      <span className="font-medium wrap-anywhere">{m.person}</span>
                    )}
                    <span className="block wrap-anywhere text-muted">{[m.title, m.place === "address" ? m.place_at : PLACE[m.place], m.client !== m.person ? m.client : null].filter(Boolean).join(", ")}</span>
                  </span>
                  <Join m={m} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {more.data?.tasks.length ? <DueTasks tasks={more.data.tasks} total={more.data.count} today={today} reload={more.reload} /> : null}
        {h.limited && more.data && !more.data.tasks.length && !h.meetings.length ? <Empty figure="settle" title="Nothing due today" /> : null}
        {h.needs.length ? (
          <Section icon={<Inbox />} label="Open items" count={h.needs.length}>
            <ul className="mt-1 divide-y divide-line-light">
              {needs.map((n) => (
                <NeedRow key={`${n.kind}${n.email ?? n.app ?? n.raise ?? n.quote ?? n.sale ?? n.company}${n.day ?? ""}`} n={n} reload={rec.reload} />
              ))}
            </ul>
            {h.needs.length > needs.length ? (
              <Button variant="plain" className="mt-2" onClick={() => setAll(true)}>
                <ListIcon size={14} /> Show all {h.needs.length}
              </Button>
            ) : null}
          </Section>
        ) : h.start || h.limited ? null : (
          <Section icon={<Inbox />} label="Open items">
            <Empty compact figure="settle" title="No open items" />
          </Section>
        )}
        {h.arriving.length ? (
          <Section icon={<Clock />} label="Processing payments" count={h.arriving.length}>
            <Dates rows={h.arriving} />
          </Section>
        ) : null}
        {h.ending.length ? (
          <Section icon={<Hourglass />} label="Ending agreements" count={h.ending.length}>
            <Ending rows={h.ending} />
          </Section>
        ) : null}
        {h.next.length ? (
          <Section icon={<CalendarClock />} label="Upcoming payments">
            <Dates rows={h.next} />
          </Section>
        ) : null}
      </div>
    </Page>
  );
}

function Go({ href, variant, children }: { href: string; variant?: "primary" | "ghost"; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <Button variant={variant} onClick={() => router.push(href)}>
      {children}
    </Button>
  );
}

/** Tasks due today or earlier, for every client. Ticked, one stays in place until the page is opened again. */
function DueTasks({ tasks, total: all, today, reload }: { tasks: Due[]; /** How many there are, also the ones not shown. */ total: number; today: string; reload: () => void }) {
  const { sb } = useApp();
  const [done, setDone] = useState<string[]>([]);
  async function tick(t: Due) {
    const on = !done.includes(t.id);
    setDone(on ? [...done, t.id] : done.filter((x) => x !== t.id));
    if (!(await attempt(() => sb.from("tasks").update(on ? { done_at: new Date().toISOString() } : t.state_id ? { state_id: t.state_id } : { done_at: null }).eq("id", t.id).select("id")))) reload();
  }
  return (
    <Section icon={<CheckSquare />} label="Tasks due" count={all - done.length || undefined}>
      <ul className="mt-1 divide-y divide-line-light">
        {tasks.map((t) => {
          const ticked = done.includes(t.id);
          return (
            <li key={t.id} className="flex min-h-11 items-center gap-3 py-2">
              <Checkbox label={`Done: ${t.title}`} checked={ticked} onChange={() => void tick(t)} />
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-0.5">
                <Link href={`/tasks/${t.id}`} className={`min-w-0 flex-1 basis-48 font-medium wrap-anywhere hover:underline ${ticked ? "text-muted line-through" : ""}`}>{t.title}</Link>
                {t.projects ? <Link href={`/projects/${t.projects.id}`} className="text-muted wrap-anywhere hover:text-ink hover:underline">{t.projects.name}</Link> : null}
                {t.companies ? (
                  <Link href={`/clients/${t.companies.id}/tasks`} className="text-muted wrap-anywhere hover:text-ink hover:underline">
                    {t.companies.name}
                  </Link>
                ) : null}
              </span>
              <span className={`w-24 text-right ${t.due_at < today && !ticked ? "text-danger" : "text-muted"}`}>{t.due_at === today ? "Today" : day(t.due_at)}</span>
            </li>
          );
        })}
      </ul>
      {all > tasks.length ? <Link href="/tasks/all" className="mt-2 inline-block text-muted hover:text-ink hover:underline">{all - tasks.length} more in Tasks</Link> : null}
    </Section>
  );
}

/** Clients with a date and a monthly amount. Each opens that client's billing. */
function Dates({ rows }: { rows: Row[] }) {
  return (
    <ul className="mt-1 divide-y divide-line-light">
      {rows.map((r) => (
        <li key={r.id ?? r.company}>
          <Link href={r.sale ? `/invoices/${r.sale}` : `/clients/${r.company}/billing`} className="-mx-2 flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-2 py-2 transition-colors duration-[var(--duration-fast)] hover:bg-hover">
            <CompanyLogo name={r.name} size={24} />
            <span className="min-w-0 flex-1 basis-24 font-medium wrap-anywhere">{r.name}</span>
            {r.final === undefined ? null : <Badge tone={r.final ? "red" : "gray"}>{r.final ? "Final payment" : "End of minimum term"}</Badge>}
            <span className="ml-auto flex items-center gap-x-4 max-sm:flex-col max-sm:items-end">
              <span className="text-muted">{day(r.day)}</span>
              <span className="min-w-24 text-right tabular-nums">{formatMoney(r.amount, r.currency)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Agreements about to end, each with the button that renews it or opens the renewal that's on its way. */
function Ending({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [renewing, setRenewing] = useState<Row | null>(null);
  return (
    <>
      <ul className="mt-1 divide-y divide-line-light">
        {rows.map((r) => (
          <li key={r.company} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
            <CompanyLogo name={r.name} size={24} />
            <div className="min-w-0 flex-1 basis-48">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Link href={`/clients/${r.company}/billing`} className="min-w-0 font-medium wrap-anywhere hover:underline">
                  {r.name}
                </Link>
                {r.renewal ? <Badge tone={r.renewal.status === "draft" ? "gray" : "sky"}>{r.renewal.status === "draft" ? "Renewal drafted" : r.renewal.status === "signed" ? "Renewal signed" : "Renewal sent"}</Badge> : r.final ? <Badge tone="red">Final payment</Badge> : null}
              </p>
              <p className="mt-0.5 text-muted">{r.final ? "Final payment" : "Minimum term"}{r.final ? " on " : " ends "}{day(r.day)}</p>
            </div>
            <span className="ml-10 flex flex-1 items-center justify-between gap-4 sm:ml-0 sm:flex-none">
              <span className="tabular-nums">{formatMoney(r.amount, r.currency)}/mo</span>
              {r.renewal ? (
                <Button variant="ghost" aria-label={`Open renewal, ${r.name}`} onClick={() => router.push(`/quotes/${r.renewal!.quote}`)}>
                  <FileIcon size={14} /> Open renewal
                </Button>
              ) : (
                <Button variant="ghost" aria-label={`Renew, ${r.name}`} onClick={() => setRenewing(r)}>
                  <Repeat size={14} /> Renew
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {renewing ? <RenewDialog id={renewing.company} name={renewing.name} onClose={() => setRenewing(null)} /> : null}
    </>
  );
}

/** One open item, with the one button that moves it on. */
function NeedRow({ n, reload }: { n: Need; reload: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const canMail = useMail();
  const [busy, setBusy] = useState(false);
  const { label, tone } = KINDS[n.kind];
  const moving = n.kind === "move" || n.kind === "old_payment";
  const usage = n.kind === "usage" || n.kind === "over";
  const some = n.kind === "trouble" || n.kind === "cards";
  const name = some && !n.company ? clients(n.count ?? 0) : usage && !n.company ? clients(n.clients ?? 0) : n.raise || (moving && !n.move) ? `${n.count} clients` : n.app ? NAMES[n.app] : n.name;
  const money = (x: number) => formatMoney(x, n.currency ?? ws.currency);
  const price = n.amount !== undefined ? money(n.amount) : sumWords(EVERIES.flatMap((every) => (n[every] ? [{ every, total: n[every] }] : [])), money);
  const place = placeOf(n);
  const page = () => (n.agreement ? agreementLink : quoteLink)(n.token!);
  async function extend() {
    if (busy) return;
    setBusy(true);
    // Not tried again by itself: every time adds more days.
    const { data: until, error } = await sb.rpc(n.agreement ? "agreement_extend" : "quote_extend", { p_id: n.agreement ?? n.quote });
    setBusy(false);
    if (error) return notify(plainError(error.message, "Couldn't extend it"));
    await copyLink(page(), `Extended until ${day(until as string)}. Link copied`);
    reload();
  }
  async function remind() {
    if (busy) return;
    setBusy(true);
    const ok = await attempt(() => sb.rpc(n.agreement ? "agreement_remind" : n.sale ? "sale_remind" : "quote_remind", { p_id: n.agreement ?? n.sale ?? n.quote }), "Couldn't send the email");
    setBusy(false);
    if (ok) notify(`Email sent to ${ok.data as string}`);
  }
  async function sendAgain() {
    if (busy) return;
    setBusy(true);
    const ok = await attempt(() => sb.rpc("mail_again", { p_id: n.email }), "Couldn't send the email");
    setBusy(false);
    if (!ok) return;
    notify(`Email sent to ${ok.data as string}`);
    reload();
  }
  async function remindAll() {
    if (busy) return;
    setBusy(true);
    const ok = await attempt(() => sb.rpc("price_remind", { p_ws: ws.id }), "Couldn't send the reminders");
    setBusy(false);
    if (ok) notify((ok.data as number) ? `Reminders sent to ${clients(ok.data as number)}` : "Everyone was emailed within the last day");
  }
  async function quote() {
    if (busy) return;
    setBusy(true);
    const id = await makeQuote(sb, ws, n.company);
    if (id) router.push(`/quotes/${id}`);
    else setBusy(false);
  }
  async function noShow() {
    if (busy) return;
    setBusy(true);
    const ok = await attempt(() => sb.rpc("meeting_no_show", { p_id: n.meeting, p_on: true }));
    setBusy(false);
    if (ok) reload();
  }
  const link: [React.ReactNode, string, () => void] = canMail ? [<Bell key="i" size={14} />, "Send reminder", () => void remind()] : [<LinkIcon key="i" size={14} />, "Copy link", () => void copyLink(page())];
  const act: Record<Kind, [React.ReactNode, string, () => void]> = {
    failed: [<LinkIcon key="i" size={14} />, "Copy payment link", () => void copyLink((n.sale ? saleLink : billLink)(n.token!), "Payment link copied")],
    overdue: canMail ? link : [<LinkIcon key="i" size={14} />, "Copy payment link", () => void copyLink(saleLink(n.token!), "Payment link copied")],
    dispute: [<ExternalLink key="i" size={14} />, "Open Stripe", () => void window.open("https://dashboard.stripe.com/disputes", "_blank", "noopener")],
    held: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    unpaid: n.late ? [<Refresh key="i" size={14} />, "Extend", () => void extend()] : link,
    declined: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    price_no: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    expired: [<Refresh key="i" size={14} />, "Extend", () => void extend()],
    waiting: link,
    approval: [<LinkIcon key="i" size={14} />, "Copy link", () => void copyLink(billLink(n.token!))],
    raise: canMail ? [<Bell key="i" size={14} />, "Send reminders", () => void remindAll()] : [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    books: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    move: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    old_payment: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    usage: [<Pencil key="i" size={14} />, "Enter amounts", () => router.push(place)],
    over: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    hook: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    trouble: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    cards: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    paused: [<Eye key="i" size={14} />, "Resume or end", () => router.push(place)],
    undelivered: n.again && canMail ? [<Send key="i" size={14} />, "Send again", () => void sendAgain()] : [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    mate: [<Eye key="i" size={14} />, "Review", () => router.push(place)],
    met: [<Plus key="i" size={14} />, "New quote", () => void quote()],
    lead: [<Plus key="i" size={14} />, "New quote", () => void quote()],
  };
  const [icon, words, run] = act[n.kind];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
      {n.app || n.hook ? <span className="flex size-6 items-center justify-center rounded-sm bg-hover text-muted">{n.app ? <Calculator size={14} /> : n.title === "slack" ? <SlackLogo size={14} /> : <Webhook size={14} />}</span> : n.raise || (moving && !n.move) || (usage && !n.company) ? <span className="flex size-6 items-center justify-center rounded-sm bg-hover text-muted">{moving || usage ? <Users size={14} /> : <Trending size={14} />}</span> : <CompanyLogo name={n.name} size={24} />}
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={place} className="min-w-0 font-medium wrap-anywhere hover:underline">
            {name}
          </Link>
          <Badge tone={tone}>{label}</Badge>
        </p>
        <p className="mt-0.5 wrap-anywhere text-muted">{needWords(n, (d) => day(d)!)}</p>
      </div>
      <span className="ml-10 flex flex-1 items-center justify-between gap-4 sm:ml-0 sm:flex-none">
        {price ? <span className="tabular-nums">{price}</span> : null}
        {n.kind === "met" ? (
          <Button variant="plain" className="ml-auto" disabled={busy} aria-label={`No-show, ${n.name}`} onClick={() => void noShow()}>
            <Ban size={14} /> No-show
          </Button>
        ) : null}
        <Button variant="ghost" busy={busy} aria-label={`${words}, ${name}`} onClick={run}>
          {busy ? null : icon} {words}
        </Button>
      </span>
    </li>
  );
}

/** What a new agency sets up before its first payment. It goes away by itself after that. */
function Start({ start, stripe, reload }: { start: NonNullable<Loaded["start"]>; stripe: boolean; reload: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [open, setOpen] = useState<"service" | "client" | "quote" | null>(null);
  const admin = ws.role !== "member";
  async function guide() {
    if (await attempt(() => sb.from("workspaces").update({ setup: { step: "role", services: [] } }).eq("id", ws.id).select("id"), "Couldn't open it")) announceChange();
  }
  const steps: { done: boolean; icon: React.ReactNode; label: string; can: boolean; button: string; run: () => void }[] = [
    { done: stripe, icon: <CreditCard />, label: "Stripe account", can: ws.role === "owner", button: "Connect", run: () => router.push("/settings/payments") },
    { done: start.logo, icon: <Picture />, label: "Agency brand", can: admin, button: "Set up", run: () => router.push("/settings/brand") },
    { done: start.service, icon: <Package />, label: "First service", can: admin, button: "Add", run: () => setOpen("service") },
    { done: start.hours, icon: <Clock />, label: "Meeting availability", can: true, button: "Set", run: () => router.push("/meetings/availability") },
    { done: start.client, icon: <Building />, label: "First client", can: true, button: "Add", run: () => setOpen("client") },
    { done: start.quote, icon: <FileIcon />, label: "First quote sent", can: true, button: "New quote", run: () => setOpen("quote") },
  ];
  const next = steps.find((s) => !s.done && s.can);
  const close = () => setOpen(null);
  const added = () => {
    close();
    reload();
  };
  return (
    <Section icon={<ListIcon />} label="Setup" actions={<>{ws.role === "owner" ? <Button variant="ghost" onClick={() => void guide()}>Setup guide <ArrowRight size={14} /></Button> : null}<span className="text-muted tabular-nums">{steps.filter((s) => s.done).length} of {steps.length}</span></>}>
      <ol className="mt-1 divide-y divide-line-light">
        {steps.map((s) => (
          <li key={s.label} className="flex min-h-12 items-center gap-3 py-2">
            {s.done ? (
              <span className="flex size-5 items-center justify-center rounded-full bg-success-soft text-success">
                <Check size={12} />
              </span>
            ) : (
              <CircleDashed size={20} className="text-faint" />
            )}
            <span className={`flex min-w-0 flex-1 items-center gap-2 [&_svg]:size-4 [&_svg]:text-faint ${s.done ? "text-muted" : "font-medium"}`}>
              {s.icon} {s.label}
              {s.done ? <span className="sr-only">, complete</span> : null}
            </span>
            {s.done || !s.can ? null : (
              <Button variant={s === next ? "primary" : "ghost"} onClick={s.run}>
                {s.button}
              </Button>
            )}
          </li>
        ))}
      </ol>
      {open === "service" ? <ServiceForm of={null} onClose={close} onSaved={added} /> : null}
      {open === "client" ? <NewRecord type="company" onClose={close} onMade={added} /> : null}
      {open === "quote" ? <NewQuote onClose={close} onMade={(id) => router.push(`/quotes/${id}`)} /> : null}
    </Section>
  );
}
