"use client";

import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { HoldButton } from "../HoldButton";
import { Ban, Banknote, Calendar, CalendarCheck, CircleAlert, CircleDashed, CreditCard, Dollar, Download, ExternalLink, Hash, Hourglass, LinkIcon, Mail, MoreHorizontal, Package, Pause, Pencil, Play, Receipt, Refresh, Repeat, StopSquare, Trash, Undo } from "../Icons";
import { Modal } from "../Overlay";
import { saveFile } from "../QuotePaper";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Sheet } from "../Sheet";
import { Badge, Button, Empty, ErrorNote, Field, IconButton, Loading, Property, Section, Segmented, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { METHODS } from "@/lib/openBill";
import { todayIn, type Line } from "@/lib/quotes";
import { plainError } from "@/lib/retry";
import { billLink, cardWords, INVOICE, InvoiceBadge, MethodIcon, methodWords, type Invoice, type Payment } from "./payBits";
import { attempt, copyLink } from "./quoteBits";
import { MoneyInput } from "./QuoteLines";
import { blank } from "./shared";

type Part = { quote_id: string; lines: Line[]; tax_bp: number; ended_on: string | null };
type Billing = { status: "active" | "paused" | "ended"; ending: boolean; monthly: number; currency: string; next_on: string; started_on: string; min_until: string | null; token: string; failed_on: string | null; retry_on: string | null; failure: string | null; needs_card: boolean; billing_parts: Part[]; billing_changes: { quote_id: string; line: string; price: number }[] };
type Loaded = { emails: { to_email: string; state: string }[]; billing: Billing | null; cards: { kind: "card" | "bank"; brand: string; last4: string; exp_month: number | null; exp_year: number | null } | null; invoices: Invoice[] };
type Dialog = { kind: "price"; quote: string; line: Line } | { kind: "end" } | { kind: "paid"; invoice: Invoice } | { kind: "refund"; payment: Payment };
type Run = (fn: string, body: object, done: string) => Promise<boolean>;

/** What a client pays each month, how it's going, and every invoice. Owners and admins change it; members read. */
export function BillingTab({ id, name, onChanged }: { id: string; name: string; onChanged: () => void }) {
  const { sb, ws, session } = useApp();
  const emailed = useMail();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const rec = useLoad(async () => {
    const { data, error } = await sb
      .from("companies")
      .select(`emails(to_email, state), billing(status, ending, monthly, currency, next_on, started_on, min_until, token, failed_on, retry_on, failure, needs_card, billing_parts(quote_id, lines, tax_bp, ended_on, created_at), billing_changes(quote_id, line, price)), cards(kind, brand, last4, exp_month, exp_year), invoices(${INVOICE})`)
      .eq("id", id)
      .eq("workspace_id", ws.id)
      .eq("billing.billing_changes.state", "open")
      .eq("emails.kind", "card_failed")
      .neq("emails.state", "skipped")
      .order("created_at", { referencedTable: "emails", ascending: false })
      .limit(1, { referencedTable: "emails" })
      .order("number", { referencedTable: "invoices", ascending: false })
      .single();
    if (error) throw new Error(error.message);
    return data as unknown as Loaded;
  }, `billing:${id}`);
  const admin = ws.role !== "member";
  if (!rec.data) return rec.error ? <ErrorNote message={rec.error} /> : <Loading />;
  const { billing: b, cards, invoices } = rec.data;
  if (!b && !invoices.length) return <Empty compact figure="plot" title="No billing yet" />;

  const refresh = () => {
    rec.reload();
    onChanged();
  };
  const run: Run = async (fn, body, done) => {
    const ok = await attempt(() => sb.rpc(fn, body));
    if (ok) notify(done);
    refresh();
    return Boolean(ok);
  };
  const ask = async (body: object): Promise<{ state?: string; error?: string }> => {
    try {
      const res = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) });
      return await res.json();
    } catch {
      return { error: "Connection problem. Please try again." };
    }
  };
  const copyBill = () => copyLink(billLink(b!.token), "Billing link copied");
  async function retry() {
    if (busy) return;
    setBusy(true);
    const a = await ask({ retry: id });
    setBusy(false);
    notify(a.state === "paid" ? "Payment received" : a.state === "processing" ? "Payment processing" : a.state === "pending" ? "Payment confirmation pending" : plainError(a.error, "Payment service unavailable. Please try again."));
    refresh();
  }
  async function pause() {
    if (await askConfirm(`Pause billing for “${name}”?`, { body: "No payments until billing resumes. Skipped months are not charged later.", ok: "Pause" })) await run("billing_pause", { p_company: id }, "Billing paused");
  }
  async function resume() {
    const ok = await attempt(() => sb.rpc("billing_resume", { p_company: id }));
    if (ok) notify(`Billing resumed. Next payment: ${fmtDay(ok.data as string, { year: true })}`);
    refresh();
  }

  const owed = invoices.filter((i) => i.status === "open");
  const failing = Boolean(b?.failed_on);
  const told = rec.data.emails[0];
  const parts = (b?.billing_parts ?? []).filter((p) => !p.ended_on);
  const waiting = b?.billing_changes[0];
  const count = parts.reduce((n, p) => n + p.lines.length, 0);
  const money = (n: number) => formatMoney(n, b?.currency ?? ws.currency);
  const value = "px-2 py-1.5 wrap-anywhere";
  return (
    <div className="space-y-8">
      {b && b.status !== "ended" && b.needs_card && !owed.length ? (
        <section role="alert" aria-label="Payment method required" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-danger-soft px-4 py-3">
          <CircleAlert size={18} className="text-danger" />
          <p className="min-w-0 flex-1 basis-56 font-medium">New payment method required</p>
          <Button onClick={() => void copyBill()}>
            <LinkIcon size={14} /> Copy billing link
          </Button>
        </section>
      ) : null}
      {b && failing && owed.length ? (
        <section role="alert" aria-label="Failed payment" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-danger-soft px-4 py-3">
          <CircleAlert size={18} className="text-danger" />
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-medium">{money(owed.reduce((n, i) => n + i.amount, 0))} unpaid</p>
            <p className="wrap-anywhere text-body">
              {b.failure}. {b.status === "paused" ? "Attempts paused." : b.needs_card ? "New payment method required." : b.retry_on ? `Next attempt: ${fmtDay(b.retry_on)}.` : "No further attempts."}
            </p>
            {told ? (
              <p className="mt-1 flex items-center gap-1.5 wrap-anywhere text-muted">
                <Mail size={14} /> {["failed", "bounced"].includes(told.state) ? `Not delivered to ${told.to_email}` : `Payment link emailed to ${told.to_email}`}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {admin && !b.needs_card && b.status !== "paused" ? (
              <Button variant="ghost" className="!bg-panel" busy={busy} onClick={() => void retry()}>
                <Refresh size={14} /> Try again
              </Button>
            ) : null}
            <Button onClick={() => void copyBill()}>
              <LinkIcon size={14} /> Copy payment link
            </Button>
          </div>
        </section>
      ) : null}
      {b ? (
        <Section
          icon={<Repeat />}
          label="Monthly billing"
          actions={
            <Menu
              label="Billing actions"
              icon={<MoreHorizontal size={16} />}
              items={[
                { label: "Copy billing link", icon: <LinkIcon size={14} />, onClick: () => void copyBill() },
                { label: "Client page", icon: <ExternalLink size={14} />, onClick: () => void window.open(billLink(b.token), "_blank", "noopener") },
                ...(admin && b.status === "active" ? [{ label: "Pause", icon: <Pause size={14} />, onClick: () => void pause() }] : []),
                ...(admin && b.status === "paused" ? [{ label: "Resume", icon: <Play size={14} />, onClick: () => void resume() }] : []),
                ...(admin && b.ending ? [{ label: "Keep billing", icon: <Undo size={14} />, onClick: () => void run("billing_keep", { p_company: id }, "Billing continues") }] : []),
                ...(admin && b.status !== "ended" ? [{ label: "End billing", icon: <StopSquare size={14} />, danger: true, onClick: () => setDialog({ kind: "end" }) }] : []),
              ]}
            />
          }
        >
          <div className="mt-1 space-y-0.5">
            <Property icon={<Dollar />} label="Monthly total">
              <span className={`${value} font-medium tabular-nums`}>{money(b.monthly)}</span>
            </Property>
            <Property icon={b.status === "active" ? <Calendar /> : b.status === "paused" ? <Pause /> : <StopSquare />} label={b.status !== "active" ? "Status" : b.ending ? "Final payment" : "Next payment"}>
              <span className={value}>{b.status === "active" ? fmtDay(b.next_on, { year: true }) : b.status === "paused" ? "Paused" : "Ended"}</span>
            </Property>
            <Property icon={<MethodIcon kind={cards?.kind} />} label="Payment method">
              <span className={value}>{cards ? `${cardWords(cards)}${cards.exp_year ? `, expires ${String(cards.exp_month).padStart(2, "0")}/${cards.exp_year}` : ""}` : "None"}</span>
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
      {count ? (
        <Section icon={<Package />} label="Monthly services" count={count}>
          <ul className="mt-1 divide-y divide-line-light">
            {parts.flatMap((p) =>
              p.lines.map((l) => {
                const next = waiting?.quote_id === p.quote_id && waiting.line === l.id ? waiting : null;
                return (
                  <li key={`${p.quote_id}${l.id}`} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                    <span className="min-w-0 flex-1 basis-40 font-medium wrap-anywhere">
                      {l.name}
                      {l.qty > 1 ? <span className="font-normal text-muted"> × {l.qty}</span> : null}
                    </span>
                    {next ? (
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone="amber">Approval pending: {money(next.price * l.qty)}</Badge>
                        <Button variant="plain" onClick={() => void copyBill()}>
                          <LinkIcon size={14} /> Copy link
                        </Button>
                        {admin ? (
                          <Button variant="plain" onClick={() => void run("billing_price_cancel", { p_company: id }, "Price change cancelled")}>
                            Cancel
                          </Button>
                        ) : null}
                      </span>
                    ) : null}
                    <span className="tabular-nums">{money(l.price * l.qty)}/mo</span>
                    {admin ? (
                      <span className="flex">
                        <IconButton label={`Price of ${l.name}`} onClick={() => setDialog({ kind: "price", quote: p.quote_id, line: l })}>
                          <Pencil size={14} />
                        </IconButton>
                        <IconButton
                          label={`Remove ${l.name}`}
                          onClick={async () => {
                            if (await askConfirm(`Remove “${l.name}”?`, { body: "Effective with the next payment.", ok: "Remove", danger: true })) await run("billing_price", { p_quote: p.quote_id, p_line: l.id, p_price: null }, "Service removed");
                          }}
                        >
                          <Trash size={14} />
                        </IconButton>
                      </span>
                    ) : null}
                  </li>
                );
              }),
            )}
          </ul>
        </Section>
      ) : null}
      <Section icon={<Receipt />} label="Invoices" count={invoices.length || undefined}>
        <Sheet
          label="Invoices"
          min={620}
          cols={[{ label: "Invoice", icon: <Hash />, width: 104 }, { label: "Amount", icon: <Dollar />, right: true, width: 128 }, { label: "Due date", icon: <Calendar /> }, { label: "Status", icon: <CircleDashed /> }, { label: "Payment method", icon: <CreditCard /> }, { label: "Actions", hideLabel: true, width: 48 }]}
          rows={invoices.map((i) => {
            const p = i.payments;
            const due = i.status === "open" || i.status === "held";
            const decide = (what: string, done: string) => void run("invoice_decide", { p_id: i.id, p_what: what }, done);
            return {
              key: i.id,
              cells: [
                <span key="n" className="tabular-nums">{i.number}</span>,
                <span key="a" className="font-medium tabular-nums">{formatMoney(i.amount, i.currency)}</span>,
                <span key="d">
                  {fmtDay(i.due_on, { year: true })}
                  {i.status === "processing" && p?.expected_on ? <span className="block text-[12px] text-muted">Expected {fmtDay(p.expected_on, { year: true })}</span> : null}
                </span>,
                <InvoiceBadge key="s" i={i} failing={failing} />,
                i.status !== "processing" && methodWords(i) ? (
                  <span key="m" className="flex items-center gap-1.5">
                    {p ? <MethodIcon kind={p.kind} size={14} className="text-faint" /> : <Banknote size={14} className="text-faint" />} {methodWords(i)}
                  </span>
                ) : (
                  blank
                ),
                  <Menu
                    key="x"
                    label={`Actions for invoice ${i.number}`}
                    icon={<MoreHorizontal size={16} />}
                    items={[
                      { label: "Download PDF", icon: <Download size={14} />, onClick: () => saveFile(`/i/${i.token}`) },
                      ...(p?.receipt_url && p.state === "paid" ? [{ label: "Stripe receipt", icon: <Receipt size={14} />, onClick: () => void window.open(p.receipt_url!, "_blank", "noopener") }] : []),
                      ...(admin && i.status === "held" ? [{ label: "Charge client", icon: <CreditCard size={14} />, onClick: () => decide("charge", "Invoice added to the next charge") }] : []),
                      ...(admin && due ? [{ label: "Record payment", icon: <Banknote size={14} />, onClick: () => setDialog({ kind: "paid", invoice: i }) }] : []),
                      ...(admin && due
                        ? [{ label: "Cancel invoice", icon: <Ban size={14} />, danger: true, onClick: async () => { if (await askConfirm(`Cancel invoice ${i.number}?`, { body: "The client will not be charged for it.", ok: "Cancel invoice", cancel: "Keep", danger: true })) decide("void", "Invoice cancelled"); } }]
                        : []),
                      ...(admin && p && p.state === "paid" && !p.disputed && p.refunded < p.amount ? [{ label: "Refund", icon: <Undo size={14} />, danger: true, onClick: () => setDialog({ kind: "refund", payment: p }) }] : []),
                    ]}
                  />,
              ],
            };
          })}
        />
      </Section>
      {dialog?.kind === "price" ? <PriceDialog {...dialog} currency={b!.currency} run={run} onLink={emailed ? null : () => void copyBill()} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "end" ? <EndDialog b={b!} id={id} today={todayIn(ws.timezone)} run={run} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "paid" ? <PaidDialog invoice={dialog.invoice} run={run} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "refund" ? <RefundDialog p={dialog.payment} ask={ask} onDone={() => { setDialog(null); refresh(); }} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

const Cancel = ({ onClose }: { onClose: () => void }) => (
  <Button variant="ghost" onClick={onClose}>
    Cancel
  </Button>
);

function PriceDialog({ quote, line, currency, run, onLink, onClose }: { quote: string; line: Line; currency: string; run: Run; onLink: (() => void) | null; onClose: () => void }) {
  const [price, setPrice] = useState(line.price);
  const [busy, setBusy] = useState(false);
  const up = price > line.price;
  async function save() {
    if (busy || price === line.price) return;
    setBusy(true);
    if (await run("billing_price", { p_quote: quote, p_line: line.id, p_price: price }, up ? (onLink ? "Approval requested" : "Approval request sent by email") : "Price changed")) {
      // The client approves it on their billing page, so without emails that link is what the agency needs next.
      if (up) onLink?.();
      return onClose();
    }
    setBusy(false);
  }
  return (
    <Modal title="Price change" onClose={onClose} submit locked={busy} footer={<><Cancel onClose={onClose} /><Button busy={busy} disabled={price === line.price} onClick={() => void save()}>{up ? <>{onLink ? <LinkIcon size={14} /> : <Mail size={14} />} Request approval</> : <><Pencil size={14} /> Change price</>}</Button></>}>
      <Field icon={<Dollar />} label={line.qty > 1 ? `${line.name}, monthly price each` : `${line.name}, monthly price`}>
        <MoneyInput value={price} currency={currency} label="Monthly price" onChange={setPrice} />
      </Field>
      <p className="mt-3 flex items-center gap-2 text-muted">
        {up ? <Hourglass size={14} /> : <Calendar size={14} />} {up ? "Client approval required. The current price stays until then." : "Effective with the next payment"}
      </p>
    </Modal>
  );
}

function EndDialog({ b, id, today, run, onClose }: { b: Billing; id: string; today: string; run: Run; onClose: () => void }) {
  const [now, setNow] = useState(b.status === "paused");
  const [busy, setBusy] = useState(false);
  const [y, m, d] = (b.min_until ?? today).split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  const left = Math.max(0, (y - ty) * 12 + m - tm + (d > td ? 1 : 0));
  async function end() {
    setBusy(true);
    if (await run("billing_end", { p_company: id, p_now: now }, now ? "Billing ended" : `Final payment: ${fmtDay(b.next_on, { year: true })}`)) return onClose();
    setBusy(false);
  }
  return (
    <Modal title="End billing" onClose={onClose} locked={busy} footer={<><Cancel onClose={onClose} /><HoldButton busy={busy} onDone={() => void end()}><StopSquare size={14} /> Hold to end billing</HoldButton></>}>
      {b.status === "active" ? <Segmented value={now ? "now" : "next"} onChange={(v: "now" | "next") => setNow(v === "now")} options={[{ value: "next", label: "After next payment" }, { value: "now", label: "Immediately" }]} /> : null}
      <div className="mt-3 space-y-0.5">
        <Property icon={<Calendar />} label="Final payment">
          <span className="px-2 py-1.5">{now ? "None" : `${formatMoney(b.monthly, b.currency)} on ${fmtDay(b.next_on, { year: true })}`}</span>
        </Property>
        <Property icon={<Hourglass />} label="Minimum term">
          <span className="px-2 py-1.5">{left ? `${left} ${left === 1 ? "month" : "months"} remaining` : "Complete"}</span>
        </Property>
      </div>
    </Modal>
  );
}

function PaidDialog({ invoice, run, onClose }: { invoice: Invoice; run: Run; onClose: () => void }) {
  const [how, setHow] = useState("transfer");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    if (await run("invoice_decide", { p_id: invoice.id, p_what: how }, `Invoice ${invoice.number} paid`)) return onClose();
    setBusy(false);
  }
  return (
    <Modal title={`Payment of invoice ${invoice.number}`} onClose={onClose} submit locked={busy} footer={<><Cancel onClose={onClose} /><Button busy={busy} onClick={() => void save()}><Banknote size={14} /> Record {formatMoney(invoice.amount, invoice.currency)}</Button></>}>
      <Field icon={<Banknote />} label="Payment method">
        <Select ariaLabel="Payment method" value={how} onChange={setHow} options={(["transfer", "check", "cash"] as const).map((v) => ({ value: v as string, label: METHODS[v] }))} />
      </Field>
    </Modal>
  );
}

function RefundDialog({ p, ask, onDone, onClose }: { p: Payment; ask: (body: object) => Promise<{ state?: string; error?: string }>; onDone: () => void; onClose: () => void }) {
  const most = p.amount - p.refunded;
  // One id for this dialog, so pressing twice or trying again after a lost connection is still one refund.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(most);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bad = amount < 1 || amount > most;
  async function give() {
    if (busy) return;
    if (bad) return setError(`Amount between ${formatMoney(1, p.currency)} and ${formatMoney(most, p.currency)} required`);
    setBusy(true);
    setError("");
    const a = await ask({ refund: { id, payment: p.id, amount } });
    if (a.state === "done") {
      notify(`${formatMoney(amount, p.currency)} refunded`);
      return onDone();
    }
    setBusy(false);
    setError(plainError(a.error, "Payment service unavailable. Please try again."));
  }
  return (
    <Modal title="Refund" onClose={onClose} submit locked={busy} footer={<><Cancel onClose={onClose} /><Button variant="danger" busy={busy} onClick={() => void give()}><Undo size={14} /> Refund {bad ? "" : formatMoney(amount, p.currency)}</Button></>}>
      <Field icon={<Dollar />} label={`Amount, up to ${formatMoney(most, p.currency)}`}>
        <MoneyInput value={amount} currency={p.currency} label="Refund amount" strict onChange={(n) => { setAmount(n); setId(crypto.randomUUID()); setError(""); }} />
      </Field>
      <p className="mt-3 flex items-center gap-2 text-muted">
        <MethodIcon kind={p.kind} size={14} /> {`Returned to ${p.last4 ? cardWords(p) : "the payment method"}${p.kind === "bank" ? " within a few business days" : ""}`}
      </p>
      {error ? <div className="mt-3"><ErrorNote message={error} /></div> : null}
    </Modal>
  );
}
