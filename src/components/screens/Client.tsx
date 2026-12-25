"use client";

import { useRouter } from "next/navigation";
import { useState, useRef } from "react";
import { askConfirm } from "../Dialogs";
import { Activity as ActivityIcon, Banknote, Building, Calendar, CalendarCheck, CheckSquare, Copy, CreditCard, Dollar, FileIcon, Globe, Handshake, Hourglass, MoreHorizontal, Plus, Receipt, Repeat, StickyNote, Trash, User } from "../Icons";
import { DateMenu } from "../CellPicker";
import { toneOfStage } from "../Pipelines";
import { Menu, RelatedList } from "../RecordBits";
import { RecordHead, RecordLayout } from "../RecordLayout";
import { deleteRecords } from "../Records";
import { Badge, Button, Checkbox, CompanyLogo, Empty, ErrorNote, IconButton, Loading, Page, Property, quiet, Section, TabNav, timeAgo, useAddressTab, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { fmtDay, fmtMoney } from "@/lib/format";
import type { StageKind } from "@/lib/pipelines";
import { plainError, withRetry } from "@/lib/retry";
import { formatMoney } from "@/lib/books/money";
import { box, statusOf as quoteStatus, todayIn, type Line, type Saved } from "@/lib/quotes";
import { buildTimeline, type QuoteDates } from "@/lib/timeline";
import { CardName, cardWords, PAYMENT, PaymentBadge, type Payment } from "./payBits";
import { makeQuote, STATUS } from "./quoteBits";
import { RecordSheet } from "./RecordSheet";
import { day, NewRecord, RecordFields, statusOf, STATUSES, useFields } from "./shared";

type Deal = { id: string; name: string; monthly: number | null; amount: number | null; next_step: string | null; created_at: string; pipeline_stages: { key: string; name: string; kind: StageKind; position: number } };
type Note = { id: string; body: string; author_id: string | null; created_at: string };
type Task = { id: string; title: string; due_at: string | null; done_at: string | null };
type ClientQuote = QuoteDates & { title: string; status: Saved; lines: Line[]; tax_bp: number; currency: string; expires_on: string | null; paid_at: string | null };
type Billing = { status: string; monthly: number; currency: string; next_on: string; started_on: string; min_until: string | null };
type ClientPayment = Payment & { quotes: { number: number } | null };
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
  billing: Billing | null;
  cards: { brand: string; last4: string; exp_month: number | null; exp_year: number | null } | null;
  payments: ClientPayment[];
};
const TABS = ["activity", "quotes", "billing", "notes", "tasks"] as const;
type Tab = (typeof TABS)[number];
type Save = (run: () => PromiseLike<{ error: { message: string } | null }>) => Promise<boolean>;

/** One client: who they are and their open deal, then what happened, notes and tasks, with their fields on the right. */
export function ClientScreen({ id, asked }: { id: string; asked?: string }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const { team } = useFields("company");
  const [tab, setTab] = useAddressTab<Tab>(`/clients/${id}`, TABS, "activity", asked);
  const [adding, setAdding] = useState<"person" | "deal" | null>(null);
  const [open, setOpen] = useState<{ type: "person" | "deal"; id: string } | null>(null);
  const rec = useLoad(
    async () => {
      const { data, error } = await sb
        .from("companies")
        .select(`id, name, domain, status, owner_id, fields, created_at, contacts(id, name, email, title, created_at), deals(id, name, monthly, amount, next_step, created_at, pipeline_stages(key, name, kind, position)), notes(id, body, author_id, created_at), tasks(id, title, due_at, done_at), quotes(id, number, title, status, lines, tax_bp, currency, expires_on, sent_at, viewed_at, signed_at, declined_at, decline_reason, paid_at), billing(status, monthly, currency, next_on, started_on, min_until), cards(brand, last4, exp_month, exp_year), payments(${PAYMENT}, quotes(number))`)
        .eq("id", id)
        .eq("workspace_id", ws.id)
        .order("created_at", { referencedTable: "contacts" })
        .order("created_at", { referencedTable: "deals", ascending: false })
        .order("created_at", { referencedTable: "notes", ascending: false })
        .order("created_at", { referencedTable: "tasks" })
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

  const seen = { ...c, contacts: c.contacts.filter((p) => !hidden.has(p.id)), deals: c.deals.filter((d) => !hidden.has(d.id)), notes: c.notes.filter((n) => !hidden.has(n.id)), tasks: c.tasks.filter((t) => !hidden.has(t.id)), quotes: c.quotes.filter((q) => !hidden.has(q.id)) };
  const openQuote = (qid: string) => router.push(`/quotes/${qid}`);
  const status = statusOf(c.status);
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
    owner ? (
      <>
        <User /> {owner}
      </>
    ) : null,
    <Badge key="status" tone={status.tone}>
      {status.label}
    </Badge>,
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
              { value: "quotes", label: "Quotes", icon: <FileIcon />, count: seen.quotes.length || undefined },
              { value: "billing", label: "Billing", icon: <CreditCard /> },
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
          {tab === "quotes" ? <Quotes id={id} quotes={seen.quotes} onOpen={openQuote} /> : null}
          {tab === "billing" ? <BillingTab client={c} /> : null}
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
                <RailRow key={r.key} at={r.at} chip={`${lifted} text-success`} icon={<CreditCard size={14} />} onClick={onBilling}>
                  Payment of <Who>{formatMoney(r.item.amount, r.item.currency)}</Who>
                  {r.item.quotes ? <> for quote {r.item.quotes.number}</> : null}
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

function Quotes({ id, quotes, onOpen }: { id: string; quotes: ClientQuote[]; onOpen: (id: string) => void }) {
  const { sb, ws } = useApp();
  const [busy, setBusy] = useState(false);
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
      <div className="flex justify-end">{button}</div>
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

/** What the client pays each month and what they've paid so far. */
function BillingTab({ client: c }: { client: Client }) {
  const b = c.billing;
  if (!b && !c.payments.length) return <Empty compact figure="plot" title="No billing yet" />;
  const value = "px-2 py-1.5 wrap-anywhere";
  return (
    <div className="space-y-8">
      {b ? (
        <Section icon={<Repeat />} label="Monthly billing">
          <div className="mt-1 space-y-0.5">
            <Property icon={<Dollar />} label="Monthly total">
              <span className={`${value} font-medium tabular-nums`}>{formatMoney(b.monthly, b.currency)}</span>
            </Property>
            <Property icon={<Calendar />} label="Next payment">
              <span className={value}>{b.status === "active" ? fmtDay(b.next_on, { year: true }) : statusOf(b.status).label}</span>
            </Property>
            <Property icon={<CreditCard />} label="Payment method">
              <span className={value}>{c.cards ? `${cardWords(c.cards)}${c.cards.exp_year ? `, expires ${String(c.cards.exp_month).padStart(2, "0")}/${c.cards.exp_year}` : ""}` : "None"}</span>
            </Property>
            <Property icon={<CalendarCheck />} label="Billing start">
              <span className={value}>{fmtDay(b.started_on, { year: true })}</span>
            </Property>
            <Property icon={<Hourglass />} label="Minimum term">
              <span className={value}>{b.min_until ? `Until ${fmtDay(b.min_until, { year: true })}` : "None"}</span>
            </Property>
          </div>
        </Section>
      ) : null}
      <Section icon={<Receipt />} label="Payments" count={c.payments.length}>
        {c.payments.length ? (
          <ul className="mt-1 divide-y divide-line-light">
            {c.payments.map((p) => (
              <li key={p.id} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <span className="w-24 font-medium tabular-nums">{formatMoney(p.amount, p.currency)}</span>
                <span className="min-w-0 flex-1 basis-40 text-muted">
                  {day(p.paid_at)}
                  {p.quotes ? `, quote ${p.quotes.number}` : ""}
                </span>
                {p.last4 ? <CardName card={p} /> : null}
                <PaymentBadge p={p} />
                {p.receipt_url ? (
                  <a href={p.receipt_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-muted hover:text-ink">
                    <Receipt size={14} /> Receipt
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-muted">No payments yet</p>
        )}
      </Section>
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
