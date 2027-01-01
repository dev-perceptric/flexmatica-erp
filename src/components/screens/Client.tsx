"use client";

import Link from "next/link";
import { useRecent } from "../openTask";
import { useRouter } from "next/navigation";
import { useState, useRef } from "react";
import { askConfirm } from "../Dialogs";
import { Archive, Undo, Receipt, Activity as ActivityIcon, Banknote, Briefcase, Building, Calendar, CalendarClock, CheckSquare, CircleDashed, Copy, CreditCard, FileIcon, Folder, FormIcon, Globe, Handshake, Hash, Kanban, MoreHorizontal, Plus, Presentation, Repeat, StickyNote, Trash, User, ScrollText } from "../Icons";
import { DateMenu } from "../CellPicker";
import { toneOfStage } from "../Pipelines";
import { Menu, RelatedList } from "../RecordBits";
import { RecordHead, RecordLayout } from "../RecordLayout";
import { deleteRecords } from "../Records";
import { Badge, Button, Checkbox, Empty, ErrorNote, HeaderAction, IconButton, Loading, Page, quiet, TabNav, timeAgo, useAddressTab, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { Sheet } from "../Sheet";
import { fmtDateTime, fmtMoney } from "@/lib/format";
import type { Slide } from "@/lib/proposal";
import type { StageKind } from "@/lib/pipelines";
import { plainError, withRetry } from "@/lib/retry";
import { formatMoney } from "@/lib/books/money";
import { box, statusOf as quoteStatus, todayIn, type Line, type Saved, worthOf } from "@/lib/quotes";
import { cleanSite, siteLink } from "@/lib/site";
import { buildTimeline, type MeetingDates, type QuoteDates, type ContractDates, type SaleDates } from "@/lib/timeline";
import { REQUEST } from "../forms/Share";
import { agreementStatus, NewContract } from "./Agreement";
import { BillingTab } from "./ClientBilling";
import { ClientForms, type ClientRequest, type ClientSubmission } from "./ClientForms";
import { ClientProjects } from "./ClientProjects";
import { ExtraWork } from "./ExtraWork";
import { MethodIcon, PAYMENT, type Payment } from "./payBits";
import { makeQuote, STATUS } from "./quoteBits";
import { makeSale } from "./saleBits";
import { RecordSheet } from "./RecordSheet";
import { TaskSheet } from "./TaskSheet";
import { blank, day, NewRecord, RecordFields, statusOf, STATUSES, useClientCare, useFields } from "./shared";

type Deal = { id: string; name: string; monthly: number | null; amount: number | null; next_step: string | null; created_at: string; pipeline_stages: { key: string; name: string; kind: StageKind; position: number } };
type Note = { id: string; body: string; author_id: string | null; created_at: string };
type Task = { id: string; title: string; due_at: string | null; done_at: string | null };
type ClientQuote = QuoteDates & { title: string; status: Saved; lines: Line[]; tax_bp: number; currency: string; expires_on: string | null; paid_at: string | null; withdrawn_at: string | null };
type ClientContract = ContractDates & { status: Saved; expires_on: string | null; half: string | null; created_at: string };
type ClientPayment = Payment & { invoices: { number: number }[] };
type Client = {
  id: string;
  name: string;
  domain: string | null;
  status: string;
  owner_id: string | null;
  bill_name: string | null;
  bill_address: string | null;
  bill_tax: string | null;
  fields: Record<string, unknown> | null;
  created_at: string;
  archived_at: string | null;
  contacts: { id: string; name: string; email: string | null; title: string | null; created_at: string }[];
  deals: Deal[];
  notes: Note[];
  tasks: Task[];
  quotes: ClientQuote[];
  billing: { status: string; monthly: number; net: number | null; currency: string; failed_on: string | null } | null;
  payments: ClientPayment[];
  sales: SaleDates[];
  agreements: ClientContract[];
  meetings: MeetingDates[];
  form_requests: ClientRequest[];
  form_submissions: ClientSubmission[];
};
const TABS = ["activity", "proposals", "quotes", "contracts", "billing", "forms", "notes", "projects", "tasks"] as const;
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
  const [adding, setAdding] = useState<"person" | "deal" | "contract" | null>(null);
  const [open, setOpen] = useState<{ type: "person" | "deal"; id: string } | null>(null);
  const [making, setMaking] = useState(false);
  useRecent("client", id);
  const rec = useLoad(
    async () => {
      const { data, error } = await sb
        .from("companies")
        .select(`id, name, domain, status, owner_id, bill_name, bill_address, bill_tax, fields, created_at, archived_at, contacts(id, name, email, title, created_at), deals(id, name, monthly, amount, next_step, created_at, pipeline_stages(key, name, kind, position)), notes(id, body, author_id, created_at), tasks(id, title, due_at, done_at), quotes(id, number, title, starts, status, lines, tax_bp, currency, expires_on, sent_at, viewed_at, signed_at, declined_at, decline_reason, withdrawn_at, paid_at), billing(status, monthly, net, currency, failed_on), payments(${PAYMENT}, invoices(number)), sales(id, number, sent_at, viewed_at), agreements(id, name, status, expires_on, created_at, sent_at, viewed_at, signed_at, declined_at, decline_reason, half:sign1->>at), meetings(id, title, name, start_at, end_at, status, no_show, created_at, cancelled_at), form_requests(${REQUEST}, forms(name)), form_submissions(id, form_name, created_at, spam)`)
        .eq("id", id)
        .eq("workspace_id", ws.id)
        .order("created_at", { referencedTable: "contacts" })
        .order("created_at", { referencedTable: "deals", ascending: false })
        .order("created_at", { referencedTable: "notes", ascending: false })
        .order("created_at", { referencedTable: "tasks" })
        .order("start_at", { referencedTable: "meetings" })
        .order("number", { referencedTable: "quotes", ascending: false })
        .order("created_at", { referencedTable: "agreements", ascending: false })
        .order("paid_at", { referencedTable: "payments", ascending: false })
        .maybeSingle();
      if (error) throw new Error(error.message);
      return { client: data as unknown as Client | null };
    },
    `client:${id}`,
    `scr:${ws.id}:client:${id}`,
  );
  const care = useClientCare(rec.reload);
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
    const stays = c!.quotes.some((q) => q.status === "signed") || c!.agreements.some((a) => a.status === "signed") || c!.sales.some((s) => s.number);
    if (!stays && !(await askConfirm(`Delete “${c!.name}”?`, { body: "Notes, tasks, quotes and contracts will also be deleted. People, deals and projects will be kept.", ok: "Delete", danger: true }))) return;
    if (await care.remove([c!])) router.push("/clients");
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
  // The page of a client who was moved in isn't one of their quotes.
  const quotes = seen.quotes.filter((q) => q.starts !== "day");
  const move = seen.quotes.find((q) => q.starts === "day" && !q.paid_at);
  const openQuote = (qid: string) => router.push(seen.quotes.some((q) => q.id === qid && q.starts === "day") ? `/clients/moves/${qid}` : `/quotes/${qid}`);
  async function newQuote() {
    if (making) return;
    setMaking(true);
    const made = await makeQuote(sb, ws, id);
    if (made) openQuote(made);
    else setMaking(false);
  }
  const newInvoice = () => makeSale(sb, ws, id).then((made) => { if (made) router.push(`/invoices/${made}`); });
  const quoteButton = <Button busy={making} onClick={() => void newQuote()}><Plus size={14} /> New quote</Button>;
  const quotesHere = tab === "activity" || tab === "quotes";
  const status = statusOf(c.status);
  const next = c.meetings.find((m) => m.status === "booked" && Date.parse(m.end_at) > now);
  const owner = team.find((m) => m.value === c.owner_id)?.label;
  const facts = [
    c.domain ? (
      <>
        <Globe />
        <a href={siteLink(c.domain)} target="_blank" rel="noreferrer" className="wrap-anywhere hover:text-ink hover:underline">
          {c.domain}
        </a>
      </>
    ) : null,
    c.billing && c.billing.status !== "ended" ? (
      <>
        <Banknote /> <span className="tabular-nums">{formatMoney(c.billing.monthly, c.billing.currency)}/mo{c.billing.net !== null && c.billing.net < c.billing.monthly ? " with tax" : ""}</span>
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
    move && (!c.billing || c.billing.status === "ended") ? (
      <button key="move" type="button" onClick={() => openQuote(move.id)}>
        <Badge tone="violet">Confirmation pending</Badge>
      </button>
    ) : null,
    c.archived_at ? <Badge key="archived">Archived</Badge> : null,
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
        <>
        <Menu
          label="More actions"
          icon={<MoreHorizontal size={16} />}
          items={[
            ...(quotesHere ? [] : [{ label: "New quote", icon: <FileIcon size={14} />, onClick: () => void newQuote() }]),
            ...(tab === "billing" ? [] : [{ label: "New invoice", icon: <Receipt size={14} />, onClick: () => void newInvoice() }]),
            { label: "New contract", icon: <ScrollText size={14} />, onClick: () => setAdding("contract") },
            { label: "Copy link", icon: <Copy size={14} />, onClick: () => void copyLink() },
            c.archived_at ? { label: "Restore", icon: <Undo size={14} />, onClick: () => void care.archive([c], false) } : { label: "Archive", icon: <Archive size={14} />, onClick: () => void care.archive([c]) },
            { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() },
          ]}
        />
        {/* The other tabs bring their own, or have a box to write in. */}
        {tab === "activity" ? quoteButton : tab === "billing" ? <Button onClick={() => void newInvoice()}><Plus size={14} /> New invoice</Button> : null}
        </>
      }
    >
      <RecordLayout
        head={<RecordHead facts={facts} />}
        tabs={
          <TabNav<Tab>
            look="line"
            label="Client"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "activity", label: "Activity", icon: <ActivityIcon /> },
              { value: "proposals", label: "Proposals", icon: <Presentation /> },
              { value: "quotes", label: "Quotes", icon: <FileIcon />, count: quotes.length || undefined },
              { value: "contracts", label: "Contracts", icon: <ScrollText />, count: seen.agreements.length || undefined },
              { value: "billing", label: "Billing", icon: <CreditCard /> },
              { value: "projects", label: "Projects", icon: <Kanban /> },
              { value: "tasks", label: "Tasks", icon: <CheckSquare />, count: seen.tasks.filter((t) => !t.done_at).length || undefined },
              { value: "forms", label: "Forms", icon: <FormIcon />, count: seen.form_submissions.length || undefined },
              { value: "notes", label: "Notes", icon: <StickyNote />, count: seen.notes.length || undefined },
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
              { key: "domain", label: "Website", type: "url", value: c.domain, read: cleanSite },
              { key: "bill_name", label: "Business name", type: "text", value: c.bill_name },
              { key: "bill_address", label: "Address", type: "long_text", value: c.bill_address },
              { key: "bill_tax", label: "Tax number", type: "text", value: c.bill_tax },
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
        <div key={tab} className="px-(--gutter) pt-4 pb-6">
          {tab === "activity" ? <Activity client={seen} price={price} nameOf={nameOf} onNotes={() => setTab("notes")} onTasks={() => setTab("tasks")} onQuote={openQuote} onInvoice={(sid) => router.push(`/invoices/${sid}`)} onContract={(aid) => router.push(`/contracts/sign/${aid}`)} onBilling={() => setTab("billing")} onOpen={(type, rid) => setOpen({ type, id: rid })} /> : null}
          {tab === "proposals" ? <Proposals id={id} /> : null}
          {tab === "quotes" ? <Quotes id={id} main={quoteButton} quotes={quotes} onOpen={openQuote} pays={Boolean(c.billing && c.billing.status !== "ended")} reload={rec.reload} /> : null}
          {tab === "contracts" ? <Contracts client={{ id: c.id, name: c.name }} contracts={seen.agreements} /> : null}
          {tab === "billing" ? <BillingTab id={id} name={c.name} onChanged={rec.reload} /> : null}
          {tab === "forms" ? <ClientForms client={{ id: c.id, name: c.name }} requests={seen.form_requests} submissions={seen.form_submissions} reload={rec.reload} /> : null}
          {tab === "notes" ? <Notes id={id} notes={seen.notes} save={save} reload={rec.reload} nameOf={nameOf} /> : null}
          {tab === "projects" ? <ClientProjects client={{ id: c.id, name: c.name }} /> : null}
          {tab === "tasks" ? <Tasks id={id} tasks={seen.tasks} save={save} reload={rec.reload} /> : null}
        </div>
      </RecordLayout>
      {adding === "contract" ? <NewContract client={{ id: c.id, name: c.name }} onClose={() => setAdding(null)} /> : null}
      {adding && adding !== "contract" ? <NewRecord type={adding} client={{ id: c.id, name: c.name }} onClose={() => setAdding(null)} onMade={() => { setAdding(null); rec.reload(); }} /> : null}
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

/** The same steps for a client who was moved in. */
const MOVED = { sent: "sent for confirmation", viewed: "viewed", signed: "confirmed", declined: "sent back with a change" };
const STEP = { sent: "text-sky", viewed: "text-violet", signed: "text-success", declined: "text-danger" };

function Activity({ client, price, nameOf, onNotes, onTasks, onQuote, onInvoice, onContract, onBilling, onOpen }: { onContract: (id: string) => void; onInvoice: (id: string) => void; client: Client; price: (d: Deal) => string | null; nameOf: (id: string | null) => string; onNotes: () => void; onTasks: () => void; onQuote: (id: string) => void; onBilling: () => void; onOpen: (type: "person" | "deal", id: string) => void }) {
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
              ) : r.kind === "invoice" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} ${r.what === "sent" ? "text-sky" : "text-violet"}`} icon={<Receipt size={14} />} onClick={() => onInvoice(r.item.id)}>
                  <Who>Invoice {r.item.number}</Who> {r.what}
                </RailRow>
              ) : r.kind === "contract" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} ${STEP[r.what]}`} icon={<ScrollText size={14} />} body={r.what === "declined" ? r.item.decline_reason : null} onClick={() => onContract(r.item.id)}>
                  <Who>{r.item.name}</Who> {r.what}
                </RailRow>
              ) : r.kind === "quote" ? (
                <RailRow key={r.key} at={r.at} chip={`${lifted} ${STEP[r.what]}`} icon={<FileIcon size={14} />} body={r.what === "declined" ? r.item.decline_reason : null} onClick={() => onQuote(r.item.id)}>
                  {r.item.starts === "day" ? <><Who>Current services</Who> {MOVED[r.what]}</> : <><Who>Quote {r.item.number}</Who> {r.what}</>}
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

/** The client's proposals, wherever they're filed. */
function Proposals({ id }: { id: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const today = todayIn(ws.timezone);
  type Row = { id: string; title: string; status: Saved; expires_on: string | null; paid_at: string | null; withdrawn_at: string | null; sent_at: string | null; created_at: string; proposal: Slide[]; folders: { name: string } | null };
  const list = useLoad(async () => {
    const { data, error } = await sb.from("quotes").select("id, title, status, expires_on, paid_at, withdrawn_at, sent_at, created_at, proposal, folders(name)").eq("company_id", id).neq("proposal", "[]").order("number", { ascending: false });
    if (error) throw new Error(error.message);
    return data as unknown as Row[];
  }, `client:${id}:proposals`, `scr:${ws.id}:client:${id}:proposals`);
  if (!list.data) return list.error ? <ErrorNote message={list.error} /> : <Loading />;
  const add = () => router.push(`/proposals/new?client=${id}`);
  return (
    <>
    <HeaderAction><Button onClick={add}><Plus size={14} /> New proposal</Button></HeaderAction>
    <Sheet
      label="Proposals"
      cols={[{ label: "Proposal", icon: <Presentation /> }, { label: "Status", icon: <CircleDashed /> }, { label: "Folder", icon: <Folder /> }, { label: "Slides", icon: <Hash />, right: true, width: 96 }, { label: "Date", icon: <Calendar /> }]}
      rows={list.data.filter((r) => !hidden.has(r.id)).map((r) => {
        const s = STATUS[quoteStatus(r, today)];
        return { key: r.id, open: () => router.push(`/quotes/${r.id}?part=proposal`), cells: [r.title || "Untitled", <Badge key="s" tone={s.tone}>{s.label === "Signed" ? "Accepted" : s.label}</Badge>, r.folders?.name ?? blank, <span key="n" className="tabular-nums">{r.proposal.length}</span>, day(r.sent_at ?? r.created_at)] };
      })}
    />
    </>
  );
}

function Quotes({ id, main, quotes, onOpen, pays, reload }: { id: string; main: React.ReactNode; quotes: ClientQuote[]; onOpen: (id: string) => void; pays: boolean; reload: () => void }) {
  const { ws } = useApp();
  const [extra, setExtra] = useState(false);
  const today = todayIn(ws.timezone);
  const price = (n: number, currency: string) => (n ? <span className="tabular-nums">{formatMoney(n, currency)}</span> : blank);
  return (
    <div>
      <HeaderAction>
        {pays ? <Button variant="ghost" onClick={() => setExtra(true)}><Briefcase size={14} /> Extra work</Button> : null}
        {main}
      </HeaderAction>
      {extra ? <ExtraWork client={id} onClose={() => setExtra(false)} onSent={reload} /> : null}
      <Sheet
        label="Quotes"
        cols={[{ label: "Quote", icon: <FileIcon /> }, { label: "Status", icon: <CircleDashed /> }, { label: "Monthly", icon: <Repeat />, right: true }, { label: "One-time", icon: <Banknote />, right: true }, { label: "Sent", icon: <Calendar /> }]}
        rows={quotes.map((q) => {
          const s = STATUS[quoteStatus(q, today)];
          return {
            key: q.id,
            open: () => onOpen(q.id),
            cells: [
              <span key="t" className="flex gap-2">
                <span className="font-normal text-muted tabular-nums">{q.number}</span>
                <span className={`min-w-0 wrap-anywhere ${q.title ? "" : "text-faint"}`}>{q.title || "Untitled"}</span>
              </span>,
              <Badge key="s" tone={s.tone}>{s.label}</Badge>,
              price(worthOf(q.lines, q.tax_bp), q.currency),
              price(box(q.lines, "once", q.tax_bp).total, q.currency),
              q.sent_at ? day(q.sent_at) : blank,
            ],
          };
        })}
      />
    </div>
  );
}

/** Contracts without a quote. One that goes with a quote is inside it. */
function Contracts({ client, contracts }: { client: { id: string; name: string }; contracts: ClientContract[] }) {
  const { ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const today = todayIn(ws.timezone);
  return (
    <>
      <HeaderAction><Button onClick={() => setAdding(true)}><Plus size={14} /> New contract</Button></HeaderAction>
      <Sheet
        label="Contracts"
        cols={[{ label: "Contract", icon: <ScrollText /> }, { label: "Status", icon: <CircleDashed /> }, { label: "Sent", icon: <Calendar /> }, { label: "Signed", icon: <Calendar /> }]}
        rows={contracts.map((a) => {
          const s = STATUS[agreementStatus(a, today)];
          return { key: a.id, open: () => router.push(`/contracts/sign/${a.id}`), cells: [a.name, <Badge key="s" tone={s.tone}>{s.label}</Badge>, a.sent_at ? day(a.sent_at) : blank, a.signed_at ? day(a.signed_at) : blank] };
        })}
      />
      {adding ? <NewContract client={client} onClose={() => setAdding(false)} /> : null}
    </>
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
  const [openId, setOpenId] = useState<string | null>(null);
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
      await deleteRecords(sb, "task", [task]);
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
      <Sheet
        label="Tasks"
        min={360}
        cols={[{ label: "Task", icon: <CheckSquare /> }, { label: "Due date", icon: <Calendar />, width: 140 }, { label: "Actions", hideLabel: true, width: 48 }]}
        rows={sorted.map((t) => ({
          key: t.id,
          cells: [
            <span key="t" className="flex items-center gap-2.5 py-1">
              <Checkbox label={`Done: ${t.title}`} checked={!!t.done_at} onChange={() => void save(() => sb.from("tasks").update({ done_at: t.done_at ? null : new Date().toISOString() }).eq("id", t.id))} />
              <button type="button" onClick={() => setOpenId(t.id)} className={`min-w-0 text-left font-medium wrap-anywhere hover:underline ${t.done_at ? "text-muted line-through" : ""}`}>{t.title}</button>
            </span>,
            t.due_at ? <span key="d" className={!t.done_at && t.due_at < today ? "text-danger" : t.done_at ? "text-muted" : ""}>{day(t.due_at)}</span> : blank,
            <IconButton key="x" label="Delete task" align="end" onClick={() => remove(t.id)} className="size-6 hover:!text-danger">
              <Trash size={13} />
            </IconButton>,
          ],
        }))}
      />
      {openId ? <TaskSheet key={openId} id={openId} onOpen={setOpenId} onClose={() => setOpenId(null)} onChanged={reload} /> : null}
    </div>
  );
}
