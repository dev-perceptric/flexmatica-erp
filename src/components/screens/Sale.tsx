"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Branded } from "../Branded";
import { DateMenu } from "../CellPicker";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { Ban, Banknote, Bell, Building, Calendar, CalendarClock, CheckSquare, CircleAlert, Copy, CreditCard, Dollar, Download, ExternalLink, Eye, FileIcon, History, LinkIcon, Mail, MoreHorizontal, Pencil, Percent, Receipt, Refresh, Repeat, Send, StickyNote, StopSquare, Trash, Undo, User, UserPlus, Coins, MapPin, Bank } from "../Icons";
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
import { DUE_DAYS, dueWords, partName, REPEATS, saleBlocked, saleState, saleSums, split, type Repeat as Every } from "@/lib/sales";
import { chargeWords, PaidDialog, RefundDialog, useBilling } from "./moneyBits";
import { cardWords, MethodIcon, methodWords, type Payment } from "./payBits";
import { attempt, copyLink } from "./quoteBits";
import { QuoteLines, type Service } from "./QuoteLines";
import { CHARGE, chargeState, makeSale, SALE, saleLink, SalePaper, type Sale, type SaleCharge } from "./saleBits";
import { Facts, LinkDialog } from "./sentBits";
import { BillingDetails } from "./InvoiceDetails";
import { NewRecord } from "./shared";
import { SaveState, TaxRow, useDraft } from "./useDraft";

type Person = { id: string; name: string; email: string | null };
type Email = { kind: string; to_email: string; state: "waiting" | "sent" | "skipped" | "failed" | "bounced" | "spam"; created_at: string; sent_at: string | null };
type Full = Sale & { companies: { id: string; name: string; contacts: Person[] } & Billed; invoices: (SaleCharge & { details: { from?: Party; to?: Party } })[]; emails: Email[] };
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
        sb.from("sales").select(`${SALE}, companies(id, name, ${BILLED}, contacts!contacts_company_fkey(id, name, email)), invoices(${CHARGE}, details), emails(kind, to_email, state, created_at, sent_at)`).eq("id", id).eq("workspace_id", ws.id).maybeSingle(),
        sb.from("workspaces").select(`logo, brand, country, ${BILLED}`).eq("id", ws.id).single(),
        sb.from("services").select("id, name, description, price, every").eq("workspace_id", ws.id).order("created_at"),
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
  if (!data?.sale)
    return (
      <Page icon={<Receipt size={14} />} title={data ? "Invoice not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : data ? <Empty figure="query" title="Invoice not found" action={<Button onClick={back.onClick}>All invoices</Button>} /> : <Loading shape="record" />}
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

type Draft = Pick<Full, "contact_id" | "lines" | "note" | "tax_bp" | "due_days" | "pay" | "percent" | "balance" | "balance_on" | "repeat">;

function Editor({ s: first, data, back, reload, duplicate, onSaved, onSent }: Shared & { onSaved: (d: Partial<Full>) => void; onSent: (person?: Person) => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const { q: s, state, flush, patch: save, drop } = useDraft<Full, Draft>(first, (part) => sb.from("sales").update(part).eq("id", first.id).select("id"), "invoice", { reload, onSaved });
  const [people, setPeople] = useState(first.companies.contacts);
  const client = s.companies;
  const [side, setSide] = useState<"edit" | "preview">("edit");
  const [missing, setMissing] = useState("");
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(false);
  const person = people.find((p) => p.id === s.contact_id);
  const today = todayIn(ws.timezone);
  const balanceFrom = addDays(today, s.due_days + 1);
  function patch(part: Partial<Draft>) {
    setMissing("");
    save(part);
  }

  async function send() {
    if (sending) return;
    const why = saleBlocked(s, person?.email, balanceFrom, data.stripe);
    if (why) {
      setMissing(why);
      setSide("edit");
      return;
    }
    setSending(true);
    if ((await flush()) && (await attempt(() => sb.rpc("sale_send", { p_id: first.id }), "Couldn't send it"))) {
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
            <QuoteLines invoice every="once" lines={s.lines} currency={s.currency} taxBp={s.tax_bp} services={data.services} setLines={(lines: Line[]) => patch({ lines })} onSavedService={reload} />
            <Schedule s={s} patch={patch} from={balanceFrom} />
          </div>
        </div>
        <div className={`min-h-0 overflow-y-auto border-line bg-canvas px-4 py-6 md:px-8 md:py-8 lg:border-l ${side === "preview" ? "" : "hidden lg:block"}`}>
          <div className={COLUMN}>
            <p className="label-mono mb-3 hidden items-center gap-1.5 lg:flex">
              <Eye size={14} /> Preview
            </p>
            <Branded look={data.look}>
              <SalePaper s={{ ...s, agency: ws.name, logo: data.logo, client: s.companies.name, details: detailsOf(undefined, data.agency, client, data.agency.country) }} />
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
            setPeople((now) => [...now, p as Person]);
            if (p.email) patch({ contact_id: p.id });
            else notify(`Email address missing for ${p.name}`);
          }}
        />
      ) : null}
    </Page>
  );
}

const ONCE = "once" as const;
const SPLITS = [10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90];

/** When the money is due: all of it or a deposit first, once or again every period. */
function Schedule({ s, patch, from }: { s: Full; patch: (p: Partial<Draft>) => void; from: string }) {
  const [open, setOpen] = useState(false);
  const date = useRef<HTMLButtonElement>(null);
  const { total } = saleSums(s.lines, s.tax_bp);
  const { balance } = split(total, s.percent);
  const money = (n: number) => formatMoney(n, s.currency);
  const late = s.balance_on !== null && s.balance_on < from;
  const terms = (
    <Property icon={<CalendarClock />} label={s.pay === "deposit" ? "Deposit due" : "Payment due"}>
      <Select className={quiet} ariaLabel={s.pay === "deposit" ? "Deposit due" : "Payment due"} value={s.due_days} onChange={(due_days) => patch({ due_days })} options={[...new Set<number>([...DUE_DAYS, s.due_days])].sort((a, b) => a - b).map((n) => ({ value: n, label: dueWords(n) }))} />
    </Property>
  );
  return (
    <Section icon={<CalendarClock />} label="Payment schedule">
      <div className="mt-2">
        <Segmented value={s.pay} onChange={(pay) => patch(pay === "deposit" ? { pay, repeat: null } : { pay })} options={[{ value: "full", label: "Full amount", icon: <Banknote /> }, { value: "deposit", label: "Deposit and balance", icon: <Coins /> }]} />
      </div>
      <div className="mt-2 space-y-0.5">
        {s.pay === "full" ? (
          <Property icon={<Repeat />} label="Repeat">
            <Select<Every | typeof ONCE> className={quiet} ariaLabel="Repeat" value={s.repeat ?? ONCE} onChange={(v) => patch({ repeat: v === ONCE ? null : v })} options={[{ value: ONCE, label: "One-time" }, ...(Object.keys(REPEATS) as Every[]).map((v) => ({ value: v, label: REPEATS[v].label }))]} />
          </Property>
        ) : (
          <>
            <Property icon={<Percent />} label="Deposit">
              <Select className={quiet} ariaLabel="Deposit" value={s.percent} onChange={(percent) => patch({ percent })} options={[...new Set([...SPLITS, s.percent])].sort((a, b) => a - b).map((n) => ({ value: n, label: `${n}%`, hint: total ? money(split(total, n).deposit) : undefined }))} />
            </Property>
            {terms}
            <Property icon={<CheckSquare />} label="Balance due">
              <Select className={quiet} ariaLabel="Balance due" value={s.balance} onChange={(v) => { patch({ balance: v, ...(v === "done" ? { balance_on: null } : {}) }); if (v === "date" && !s.balance_on) setOpen(true); }} options={[{ value: "done", label: "On completion" }, { value: "date", label: "On a date" }]} />
            </Property>
            {s.balance === "date" ? (
              <Property icon={<Calendar />} label="Balance date" error={late ? `${fmtDay(from, { year: true })} or later` : undefined}>
                <button ref={date} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={quiet}>
                  {s.balance_on ? <span className={late ? "text-danger" : ""}>{fmtDay(s.balance_on, { year: true })}</span> : <span className="text-faint">Date</span>}
                </button>
                {open ? <DateMenu anchor={date} label="Balance date" value={s.balance_on} onPick={(d) => { patch({ balance_on: d ? d.slice(0, 10) : null }); setOpen(false); }} onClose={() => setOpen(false)} onTab={() => setOpen(false)} /> : null}
              </Property>
            ) : null}
            {total ? (
              <Property icon={<Dollar />} label="Balance">
                <span className="px-2 py-1.5 tabular-nums">{money(balance)}</span>
              </Property>
            ) : null}
          </>
        )}
        {s.pay === "full" ? terms : null}
        <TaxRow bp={s.tax_bp} onChange={(tax_bp) => patch({ tax_bp })} />
      </div>
    </Section>
  );
}

// After it's sent --------------------------------------------------------------------------------------------------------

/** What an email about an invoice is called in its history. */
const EMAIL: Record<string, string> = { invoice: "Invoice", invoice_reminder: "Reminder", invoice_failed: "Failed payment notice", receipt: "Receipt", processing: "Payment notice" };

function SentSale({ s, data, back, reload, duplicate }: Shared) {
  const { sb, ws } = useApp();
  const canMail = useMail();
  const router = useRouter();
  const ask = useBilling();
  const [busy, setBusy] = useState<"" | "charge" | "other">("");
  const [dialog, setDialog] = useState<{ kind: "paid" } | { kind: "refund"; payment: Payment } | null>(null);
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
  const { balance } = split(total, s.percent);
  /** The balance is still to come. */
  const waits = s.status === "sent" && s.pay === "deposit" && !stopped && !charges.some((c) => c.part === 2);
  const repeats = s.status === "sent" && s.repeat !== null && !stopped;
  const state = saleState({ status: s.status, pay: s.pay, repeat: s.repeat, stopped, failing: s.failed_on !== null }, charges, today);
  const person = s.companies.contacts.find((p) => p.id === s.contact_id);
  const card = s.last4 ? cardWords(s) : null;
  const link = saleLink(s.token);

  const run = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy("other");
    if (await what()) reload();
    setBusy("");
  };
  const rpc = (fn: string, done: string, body: object = {}) => run(async () => {
    const ok = await attempt(() => sb.rpc(fn, { p_id: s.id, ...body }));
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
  async function complete() {
    const usable = card && !s.needs_card;
    if (!(await askConfirm(`Charge the balance of ${money(balance)}?`, { body: usable ? `${card} will be charged now.` : canMail ? `${person?.name ?? s.companies.name} will receive a payment link by email.` : "The balance will be due on the payment link.", ok: usable ? "Charge balance" : "Request balance" }))) return;
    await charge({ complete: s.id }, canMail ? `Payment link sent to ${person?.email ?? s.companies.name}` : "Balance added to the payment link");
  }
  const remind = () => run(async () => {
    const r = await attempt(() => sb.rpc("sale_remind", { p_id: s.id }), "Couldn't send the email");
    if (r) notify(`Email sent to ${r.data as string}`);
    return r;
  });
  async function stop() {
    if (await askConfirm("End repeat payments?", { body: owed ? "What is due now stays due." : "No further payments will be charged.", ok: "End repeat", danger: true })) await rpc("sale_stop", "Repeat payments ended");
  }
  async function cancel() {
    const [what, body] = charges.some((c) => c.status === "paid") ? (waits ? ["balance", `The balance of ${money(balance)} will not be charged. The deposit is kept.`] : ["payment due", `${money(owed)} will no longer be due.`]) : ["invoice", "The client will no longer be able to pay it."];
    if (await askConfirm(`Cancel the ${what}?`, { body, ok: `Cancel ${what}`, cancel: "Keep", danger: true })) await rpc("sale_cancel", what === "invoice" ? "Invoice cancelled" : what === "balance" ? "Balance cancelled" : "Payment cancelled");
  }

  const emails = s.emails.filter((e) => e.state !== "skipped" && !e.kind.startsWith("team_")).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const last = emails.at(-1);
  const lost = owed > 0 && last && ["failed", "bounced"].includes(last.state) ? last : null;
  // An email is written in the same moment as what it's about, and comes after it.
  const when = (x: { at: string; mail?: boolean }) => Date.parse(x.at) + (x.mail ? 60_000 : 0);
  const steps = [
    { at: s.created_at, text: "Created", icon: <FileIcon /> },
    { at: s.sent_at, text: "Sent", icon: <Send /> },
    { at: s.viewed_at, text: "Viewed", icon: <Eye /> },
    { at: s.completed_at, text: "Work completed", icon: <CheckSquare /> },
    { at: s.stopped_at, text: s.status === "void" ? "Cancelled" : s.repeat ? "Repeat payments ended" : "Balance cancelled", icon: <StopSquare /> },
    ...charges.map((c) => ({ at: c.paid_at, text: `${partName(s.pay, c.part)} received`, icon: c.payments ? <MethodIcon kind={c.payments.kind} /> : <Banknote /> })),
    ...emails.map((e) => ({ mail: true, at: e.sent_at ?? e.created_at, text: ["failed", "bounced"].includes(e.state) ? `Not delivered to ${e.to_email}` : `${EMAIL[e.kind] ?? "Email"} to ${e.to_email}`, icon: ["failed", "bounced"].includes(e.state) ? <CircleAlert /> : <Mail /> })),
  ].filter((x): x is { at: string; text: string; icon: React.JSX.Element; mail?: boolean } => Boolean(x.at)).sort((a, b) => when(a) - when(b));

  return (
    <Page
      back={back}
      icon={<Receipt size={14} />}
      title={`Invoice ${s.number}`}
      badge={<Badge tone={state.tone}>{state.label}</Badge>}
      flush
      actions={
        <>
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              { label: "Client page", icon: <ExternalLink size={14} />, onClick: () => void window.open(link, "_blank", "noopener") },
              ...(canMail && owed ? [{ label: "Send reminder", icon: <Bell size={14} />, onClick: () => void remind() }] : []),
              ...(admin && owed ? [{ label: "Record payment", icon: <Banknote size={14} />, onClick: () => setDialog({ kind: "paid" }) }] : []),
              { label: "Duplicate", icon: <Copy size={14} />, onClick: duplicate },
              ...(admin && repeats ? [{ label: "End repeat", icon: <StopSquare size={14} />, danger: true, onClick: () => void stop() }] : []),
              ...(admin && s.status === "sent" && (owed || waits) ? [{ label: charges.some((c) => c.status === "paid") ? (waits ? "Cancel balance" : "Cancel payment due") : "Cancel invoice", icon: <Ban size={14} />, danger: true, onClick: () => void cancel() }] : []),
            ]}
          />
          {s.status === "void" ? null : (
            <Button variant={owed ? "primary" : "ghost"} onClick={() => void copyLink(link, owed ? "Payment link copied" : "Link copied")}>
              <LinkIcon size={14} /> {owed ? "Copy payment link" : "Copy link"}
            </Button>
          )}
          {admin && waits ? (
            <Button variant={owed ? "ghost" : "primary"} busy={busy === "charge"} onClick={() => void complete()}>
              <CheckSquare size={14} /> Mark complete
            </Button>
          ) : null}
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
                    const [label, tone] = chargeState(s, c, s.pay, today);
                    const p = c.payments;
                    return (
                      <li key={c.id} className="flex items-start gap-2 py-2.5">
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-medium">{partName(s.pay, c.part)}</span>
                            <Badge tone={tone}>{label}</Badge>
                          </span>
                          <span className="mt-0.5 block wrap-anywhere text-muted">
                            {c.status === "due" ? `Due ${fmtDay(c.due_on, { year: true })}` : c.status === "processing" && p?.expected_on ? `Expected ${fmtDay(p.expected_on, { year: true })}` : c.paid_at ? fmtDay(c.paid_at, { year: true }) : fmtDay(c.due_on, { year: true })}
                            {methodWords(c) ? `, ${methodWords(c)}` : ""}
                          </span>
                        </span>
                        <span className="pt-0.5 tabular-nums">{money(c.amount)}</span>
                        <Menu
                          label={`Actions for ${partName(s.pay, c.part).toLowerCase()} ${c.number}`}
                          icon={<MoreHorizontal size={16} />}
                          items={[
                            { label: "Download PDF", icon: <Download size={14} />, onClick: () => saveFile(`/i/${c.token}`) },
                            ...(p?.receipt_url && p.state === "paid" ? [{ label: "Stripe receipt", icon: <Receipt size={14} />, onClick: () => void window.open(p.receipt_url!, "_blank", "noopener") }] : []),
                            ...(admin && p && p.state === "paid" && !p.disputed && p.refunded < p.amount ? [{ label: "Refund", icon: <Undo size={14} />, danger: true, onClick: () => setDialog({ kind: "refund", payment: p }) }] : []),
                          ]}
                        />
                      </li>
                    );
                  })}
                  {waits || (repeats && s.next_on) ? (
                    <li className="flex items-start gap-2 py-2.5 text-muted">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{waits ? "Balance" : "Next payment"}</span>
                        <span className="mt-0.5 block">{waits && !s.next_on ? "On completion" : fmtDay(s.next_on!, { year: true })}</span>
                      </span>
                      <span className="pt-0.5 pr-8 tabular-nums">{money(waits ? balance : total)}</span>
                    </li>
                  ) : null}
                </ul>
              </Section>
              <Section icon={<User />} label="Client">
                <Facts rows={[[<Building key="c" />, s.companies.name], [<User key="p" />, person?.name ?? null], [<Mail key="e" />, person?.email ?? null], [<MethodIcon key="m" kind={s.kind} />, card ? `${card}${s.needs_card ? ", declined" : ""}` : null]]} />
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
      {dialog?.kind === "paid" ? <PaidDialog title={`Payment of invoice ${s.number}`} amount={money(owed)} save={async (how) => { const ok = await attempt(() => sb.rpc("sale_record", { p_id: s.id, p_what: how })); if (ok) notify("Payment recorded"); reload(); return Boolean(ok); }} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "refund" ? <RefundDialog p={dialog.payment} ask={ask} onDone={() => { setDialog(null); reload(); }} onClose={() => setDialog(null)} /> : null}
    </Page>
  );
}
