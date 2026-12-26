"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useRef } from "react";
import { askConfirm } from "../Dialogs";
import { Activity as ActivityIcon, Banknote, Briefcase, Building, Calendar, CalendarClock, CheckSquare, Copy, CreditCard, FileIcon, Folder, FormIcon, Globe, Handshake, MoreHorizontal, Plus, Presentation, StickyNote, Trash, User } from "../Icons";
import { DateMenu } from "../CellPicker";
import { toneOfStage } from "../Pipelines";
import { Menu, RelatedList } from "../RecordBits";
import { RecordHead, RecordLayout } from "../RecordLayout";
import { deleteRecords } from "../Records";
import { Badge, Button, Checkbox, CompanyLogo, Empty, ErrorNote, IconButton, Loading, Page, quiet, TabNav, timeAgo, useAddressTab, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { Branded } from "../Branded";
import { SlideView } from "../Slides";
import { Thumb } from "../Thumb";
import { readBrand } from "@/lib/brand";
import { fmtDateTime, fmtDay, fmtMoney } from "@/lib/format";
import type { Slide } from "@/lib/proposal";
import type { StageKind } from "@/lib/pipelines";
import { plainError, withRetry } from "@/lib/retry";
import { formatMoney } from "@/lib/books/money";
import { box, statusOf as quoteStatus, todayIn, type Line, type Saved } from "@/lib/quotes";
import { buildTimeline, type MeetingDates, type QuoteDates } from "@/lib/timeline";
import { REQUEST } from "../forms/Share";
import { BillingTab } from "./ClientBilling";
import { ClientForms, type ClientRequest, type ClientSubmission } from "./ClientForms";
import { ExtraWork } from "./ExtraWork";
import { MethodIcon, PAYMENT, type Payment } from "./payBits";
import { makeQuote, STATUS } from "./quoteBits";
import { RecordSheet } from "./RecordSheet";
import { day, NewRecord, RecordFields, statusOf, STATUSES, useFields } from "./shared";

type Deal = { id: string; name: string; monthly: number | null; amount: number | null; next_step: string | null; created_at: string; pipeline_stages: { key: string; name: string; kind: StageKind; position: number } };
type Note = { id: string; body: string; author_id: string | null; created_at: string };
type Task = { id: string; title: string; due_at: string | null; done_at: string | null };
type ClientQuote = QuoteDates & { title: string; status: Saved; lines: Line[]; tax_bp: number; currency: string; expires_on: string | null; paid_at: string | null };
type ClientPayment = Payment & { invoices: { number: number }[] };
type Client = {
  id: string;
  name: string;
  domain: string | null;
  status: string;
  owner_id: string | null;
  fields: Record<string, unknown> | null;
  created_at: string;
  contacts: { id: string; name: string; email: string | null; title: string | null; created_at: string }[];
  deals: Deal[];
  notes: Note[];
  tasks: Task[];
  quotes: ClientQuote[];
  billing: { status: string; monthly: number; currency: string; failed_on: string | null } | null;
  payments: ClientPayment[];
  meetings: MeetingDates[];
  form_requests: ClientRequest[];
  form_submissions: ClientSubmission[];
};
const TABS = ["activity", "proposals", "quotes", "billing", "forms", "notes", "tasks"] as const;
type Tab = (typeof TABS)[number];
type Save = (run: () => PromiseLike<{ error: { message: string } | null }>) => Promise<boolean>;

/** One client: who they are and their open deal, then what happened, notes and tasks, with their fields on the right. */
export function ClientScreen({ id, asked }: { id: string; asked?: string }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const hidden = useHidden();
  const { team } = useFields("company");
  const [tab, setTab] = useAddressTab<Tab>(`/clients/${id}`, TABS, "activity", asked);
  const [adding, setAdding] = useState<"person" | "deal" | null>(null);
  const [open, setOpen] = useState<{ type: "person" | "deal"; id: string } | null>(null);
  const rec = useLoad(
    async () => {
      const { data, error } = await sb
        .from("companies")
        .select(`id, name, domain, status, owner_id, fields, created_at, contacts(id, name, email, title, created_at), deals(id, name, monthly, amount, next_step, created_at, pipeline_stages(key, name, kind, position)), notes(id, body, author_id, created_at), tasks(id, title, due_at, done_at), quotes(id, number, title, status, lines, tax_bp, currency, expires_on, sent_at, viewed_at, signed_at, declined_at, decline_reason, paid_at), billing(status, monthly, currency, failed_on), payments(${PAYMENT}, invoices(number)), meetings(id, title, name, start_at, end_at, status, no_show, created_at, cancelled_at), form_requests(${REQUEST}, forms(name)), form_submissions(id, form_name, created_at, spam)`)
        .eq("id", id)
        .eq("workspace_id", ws.id)
        .order("created_at", { referencedTable: "contacts" })
        .order("created_at", { referencedTable: "deals", ascending: false })
        .order("created_at", { referencedTable: "notes", ascending: false })
        .order("created_at", { referencedTable: "tasks" })
        .order("start_at", { referencedTable: "meetings" })
        .order("number", { referencedTable: "quotes", ascending: false })
        .order("paid_at", { referencedTable: "payments", ascending: false })
        .maybeSingle();
      if (error) throw new Error(error.message);
      return { client: data as unknown as Client | null };
    },
    `client:${id}`,
    `scr:${ws.id}:client:${id}`,
  );
  const c = rec.data?.client;
  /** Runs a save, tries hiccups again, and shows one line with Retry when it still fails. */
  const save: Save = async (run) => {
    const { error } = await withRetry(run);
    if (error) notify(plainError(error.message, "Couldn't save"), { label: "Retry", run: () => void save(run) });
    else rec.reload();
    return !error;
  };
  const back = { label: "Clients", onClick: () => router.push("/clients") };
  if (!c)
    return (
      <Page icon={<Building size={14} />} title={rec.data ? "Not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <Empty figure="query" title="Client not found" action={<Button onClick={back.onClick}>All clients</Button>} /> : <Loading shape="record" />}
      </Page>
    );

  async function remove() {
    if (c!.quotes.some((q) => q.status === "signed")) return notify("A client with a signed quote can't be deleted");
    if (!(await askConfirm(`Delete “${c!.name}”?`, { body: "Notes, tasks and quotes will also be deleted. People and deals will be kept.", ok: "Delete", danger: true }))) return;
    router.push("/clients");
    deleteLater(`Deleted ${c!.name}`, [id], () => deleteRecords(sb, "company", [id]));
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/clients/${id}`);
      notify("Link copied");
    } catch {
      notify("Couldn't copy the link", { label: "Retry", run: () => void copyLink() });
    }
  }
  const price = (d: Deal) => (d.monthly != null ? `${fmtMoney(d.monthly, ws.currency)}/mo` : d.amount != null ? fmtMoney(d.amount, ws.currency) : null);
  const stageTag = (d: Deal) => <Badge tone={toneOfStage(d.pipeline_stages, d.pipeline_stages.position)}>{d.pipeline_stages.name}</Badge>;
  const nameOf = (who: string | null) => (who === session.user.id ? "You" : (team.find((m) => m.value === who)?.label ?? "Former member"));

  const seen = { ...c, form_submissions: c.form_submissions.filter((f) => !f.spam && !hidden.has(f.id)), forms: { sent: c.form_requests.map((r) => ({ id: r.id, name: r.forms?.name ?? "Form", sent_at: r.sent_at })), submitted: c.form_submissions.filter((f) => !f.spam).map((f) => ({ id: f.id, name: f.form_name, created_at: f.created_at })) }, contacts: c.contacts.filter((p) => !hidden.has(p.id)), deals: c.deals.filter((d) => !hidden.has(d.id)), notes: c.notes.filter((n) => !hidden.has(n.id)), tasks: c.tasks.filter((t) => !hidden.has(t.id)), quotes: c.quotes.filter((q) => !hidden.has(q.id)) };
  const openQuote = (qid: string) => router.push(`/quotes/${qid}`);
  const status = statusOf(c.status);
  const next = c.meetings.find((m) => m.status === "booked" && Date.parse(m.end_at) > now);
  const owner = team.find((m) => m.value === c.owner_id)?.label;
  const facts = [
    c.domain ? (
      <>
        <Globe />
        <a href={`https://${c.domain}`} target="_blank" rel="noreferrer" className="wrap-anywhere hover:text-ink hover:underline">
          {c.domain}
        </a>
      </>
    ) : null,
    c.billing && c.billing.status !== "ended" ? (
      <>
        <Banknote /> <span className="tabular-nums">{formatMoney(c.billing.monthly, c.billing.currency)}/mo</span>
      </>
    ) : null,
    next ? (
      <Link key="next" href="/meetings" className="flex items-center gap-1.5 hover:text-ink hover:underline">
        <CalendarClock /> {next.title}: {fmtDateTime(next.start_at, { weekday: true })}
      </Link>
    ) : null,
    owner ? (
      <>
        <User /> {owner}
      </>
    ) : null,
    <Badge key="status" tone={status.tone}>
      {status.label}
    </Badge>,
    c.billing?.failed_on ? (
      <button key="failed" type="button" onClick={() => setTab("billing")}>
        <Badge tone="red">Payment failed</Badge>
      </button>
    ) : null,
  ];
  return (
    <Page
      back={back}
      icon={<Building size={14} />}
      title={c.name}
      flush
      actions={
        <Menu
          label="More actions"
          icon={<MoreHorizontal size={16} />}
          items={[
            { label: "Copy link", icon: <Copy size={14} />, onClick: () => void copyLink() },
            { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() },
          ]}
        />
      }
    >
      <RecordLayout
        head={<RecordHead visual={<CompanyLogo name={c.name} size={44} />} title={c.name} facts={facts} />}
        tabs={
          <TabNav<Tab>
            look="line"
            label="Client"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "activity", label: "Activity", icon: <ActivityIcon /> },
              { value: "proposals", label: "Proposals", icon: <Presentation /> },
              { value: "quotes", label: "Quotes", icon: <FileIcon />, count: seen.quotes.length || undefined },
              { value: "billing", label: "Billing", icon: <CreditCard /> },
              { value: "forms", label: "Forms", icon: <FormIcon />, count: seen.form_submissions.length || undefined },
              { value: "notes", label: "Notes", icon: <StickyNote />, count: seen.notes.length || undefined },
              { value: "tasks", label: "Tasks", icon: <CheckSquare />, count: seen.tasks.filter((t) => !t.done_at).length || undefined },
            ]}
          />
        }
        rail={
          <RecordFields
            type="company"
            row={c}
            onSaved={rec.reload}
            builtIn={[
              { key: "name", label: "Name", type: "text", value: c.name },
              { key: "status", label: "Status", type: "select", value: c.status, options: STATUSES, readOnly: true },
              { key: "domain", label: "Website", type: "url", value: c.domain },
            ]}
          >
            <RelatedList
              title="People"
              rows={seen.contacts.map((p) => ({ id: p.id, type: "person", name: p.name, sub: [p.title, p.email].filter(Boolean).join(", ") || null }))}
              onOpen={(_, pid) => setOpen({ type: "person", id: pid })}
              add={{ label: "Add person", run: () => setAdding("person") }}
            />
            <RelatedList
              title="Deals"
              rows={seen.deals.map((d) => ({ id: d.id, type: "deal", name: d.name, sub: price(d), tag: stageTag(d) }))}
              onOpen={(_, did) => setOpen({ type: "deal", id: did })}
              add={{ label: "Add deal", run: () => setAdding("deal") }}
            />
          </RecordFields>
        }
      >
        <div key={tab} className="px-5 pt-4 pb-6">
          {tab === "activity" ? <Activity client={seen} price={price} nameOf={nameOf} onNotes={() => setTab("notes")} onTasks={() => setTab("tasks")} onQuote={openQuote} onBilling={() => setTab("billing")} onOpen={(type, rid) => setOpen({ type, id: rid })} /> : null}
          {tab === "proposals" ? <Proposals id={id} /> : null}
          {tab === "quotes" ? <Quotes id={id} quotes={seen.quotes} onOpen={openQuote} pays={Boolean(c.billing && c.billing.status !== "ended")} reload={rec.reload} /> : null}
          {tab === "billing" ? <BillingTab id={id} name={c.name} onChanged={rec.reload} /> : null}
          {tab === "forms" ? <ClientForms client={{ id: c.id, name: c.name }} requests={seen.form_requests} submissions={seen.form_submissions} reload={rec.reload} /> : null}
          {tab === "notes" ? <Notes id={id} notes={seen.notes} save={save} reload={rec.reload} nameOf={nameOf} /> : null}
          {tab === "tasks" ? <Tasks id={id} tasks={seen.tasks} save={save} reload={rec.reload} /> : null}
        </div>
      </RecordLayout>
      {adding ? <NewRecord type={adding} client={{ id: c.id, name: c.name }} onClose={() => setAdding(null)} onMade={() => { setAdding(null); rec.reload(); }} /> : null}
      {open ? <RecordSheet key={open.id} {...open} onClose={() => setOpen(null)} onChanged={rec.reload} /> : null}
    </Page>
  );
}

// A row on the timeline: a round chip on a thin rail, what happened, and when on the right.
const RAIL_ROW = "relative grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 py-2 before:absolute before:inset-y-0 before:left-[13.5px] before:w-px before:bg-line first:before:top-[18px] last:before:bottom-auto last:before:h-[18px]";
const Who = ({ children }: { children: React.ReactNode }) => <span className="font-medium text-ink">{children}</span>;

function RailRow({ icon, chip, at, body, onClick, children }: { icon: React.ReactNode; chip: string; at: string; body?: string | null; onClick?: () => void; children: React.ReactNode }) {
  const words = (
    <>
      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-muted">
        <span className="min-w-0 wrap-anywhere">{children}</span>
        <span className="ml-auto text-[12px] whitespace-nowrap text-faint">{timeAgo(at)}</span>
      </span>
      {body ? <span className="wrap-break-word whitespace-pre-wrap text-body">{body}</span> : null}
    </>
  );
  return (
    <li className={RAIL_ROW}>
      <span className={`relative flex size-7 items-center justify-center rounded-full ${chip}`}>{icon}</span>
      {onClick ? (
        <button type="button" onClick={onClick} className="flex min-w-0 flex-col gap-1 pt-1 text-left">
          {words}
        </button>
      ) : (
        <div className="flex min-w-0 flex-col gap-1 pt-1">{words}</div>
      )}
    </li>
  );
}

function Activity({ client, price, nameOf, onNotes, onTasks, onQuote, onBilling, onOpen }: { client: Client; price: (d: Deal) => string | null; nameOf: (id: string | null) => string; onNotes: () => void; onTasks: () => void; onQuote: (id: string) => void; onBilling: () => void; onOpen: (type: "person" | "deal", id: string) => void }) {
  const lifted = "bg-panel";
  return (
    <div className="flex flex-col gap-3">
      {buildTimeline(client).map((m) => (
        <section key={m.key}>
          <h3 className="label-mono pb-1 pl-10">{m.label}</h3>
          <ol>
            {m.rows.map((r) =>
              r.kind === "note" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} text-yellow`} icon={<StickyNote size={14} />} body={r.item.body} onClick={onNotes}>
                  <Who>{nameOf(r.item.author_id)}</Who> added a note
                </RailRow>
              ) : r.kind === "deal" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} text-violet`} icon={<Handshake size={14} />} body={price(r.item)} onClick={() => onOpen("deal", r.item.id)}>
                  New deal: <Who>{r.item.name}</Who>
                </RailRow>
              ) : r.kind === "person" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} text-sky`} icon={<User size={14} />} onClick={() => onOpen("person", r.item.id)}>
                  <Who>{r.item.name}</Who> added
                </RailRow>
              ) : r.kind === "task" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} text-success`} icon={<CheckSquare size={14} />} onClick={onTasks}>
                  Task completed: <Who>{r.item.title}</Who>
                </RailRow>
              ) : r.kind === "payment" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} ${(r.item.state ?? "paid") === "paid" ? "text-success" : r.item.state === "processing" ? "text-sky" : "text-danger"}`} icon={<MethodIcon kind={r.item.kind} size={14} />} onClick={onBilling}>
                  {r.item.state === "failed" ? "Failed payment" : r.item.state === "returned" ? "Returned payment" : r.item.state === "processing" ? "Processing payment" : "Payment"} of <Who>{formatMoney(r.item.amount, r.item.currency)}</Who>
                  {r.item.invoices.length ? <> for invoice {r.item.invoices.map((i) => i.number).sort((a, b) => a - b).join(", ")}</> : null}
                </RailRow>
              ) : r.kind === "meeting" ? (
                <RailRow
                  key={r.key}
                  at={r.at}
                  chip={`${lifted} ${r.what === "cancelled" || r.item.no_show ? "text-danger" : r.what === "held" ? "text-success" : "text-sky"}`}
                  icon={<Calendar size={14} />}
                  body={r.what === "booked" ? fmtDateTime(r.item.start_at, { weekday: true }) : null}
                >
                  <Who>{r.item.title}</Who> {r.what === "booked" ? "booked by" : r.what === "cancelled" ? "cancelled with" : r.item.no_show ? "no-show by" : "with"} <Who>{r.item.name}</Who>
                </RailRow>
              ) : r.kind === "form" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} ${r.what === "sent" ? "text-sky" : "text-success"}`} icon={<FormIcon size={14} />}>
                  <Who>{r.item.name}</Who> {r.what}
                </RailRow>
              ) : r.kind === "quote" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} ${{ sent: "text-sky", viewed: "text-violet", signed: "text-success", declined: "text-danger" }[r.what]}`} icon={<FileIcon size={14} />} body={r.what === "declined" ? r.item.decline_reason : null} onClick={() => onQuote(r.item.id)}>
                  <Who>Quote {r.item.number}</Who> {r.what}
                </RailRow>
              ) : (
                <RailRow key={r.key} at={r.at} chip="bg-panel text-muted" icon={<Building size={13} />}>
                  <Who>{client.name}</Who> added
                </RailRow>
              ),
            )}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** The client's proposals by their covers, wherever they're filed. */
function Proposals({ id }: { id: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const today = todayIn(ws.timezone);
  type Row = ClientQuote & { proposal: Slide[]; created_at: string; companies: { name: string }; folders: { name: string } | null };
  const list = useLoad(async () => {
    const [q, w] = await Promise.all([
      sb.from("quotes").select("id, number, title, status, lines, tax_bp, currency, expires_on, sent_at, viewed_at, signed_at, declined_at, decline_reason, paid_at, created_at, proposal, companies(name), folders(name)").eq("company_id", id).neq("proposal", "[]").order("number", { ascending: false }),
      sb.from("workspaces").select("logo, brand").eq("id", ws.id).single(),
    ]);
    if (q.error || w.error) throw new Error((q.error ?? w.error)!.message);
    return { rows: q.data as unknown as Row[], logo: w.data.logo as string | null, look: Object.keys((w.data.brand ?? {}) as object).length ? readBrand(w.data.brand) : null };
  }, `client:${id}:proposals`, `scr:${ws.id}:client:${id}:proposals`);
  if (!list.data) return list.error ? <ErrorNote message={list.error} /> : <Loading />;
  const rows = list.data.rows.filter((r) => !hidden.has(r.id));
  const add = <Button variant={rows.length ? "ghost" : "primary"} onClick={() => router.push(`/proposals/new?client=${id}`)}><Plus size={14} /> New proposal</Button>;
  if (!rows.length) return <Empty compact figure="format" title="No proposals yet" action={add} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end">{add}</div>
      <ul className="-mx-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => {
          const s = STATUS[quoteStatus(r, today)];
          return (
            <li key={r.id}>
              <button type="button" onClick={() => router.push(`/quotes/${r.id}?part=proposal`)} className="block w-full rounded-xl p-2 text-left transition-colors duration-[var(--duration-fast)] hover:bg-hover">
                <Branded look={list.data!.look}>
                  <Thumb><SlideView s={r.proposal[0]!} d={{ agency: ws.name, logo: list.data!.logo, client: r.companies.name, title: r.title, date: fmtDay((r.sent_at ?? r.created_at).slice(0, 10), { year: true }), lines: r.lines, taxBp: r.tax_bp, currency: r.currency }} n={1} of={r.proposal.length} /></Thumb>
                </Branded>
                <span className="mt-2.5 flex items-center gap-2">
                  <span className={`min-w-0 flex-1 wrap-anywhere ${r.title ? "font-medium" : "text-faint"}`}>{r.title || "Untitled"}</span>
                  <Badge tone={s.tone}>{s.label === "Signed" ? "Accepted" : s.label}</Badge>
                </span>
                {r.folders ? <span className="mt-0.5 flex items-center gap-1.5 text-muted"><Folder size={13} className="text-faint" /> <span className="min-w-0 wrap-anywhere">{r.folders.name}</span></span> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Quotes({ id, quotes, onOpen, pays, reload }: { id: string; quotes: ClientQuote[]; onOpen: (id: string) => void; pays: boolean; reload: () => void }) {
  const { sb, ws } = useApp();
  const [busy, setBusy] = useState(false);
  const [extra, setExtra] = useState(false);
  const today = todayIn(ws.timezone);
  async function add() {
    if (busy) return;
    setBusy(true);
    const made = await makeQuote(sb, ws, id);
    if (made) onOpen(made);
    else setBusy(false);
  }
  const button = (
    <Button busy={busy} variant={quotes.length ? "ghost" : "primary"} onClick={() => void add()}>
      <Plus size={14} /> New quote
    </Button>
  );
  if (!quotes.length) return <Empty compact figure="loupe" title="No quotes yet" action={button} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        {button}
        {pays ? (
          <Button onClick={() => setExtra(true)}>
            <Briefcase size={14} /> Extra work
          </Button>
        ) : null}
      </div>
      {extra ? <ExtraWork client={id} onClose={() => setExtra(false)} onSent={reload} /> : null}
      <ul className="divide-y divide-line-light">
        {quotes.map((q) => {
          const s = STATUS[quoteStatus(q, today)];
          const [month, once] = [box(q.lines, "month", q.tax_bp).total, box(q.lines, "once", q.tax_bp).total];
          return (
            <li key={q.id}>
              <button type="button" onClick={() => onOpen(q.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-2.5 text-left transition-colors duration-[var(--duration-fast)] hover:bg-hover">
                <FileIcon size={15} className="text-faint" />
                <span className="text-muted tabular-nums">{q.number}</span>
                <span className={`min-w-0 flex-1 wrap-anywhere ${q.title ? "font-medium" : "text-faint"}`}>{q.title || "Untitled"}</span>
                {month ? <span className="tabular-nums">{formatMoney(month, q.currency)}/mo</span> : null}
                {once ? <span className="text-muted tabular-nums">{formatMoney(once, q.currency)} one-time</span> : null}
                <Badge tone={s.tone}>{s.label}</Badge>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const composer = "rounded-lg bg-panel shadow-card focus-within:shadow-focus";

function Notes({ id, notes, save, reload, nameOf }: { id: string; notes: Note[]; save: Save; reload: () => void; nameOf: (id: string | null) => string }) {
  const { sb, ws, session } = useApp();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    // The draft stays until the note is saved, so a failed save keeps it.
    if (await save(() => sb.from("notes").insert({ workspace_id: ws.id, company_id: id, body: text }))) setBody("");
    setBusy(false);
  }
  const remove = (note: string) =>
    deleteLater("Deleted note", [note], async () => {
      const { error } = await sb.from("notes").delete().eq("id", note);
      if (error) throw new Error(error.message);
    }, reload);
  return (
    <div className="space-y-4">
      <div className={composer}>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void add();
          }}
          placeholder="New note"
          aria-label="Note"
          rows={3}
          maxLength={20000}
          className="block w-full resize-none bg-transparent px-3 py-2.5 text-[13px] outline-none placeholder:text-faint"
        />
        <div className="flex justify-end px-2 pb-2">
          <Button busy={busy} disabled={busy || !body.trim()} onClick={() => void add()}>
            <Plus size={14} /> Add note
          </Button>
        </div>
      </div>
      {notes.length ? null : <Empty compact figure="format" title="No notes yet" />}
      {notes.map((n) => (
        <article key={n.id} className="group flex gap-3 border-b border-line-light px-1 pb-3 last:border-0">
          <StickyNote size={15} className="mt-0.5 text-yellow" />
          <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere">{n.body}</p>
          <div className="mt-2 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-faint">
            <span>{timeAgo(n.created_at)}</span>
            <span className="wrap-anywhere">{nameOf(n.author_id)}</span>
            {n.author_id === session.user.id || ws.role !== "member" ? (
              <IconButton label="Delete note" align="end" onClick={() => remove(n.id)} className={`ml-auto size-6 hover:!text-danger ${ON_HOVER}`}>
                <Trash size={13} />
              </IconButton>
            ) : null}
          </div>
          </div>
        </article>
      ))}
    </div>
  );
}
// Shown while the pointer or the keyboard is on the row. Always shown on touch screens, which have no hover.
const ON_HOVER = "opacity-100 [@media(hover:hover)]:opacity-0 group-hover:!opacity-100 focus-visible:!opacity-100";

function Tasks({ id, tasks, save, reload }: { id: string; tasks: Task[]; save: Save; reload: () => void }) {
  const { sb, ws } = useApp();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [picking, setPicking] = useState(false);
  const dueAt = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    if (await save(() => sb.from("tasks").insert({ workspace_id: ws.id, company_id: id, title: title.trim(), due_at: due || null }))) {
      setTitle("");
      setDue("");
    }
    setBusy(false);
  }
  const remove = (task: string) =>
    deleteLater("Deleted task", [task], async () => {
      const { error } = await sb.from("tasks").delete().eq("id", task);
      if (error) throw new Error(error.message);
    }, reload);
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  // Open ones first by due date, the ones without a date after them, then what's done.
  const sorted = [...tasks].sort((a, b) => Number(!!a.done_at) - Number(!!b.done_at) || (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  return (
    <div className="space-y-4">
      <form onSubmit={add} className={composer}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New task" aria-label="Task" maxLength={300} className="block w-full bg-transparent px-3 py-2.5 text-[13px] outline-none placeholder:text-faint" />
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2">
          <button ref={dueAt} type="button" aria-label="Due date" aria-haspopup="dialog" aria-expanded={picking} onClick={() => setPicking(true)} className={`${quiet} flex !w-auto items-center gap-1.5 ${due ? "" : "text-muted"}`}>
            <Calendar size={14} /> {due ? day(due) : "Due date"}
          </button>
          {picking ? (
            <DateMenu
              anchor={dueAt}
              label="Due date"
              value={due || null}
              onPick={(d) => {
                setDue(d?.slice(0, 10) ?? "");
                setPicking(false);
              }}
              onClose={() => setPicking(false)}
              onTab={() => setPicking(false)}
            />
          ) : null}
          <Button type="submit" busy={busy} disabled={busy || !title.trim()}>
            <Plus size={14} /> Add task
          </Button>
        </div>
      </form>
      {sorted.length ? (
        <ul className="divide-y divide-line-light">
          {sorted.map((t) => (
            <li key={t.id} className="group flex items-start gap-2.5 px-1 py-2.5">
              <Checkbox label={`Done: ${t.title}`} checked={!!t.done_at} onChange={() => void save(() => sb.from("tasks").update({ done_at: t.done_at ? null : new Date().toISOString() }).eq("id", t.id))} />
              <span className="min-w-0 flex-1">
                <span className={`block text-[13px] font-medium wrap-anywhere ${t.done_at ? "text-muted line-through" : ""}`}>{t.title}</span>
                {t.due_at ? <span className={`mt-0.5 block text-[12px] ${!t.done_at && t.due_at < today ? "text-danger" : "text-muted"}`}>Due {day(t.due_at)}</span> : null}
              </span>
              <IconButton label="Delete task" align="end" onClick={() => remove(t.id)} className={`-my-0.5 size-6 hover:!text-danger ${ON_HOVER}`}>
                <Trash size={13} />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <Empty compact figure="settle" title="No tasks yet" />
      )}
    </div>
  );
}
