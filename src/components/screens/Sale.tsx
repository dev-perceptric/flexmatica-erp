"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Branded } from "../Branded";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { Ban, Banknote, Bell, Building, CalendarClock, CheckSquare, CircleAlert, Copy, CreditCard, Download, ExternalLink, Eye, FileIcon, History, LinkIcon, Mail, MoreHorizontal, Pencil, Receipt, Refresh, Repeat, Send, StickyNote, StopSquare, Trash, Undo, User, UserPlus, Coins, MapPin, Bank } from "../Icons";
import { saveFile } from "../QuotePaper";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Badge, Button, Empty, ErrorNote, IconButton, Loading, Page, Property, quiet, Section, Segmented, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { readBrand, type Look } from "@/lib/brand";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { BILLED, detailsOf, party, type Billed, type Party } from "@/lib/parties";
import { addDays, NO_STRIPE, todayIn, type Line } from "@/lib/quotes";
import { partName, planSums, starter, type Plan } from "@/lib/plans";
import { DUE_DAYS, dueWords, REPEATS, saleBlocked, saleState, saleSums, type Repeat as Every } from "@/lib/sales";
import { chargeWords, MoveDialog, PaidDialog, RefundDialog, useBilling, useFreed } from "./moneyBits";
import { cardWords, MethodIcon, methodWords, type Payment } from "./payBits";
import { attempt, copyLink } from "./quoteBits";
import { PlanEditor } from "./PlanEditor";
import { QuoteLines, type Service } from "./QuoteLines";
import { CHARGE, chargeState, makeSale, SALE, saleLink, SalePaper, type Sale, type SaleCharge } from "./saleBits";
import { Facts, LinkDialog } from "./sentBits";
import { BillingDetails } from "./InvoiceDetails";
import { NewRecord } from "./shared";
import { SaveState, TaxRow, useDraft, usePeople } from "./useDraft";

type Person = { id: string; name: string; email: string | null };
type Email = { kind: string; to_email: string; state: "waiting" | "sent" | "skipped" | "failed" | "bounced" | "spam"; created_at: string; sent_at: string | null };
type Full = Sale & { /** The signed quote it comes from. */ quotes: { id: string; number: number } | null; companies: { id: string; name: string; contacts: Person[] } & Billed; invoices: (SaleCharge & { details: { from?: Party; to?: Party } })[]; emails: Email[] };
type Loaded = { sale: Full | null; agency: Billed & { country: string | null }; logo: string | null; look: Look | null; services: Service[]; stripe: boolean };

/** One invoice of the agency's own: an editor with the client's page beside it while it's a draft, then its payments. */
export function SaleScreen({ id }: { id: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  // Kept here, because the draft's own screen goes away as soon as a refresh sees the invoice as sent.
  const [sent, setSent] = useState<{ token: string; person?: Person } | null>(null);
  const rec = useLoad(
    async (): Promise<Loaded> => {
      const [q, w, s, a] = await Promise.all([
        sb.from("sales").select(`${SALE}, quotes(id, number), companies(id, name, ${BILLED}, contacts!contacts_company_fkey(id, name, email)), invoices(${CHARGE}, details), emails(kind, to_email, state, created_at, sent_at)`).eq("id", id).eq("workspace_id", ws.id).maybeSingle(),
        sb.from("workspaces").select(`logo, brand, country, ${BILLED}`).eq("id", ws.id).single(),
        sb.from("services").select("id, name, description, price, every").eq("workspace_id", ws.id).is("rate", null).order("created_at"),
        sb.from("stripe_accounts").select("charges_enabled").eq("workspace_id", ws.id).maybeSingle(),
      ]);
      const error = q.error ?? w.error ?? s.error ?? a.error;
      if (error) throw new Error(error.message);
      return { sale: q.data as unknown as Full | null, agency: w.data as unknown as Loaded["agency"], logo: w.data!.logo, look: Object.keys(w.data!.brand as object).length ? readBrand(w.data!.brand) : null, services: s.data as Service[], stripe: Boolean(a.data?.charges_enabled) };
    },
    `sale:${id}`,
    `scr:${ws.id}:sale:${id}`,
  );
  const back = { label: "Invoices", onClick: () => router.push("/invoices") };
  const data = rec.data;
  // A draft is written on what's saved now, not on the copy this tab remembers.
  const early = data?.sale?.status === "draft" && !rec.fresh;
  if (!data?.sale || early)
    return (
      <Page icon={<Receipt size={14} />} title={data && !early ? "Invoice not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : data && !early ? <Empty figure="query" title="Invoice not found" action={<Button onClick={back.onClick}>All invoices</Button>} /> : <Loading shape="record" />}
      </Page>
    );
  const s = data.sale;
  const shared = {
    s,
    data,
    back,
    reload: rec.reload,
    duplicate: async () => {
      const made = await makeSale(sb, ws, s.company_id, s);
      if (made) router.push(`/invoices/${made}`);
    },
  };
  return (
    <>
      {s.status === "draft" ? (
        <Editor key={s.id} {...shared} onSaved={(next) => rec.set((d) => (d ? { ...d, sale: { ...d.sale!, ...next } } : d))} onSent={(person) => setSent({ token: s.token, person })} />
      ) : (
        <SentSale key={s.id} {...shared} />
      )}
      {sent ? <LinkDialog noun="invoice" title={s.number ? `Invoice ${s.number}` : "Invoice"} link={saleLink(sent.token)} person={sent.person} onClose={() => { setSent(null); rec.reload(); }} /> : null}
    </>
  );
}

type Shared = { s: Full; data: Loaded; back: { label: string; onClick: () => void }; reload: () => void; duplicate: () => void };
const COLUMN = "mx-auto w-full max-w-[600px]";

// The draft ------------------------------------------------------------------------------------------------------------

const DRAFT = ["contact_id", "lines", "note", "tax_bp", "due_days", "plan", "repeat"] as const;
type Draft = Pick<Full, (typeof DRAFT)[number]>;

function Editor({ s: first, data, back, reload, duplicate, onSaved, onSent }: Shared & { onSaved: (d: Partial<Full>) => void; onSent: (person?: Person) => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const { q: s, state, flush, settled, patch: save, drop } = useDraft<Full, Draft>(first, "sales", DRAFT, "invoice", { reload, onSaved });
  const [people, addPerson] = usePeople(first.companies.contacts);
  const client = s.companies;
  const [side, setSide] = useState<"edit" | "preview">("edit");
  const [missing, setMissing] = useState("");
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(false);
  const person = people.find((p) => p.id === s.contact_id);
  const today = todayIn(ws.timezone);
  /** The day the first payment is due if it goes today. */
  const firstDue = addDays(today, s.due_days);
  function patch(part: Partial<Draft>) {
    setMissing("");
    save(part);
  }

  async function send() {
    if (sending) return;
    const why = saleBlocked(s, person?.email, firstDue, data.stripe);
    if (why) {
      setMissing(why);
      setSide("edit");
      return;
    }
    setSending(true);
    if ((await settled()) && (await attempt(() => sb.rpc("sale_send", { p_id: first.id }), "Couldn't send it"))) {
      onSent(person);
      reload();
    }
    setSending(false);
  }
  async function remove() {
    if (!(await askConfirm("Delete this draft?", { ok: "Delete", danger: true }))) return;
    drop();
    if (await attempt(() => sb.from("sales").delete().eq("id", first.id).select("id"), "Couldn't delete it")) router.push("/invoices");
  }

  return (
    <Page
      back={back}
      icon={<Receipt size={14} />}
      title="New invoice"
      badge={<Badge>Draft</Badge>}
      flush
      actions={
        <>
          <SaveState state={state} />
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              { label: "Duplicate", icon: <Copy size={14} />, onClick: () => void flush().then((ok) => ok && duplicate()) },
              { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() },
            ]}
          />
          <Button busy={sending} onClick={() => void send()}>
            <Send size={14} /> Send
          </Button>
        </>
      }
    >
      <div className="flex justify-center border-b border-line p-2 lg:hidden">
        <Segmented value={side} onChange={setSide} options={[{ value: "edit", label: "Editor", icon: <Pencil size={14} /> }, { value: "preview", label: "Preview", icon: <Eye size={14} /> }]} />
      </div>
      <div className="lg:grid lg:h-full lg:grid-cols-2">
        <div className={`min-h-0 overflow-y-auto px-(--gutter) py-6 ${side === "edit" ? "" : "hidden lg:block"}`}>
          <div className="max-w-[720px] space-y-8">
            {missing ? <ErrorNote message={missing} /> : null}
            {missing === NO_STRIPE && ws.role === "owner" ? (
              <Button variant="ghost" className="!mt-3" onClick={() => router.push("/settings/payments")}>
                <LinkIcon size={14} /> Stripe settings
              </Button>
            ) : null}
            <div className="space-y-0.5">
              <Property icon={<Building />} label="Client">
                <button type="button" onClick={() => router.push(`/clients/${s.company_id}`)} className={`${quiet} wrap-anywhere`}>
                  {s.companies.name}
                </button>
              </Property>
              <Property icon={<User />} label="Recipient">
                {people.some((p) => p.email) ? (
                  <span className="flex items-center gap-1">
                    <Select className={quiet} ariaLabel="Recipient" placeholder="None" value={s.contact_id ?? ""} onChange={(v) => patch({ contact_id: v })} options={people.filter((p) => p.email).map((p) => ({ value: p.id, label: p.name, hint: p.email! }))} />
                    <IconButton label="New person" align="end" onClick={() => setAdding(true)}>
                      <UserPlus size={15} />
                    </IconButton>
                  </span>
                ) : (
                  <button type="button" onClick={() => setAdding(true)} className={`${quiet} flex items-center gap-1.5 text-muted`}>
                    <UserPlus size={14} /> New person
                  </button>
                )}
              </Property>
              <Property icon={<MapPin />} label="Client details">
                <BillingDetails of={{ table: "companies", id: s.company_id, name: client.name }} value={client} onSaved={reload} />
              </Property>
              {ws.role !== "member" || Object.keys(party(data.agency)).length ? (
                <Property icon={<Bank />} label="Agency details">
                  <BillingDetails of={{ table: "workspaces", id: ws.id, name: ws.name }} country={data.agency.country} value={data.agency} locked={ws.role === "member"} onSaved={reload} />
                </Property>
              ) : null}
              <Property icon={<StickyNote />} label="Note">
                <textarea aria-label="Note" placeholder="Message to the client" rows={1} maxLength={2000} className={`${quiet} block resize-none field-sizing-content leading-relaxed`} value={s.note} onChange={(e) => patch({ note: e.target.value })} />
              </Property>
            </div>
            <QuoteLines invoice lines={s.lines} currency={s.currency} taxBp={s.tax_bp} services={data.services} setLines={(lines: Line[]) => patch({ lines })} onSavedService={reload} />
            <Schedule s={s} patch={patch} first={firstDue} />
          </div>
        </div>
        <div className={`min-h-0 overflow-y-auto border-line bg-canvas px-4 py-6 md:px-8 md:py-8 lg:border-l ${side === "preview" ? "" : "hidden lg:block"}`}>
          <div className={COLUMN}>
            <p className="label-mono mb-3 hidden items-center gap-1.5 lg:flex">
              <Eye size={14} /> Preview
            </p>
            <Branded look={data.look}>
              <SalePaper s={{ ...s, agency: ws.name, logo: data.logo, client: s.companies.name, details: detailsOf(undefined, data.agency, client, data.agency.country), first: firstDue }} />
            </Branded>
          </div>
        </div>
      </div>
      {adding ? (
        <NewRecord
          type="person"
          client={s.companies}
          onClose={() => setAdding(false)}
          onMade={async (made) => {
            setAdding(false);
            const { data: p } = await sb.from("contacts").select("id, name, email").eq("id", made).single();
            if (!p) return;
            addPerson(p as Person);
            if (p.email) patch({ contact_id: p.id });
            else notify(`Email address missing for ${p.name}`);
          }}
        />
      ) : null}
    </Page>
  );
}

const ONCE = "once" as const;

/** When the money is due: all of it or by a plan, once or again every period. */
function Schedule({ s, patch, first }: { s: Full; patch: (p: Partial<Draft>) => void; first: string }) {
  const { total } = saleSums(s.lines, s.tax_bp);
  // Going back and forth keeps the plan that was made.
  const [kept, keep] = useState<Plan>([]);
  const due = <Select className={quiet} ariaLabel="Payment due" value={s.due_days} onChange={(due_days) => patch({ due_days })} options={[...new Set<number>([...DUE_DAYS, s.due_days])].sort((a, b) => a - b).map((n) => ({ value: n, label: dueWords(n) }))} />;
  return (
    <Section icon={<CalendarClock />} label="Payment schedule">
      <div className="mt-2">
        <Segmented value={s.plan.length ? "plan" : "full"} onChange={(v) => { if (v === "full") keep(s.plan); patch(v === "plan" ? { plan: kept.length ? kept : starter("half"), repeat: null } : { plan: [] }); }} options={[{ value: "full", label: "Full amount", icon: <Banknote /> }, { value: "plan", label: "Payment plan", icon: <Coins /> }]} />
      </div>
      <div className="mt-2 space-y-0.5">
        <TaxRow bp={s.tax_bp} onChange={(tax_bp) => patch({ tax_bp })} />
        {s.plan.length ? (
          <PlanEditor plan={s.plan} total={total} currency={s.currency} start={due} first={first} onChange={(plan) => patch({ plan })} />
        ) : (
          <>
            <Property icon={<Repeat />} label="Repeat">
              <Select<Every | typeof ONCE> className={quiet} ariaLabel="Repeat" value={s.repeat ?? ONCE} onChange={(v) => patch({ repeat: v === ONCE ? null : v })} options={[{ value: ONCE, label: "One-time" }, ...(Object.keys(REPEATS) as Every[]).map((v) => ({ value: v, label: REPEATS[v].label }))]} />
            </Property>
            <Property icon={<CalendarClock />} label="Payment due">{due}</Property>
          </>
        )}
      </div>
    </Section>
  );
}

// After it's sent --------------------------------------------------------------------------------------------------------

/** What an email about an invoice is called in its history. */
const EMAIL: Record<string, string> = { invoice: "Invoice", invoice_reminder: "Reminder", invoice_failed: "Failed payment notice", invoice_soon: "Upcoming payment notice", invoice_moved: "New payment date", receipt: "Receipt", refund: "Refund notice", processing: "Payment notice" };

function SentSale({ s, data, back, reload, duplicate }: Shared) {
  const { sb, ws } = useApp();
  const canMail = useMail();
  const router = useRouter();
  const ask = useBilling();
  const freed = useFreed();
  const [busy, setBusy] = useState<"" | "charge" | "other">("");
  const [dialog, setDialog] = useState<{ kind: "paid" } | { kind: "refund"; payment: Payment } | { kind: "move"; part: number } | null>(null);
  const today = todayIn(ws.timezone);
  const admin = ws.role !== "member";
  const money = (n: number) => formatMoney(n, s.currency);
  const all = [...s.invoices].sort((a, b) => a.number - b.number || a.part - b.part);
  const charges = all.filter((c) => c.status !== "void");
  const due = charges.filter((c) => c.status === "due");
  const owed = due.reduce((n, c) => n + c.amount, 0);
  const stopped = s.stopped_at !== null;
  const failing = s.failed_on !== null && owed > 0;
  const { total } = saleSums(s.lines, s.tax_bp);
  const sums = planSums(s.plan, total);
  const name = (part: number) => partName(s.plan, part);
  /** The payments of the plan that are still to come. */
  const ahead = s.status === "sent" && !stopped ? s.plan.map((p, i) => ({ ...p, part: i + 1, amount: sums[i]! })).filter((p) => !charges.some((c) => c.part === p.part)) : [];
  const waits = ahead.length > 0;
  const left = ahead.reduce((n, p) => n + p.amount, 0);
  /** What can be charged once its work is complete, the next one first. */
  const work = ahead.filter((p) => p.when === "done");
  const repeats = s.status === "sent" && s.repeat !== null && !stopped;
  const state = saleState({ status: s.status, parts: s.plan.length, repeat: s.repeat, stopped, failing: s.failed_on !== null }, charges, today);
  // When the recipient is gone, emails go to someone else of that client (sale_to in the database), oldest first as here.
  const named = s.companies.contacts.find((p) => p.id === s.contact_id);
  const person = named ?? s.companies.contacts.find((p) => p.email);
  const card = s.last4 ? cardWords(s) : null;
  const link = saleLink(s.token);

  const run = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy("other");
    if (await what()) reload();
    setBusy("");
  };
  const rpc = (fn: string, done: string, body: object = {}) => run(async () => {
    const ok = await attempt(() => freed("sale", s.id, () => sb.rpc(fn, { p_id: s.id, ...body })));
    if (ok) notify(done);
    return ok;
  });
  const charge = async (body: object, asked?: string) => {
    if (busy) return;
    setBusy("charge");
    const a = await ask(body);
    setBusy("");
    notify(a.state === "open" && asked ? asked : chargeWords(a));
    reload();
  };
  async function complete(p: (typeof work)[number]) {
    const usable = card && !s.needs_card;
    if (!(await askConfirm(`Charge ${money(p.amount)} for ${name(p.part)}?`, { body: usable ? `${card} will be charged now.` : canMail ? `${person?.name ?? s.companies.name} will receive a payment link by email.` : "The payment will be due on the payment link.", ok: usable ? "Charge payment" : "Request payment" }))) return;
    await charge({ complete: s.id, part: p.part }, canMail ? `Payment link sent to ${person?.email ?? s.companies.name}` : "Payment added to the payment link");
  }
  const remind = () => run(async () => {
    const r = await attempt(() => sb.rpc("sale_remind", { p_id: s.id }), "Couldn't send the email");
    if (r) notify(`Email sent to ${r.data as string}`);
    return r;
  });
  async function undo(c: (typeof charges)[number]) {
    if (await askConfirm("Undo the recorded payment?", { body: `${money(c.amount)} will be due again. It is not charged automatically.`, ok: "Undo payment", danger: true }) && (await attempt(() => freed("sale", s.id, () => sb.rpc("invoice_undo", { p_id: c.id }))))) {
      notify("Payment undone");
      reload();
    }
  }
  async function stop() {
    if (await askConfirm("End repeat payments?", { body: owed ? "What is due now stays due." : "No further payments will be charged.", ok: "End repeat", danger: true })) await rpc("sale_stop", "Repeat payments ended");
  }
  const cancelWords = !charges.some((c) => c.status === "paid") ? "Cancel invoice" : waits ? "Cancel remaining" : "Cancel payment due";
  async function cancel() {
    const some = charges.some((c) => c.status === "paid");
    const [what, body, done] = !some ? ["Cancel the invoice", "The client will no longer be able to pay it.", "Invoice cancelled"] : waits ? ["Cancel the remaining payments", `${money(left + owed)} will not be charged. Payments received are kept.`, "Remaining payments cancelled"] : ["Cancel the payment due", `${money(owed)} will no longer be due.`, "Payment cancelled"];
    if (await askConfirm(`${what}?`, { body, ok: cancelWords, cancel: "Keep", danger: true })) await rpc("sale_cancel", done);
  }

  const emails = s.emails.filter((e) => e.state !== "skipped" && !e.kind.startsWith("team_")).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const last = emails.at(-1);
  const lost = owed > 0 && last && ["failed", "bounced"].includes(last.state) ? last : null;
  // An email is written in the same moment as what it's about, and comes after it.
  const when = (x: { at: string; mail?: boolean }) => Date.parse(x.at) + (x.mail ? 60_000 : 0);
  // Stripe gives whole seconds, so a payment made at once would come before what it was for.
  const just = (at: string | null) => at && new Date(Date.parse(at) + 1000).toISOString();
  const steps = [
    { at: s.created_at, text: s.quotes ? `Created from quote ${s.quotes.number}` : "Created", icon: <FileIcon /> },
    { at: s.quotes ? null : s.sent_at, text: "Sent", icon: <Send /> },
    { at: s.viewed_at, text: "Viewed", icon: <Eye /> },
    ...s.plan.map((p, i) => ({ at: p.done_at ?? null, text: `${name(i + 1)} completed`, icon: <CheckSquare /> })),
    { at: s.stopped_at, text: s.status === "void" ? "Cancelled" : s.repeat ? "Repeat payments ended" : "Remaining payments cancelled", icon: <StopSquare /> },
    ...charges.map((c) => ({ at: just(c.paid_at), text: `${name(c.part)} received`, icon: c.payments ? <MethodIcon kind={c.payments.kind} /> : <Banknote /> })),
    ...emails.map((e) => ({ mail: true, at: e.sent_at ?? e.created_at, text: ["failed", "bounced"].includes(e.state) ? `Not delivered to ${e.to_email}` : `${EMAIL[e.kind] ?? "Email"} to ${e.to_email}`, icon: ["failed", "bounced"].includes(e.state) ? <CircleAlert /> : <Mail /> })),
  ].filter((x): x is { at: string; text: string; icon: React.JSX.Element; mail?: boolean } => Boolean(x.at)).sort((a, b) => when(a) - when(b));

  const overdue = canMail && owed > 0 && state.label === "Overdue";
  const copyIt = s.status === "void" ? null : (
            <Button variant={owed && !overdue ? "primary" : "ghost"} onClick={() => void copyLink(link, owed ? "Payment link copied" : "Link copied")}>
              <LinkIcon size={14} /> {owed ? "Copy payment link" : "Copy link"}
            </Button>
          );
  const done = admin && work.length ? (
            <Button variant={owed ? "ghost" : "primary"} busy={busy === "charge"} onClick={() => void complete(work[0]!)}>
              <CheckSquare size={14} /> {work.length > 1 ? `Mark ${name(work[0]!.part)} complete` : "Mark complete"}
            </Button>
          ) : null;
  return (
    <Page
      back={back}
      icon={<Receipt size={14} />}
      title={`Invoice ${s.number}`}
      badge={<Badge tone={state.tone}>{state.words ?? state.label}</Badge>}
      flush
      actions={
        <>
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              { label: "Client page", icon: <ExternalLink size={14} />, onClick: () => void window.open(link, "_blank", "noopener") },
              ...(canMail && owed && !overdue ? [{ label: "Send reminder", icon: <Bell size={14} />, onClick: () => void remind() }] : []),
              ...(admin && owed ? [{ label: "Record payment", icon: <Banknote size={14} />, onClick: () => setDialog({ kind: "paid" }) }] : []),
              { label: "Duplicate", icon: <Copy size={14} />, onClick: duplicate },
              ...(admin && repeats ? [{ label: "End repeat", icon: <StopSquare size={14} />, danger: true, onClick: () => void stop() }] : []),
              ...(admin && s.status === "sent" && (owed || waits) ? [{ label: cancelWords, icon: <Ban size={14} />, danger: true, onClick: () => void cancel() }] : []),
            ]}
          />
          {/* What moves this invoice along comes last: finishing the work, getting paid, or a nudge when it is late. */}
          {owed ? <>{done}{copyIt}</> : <>{copyIt}{done}</>}
          {overdue ? <Button busy={busy === "other"} onClick={() => void remind()}><Bell size={14} /> Send reminder</Button> : null}
        </>
      }
    >
      <div className="min-h-full bg-canvas px-(--gutter) py-6">
        <div className="max-w-[1240px] space-y-6">
          {failing ? (
            <section role="alert" aria-label="Failed payment" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-danger-soft px-4 py-3">
              <CircleAlert size={18} className="text-danger" />
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-medium">{money(owed)} unpaid</p>
                <p className="wrap-anywhere text-body">{s.failure}. {s.needs_card ? "New payment method required." : s.retry_on ? `Next attempt: ${fmtDay(s.retry_on)}.` : "No further attempts."}</p>
              </div>
              {admin && !s.needs_card && s.last4 ? (
                <Button variant="ghost" className="!bg-panel" busy={busy === "charge"} onClick={() => void charge({ again: s.id })}>
                  <Refresh size={14} /> Try again
                </Button>
              ) : null}
            </section>
          ) : null}
          {lost ? (
            <section role="alert" aria-label="Undelivered email" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-danger-soft px-4 py-3">
              <CircleAlert size={18} className="text-danger" />
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-medium">Email not delivered</p>
                <p className="wrap-anywhere text-body">{lost.to_email} did not accept it. Please check the address.</p>
              </div>
              <Button variant="ghost" className="!bg-panel" onClick={() => router.push(`/clients/${s.company_id}`)}>
                <Building size={14} /> Open client
              </Button>
            </section>
          ) : null}
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10">
            <aside className="space-y-8 lg:order-2">
              <Section icon={<CreditCard />} label="Payments">
                <ul className="mt-1 divide-y divide-line-light">
                  {all.map((c) => {
                    const [label, tone] = chargeState(s, c, today);
                    const p = c.payments;
                    return (
                      <li key={c.id} className="flex items-start gap-2 py-2.5">
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-medium">{name(c.part)}</span>
                            <Badge tone={tone}>{label}</Badge>
                          </span>
                          <span className="mt-0.5 block wrap-anywhere text-muted">
                            {c.status === "due" ? `Due ${fmtDay(c.due_on, { year: true })}` : c.status === "processing" && p?.expected_on ? `Expected ${fmtDay(p.expected_on, { year: true })}` : c.paid_at ? fmtDay(c.paid_at, { year: true }) : fmtDay(c.due_on, { year: true })}
                            {methodWords(c) ? `, ${methodWords(c)}` : ""}
                          </span>
                        </span>
                        <span className="pt-0.5 tabular-nums">{money(c.amount)}</span>
                        <Menu
                          label={`Actions for ${name(c.part).toLowerCase()} ${c.number}`}
                          icon={<MoreHorizontal size={16} />}
                          items={[
                            { label: "Download PDF", icon: <Download size={14} />, onClick: () => saveFile(`/i/${c.token}`) },
                            ...(p?.receipt_url && p.state === "paid" ? [{ label: "Stripe receipt", icon: <Receipt size={14} />, onClick: () => void window.open(p.receipt_url!, "_blank", "noopener") }] : []),
                            ...(admin && p && p.state === "paid" && !p.disputed && p.refunded < p.amount ? [{ label: "Refund", icon: <Undo size={14} />, danger: true, onClick: () => setDialog({ kind: "refund", payment: p }) }] : []),
                            ...(admin && !p && c.status === "paid" ? [{ label: "Undo recorded payment", icon: <Undo size={14} />, danger: true, onClick: () => void undo(c) }] : []),
                          ]}
                        />
                      </li>
                    );
                  })}
                  {ahead.map((p) => (
                    <li key={p.id} className="flex items-start gap-2 py-2.5 text-muted">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium wrap-anywhere">{name(p.part)}</span>
                        <span className="mt-0.5 block">{p.on ? fmtDay(p.on, { year: true }) : "On completion"}</span>
                      </span>
                      <span className="pt-0.5 tabular-nums">{money(p.amount)}</span>
                      {admin ? (
                        <Menu label={`Actions for ${name(p.part).toLowerCase()}`} icon={<MoreHorizontal size={16} />} items={[p.on ? { label: "Change date", icon: <CalendarClock size={14} />, onClick: () => setDialog({ kind: "move", part: p.part }) } : { label: "Mark complete", icon: <CheckSquare size={14} />, onClick: () => void complete(p) }]} />
                      ) : <span className="w-8" />}
                    </li>
                  ))}
                  {repeats && s.next_on ? (
                    <li className="flex items-start gap-2 py-2.5 text-muted">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">Next payment</span>
                        <span className="mt-0.5 block">{fmtDay(s.next_on, { year: true })}</span>
                      </span>
                      <span className="pt-0.5 pr-8 tabular-nums">{money(total)}</span>
                    </li>
                  ) : null}
                </ul>
              </Section>
              <Section icon={<User />} label="Client">
                {s.status === "sent" && s.companies.contacts.some((p) => p.email) ? (
                  <Property icon={<Mail />} label="Recipient">
                    <Select className={quiet} ariaLabel="Recipient" placeholder="None" value={person?.id ?? ""} onChange={(v) => void rpc("sale_recipient", "Recipient changed", { p_contact: v })} options={s.companies.contacts.filter((p) => p.email).map((p) => ({ value: p.id, label: p.name, hint: p.email! }))} />
                  </Property>
                ) : null}
                <Facts rows={[[<Building key="c" />, s.companies.name], [<User key="p" />, person?.name ?? null], [<Mail key="e" />, person?.email ?? null], [<MethodIcon key="m" kind={s.kind} />, card ? `${card}${s.needs_card ? ", declined" : ""}` : null]]} />
                {s.quotes ? (
                  <Button variant="ghost" className="mt-2" onClick={() => router.push(`/quotes/${s.quotes!.id}`)}>
                    <FileIcon size={14} /> Quote {s.quotes.number}
                  </Button>
                ) : null}
              </Section>
              <Section icon={<History />} label="Activity">
                <Facts rows={steps.map((x) => [x.icon, x.text, x.at])} />
              </Section>
            </aside>
            <Branded look={data.look}>
              <div className="min-w-0">
                <SalePaper s={{ ...s, agency: ws.name, logo: data.logo, client: s.companies.name, details: detailsOf(s.invoices[0]?.details, data.agency, s.companies, data.agency.country), due_on: all[0]?.due_on, stopped }} />
              </div>
            </Branded>
          </div>
        </div>
      </div>
      {dialog?.kind === "paid" ? <PaidDialog title={`Payment of invoice ${s.number}`} amount={money(owed)} today={today} save={async (how, on) => { const ok = await attempt(() => freed("sale", s.id, () => sb.rpc("sale_record", { p_id: s.id, p_what: how, p_on: on }))); if (ok) notify("Payment recorded"); reload(); return Boolean(ok); }} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "move" ? <MoveDialog title={`${name(dialog.part)} date`} from={s.plan[dialog.part - 1]!.on!} told={canMail ? (person?.email ?? null) : null} save={async (on) => { const ok = await attempt(() => freed("sale", s.id, () => sb.rpc("sale_move", { p_id: s.id, p_part: dialog.part, p_on: on }))); if (ok) { notify("Payment date changed"); reload(); } return Boolean(ok); }} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "refund" ? <RefundDialog p={dialog.payment} ask={ask} onDone={() => { setDialog(null); reload(); }} onClose={() => setDialog(null)} /> : null}
    </Page>
  );
}
