"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { HoldButton } from "../HoldButton";
import { Ban, Banknote, Bell, Calculator, Calendar, CalendarCheck, CircleAlert, CircleDashed, CreditCard, Dollar, Download, ExternalLink, Hash, Hourglass, LinkIcon, Mail, MoreHorizontal, Package, Pause, Pencil, Play, Receipt, Refresh, Repeat, StopSquare, Trash, Trending, Undo } from "../Icons";
import { Modal } from "../Overlay";
import { saveFile, EVERY_ICON } from "../QuotePaper";
import { Menu } from "../RecordBits";
import { Sheet } from "../Sheet";
import { Badge, Button, Empty, ErrorNote, Field, IconButton, Loading, Property, Section, Segmented, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { roomOf, todayIn, type Line, BOX, EVERY_LABEL, SHORT, sumWords } from "@/lib/quotes";
import { rateWords } from "@/lib/rates";
import { partName } from "@/lib/plans";
import { firstCharge, percent } from "@/lib/raises";
import { billLink, cardWords, INVOICE, InvoiceBadge, MethodIcon, methodWords, type Invoice, type Payment } from "./payBits";
import { Cancel, chargeWords, PaidDialog, RefundDialog, useBilling, useFreed } from "./moneyBits";
import { attempt, copyLink } from "./quoteBits";
import { LOST, LostNote, lostOf, lostWords } from "./sentBits";
import { chargeState, type Sale, type SaleCharge } from "./saleBits";
import { MoneyInput } from "./QuoteLines";
import { partRepeats, partTotals, running } from "./raiseBits";
import { RenewDialog } from "./RenewDialog";
import { AmountBar, AmountRow, USAGE, UsageRow, useAmounts, type OwnUsage, type Usage } from "./usageBits";
import { blank } from "./shared";

type Part = { quote_id: string; lines: Line[]; tax_bp: number; monthly: number; from_on: string; pending: boolean; yearly_bp: number; raise_on: string | null; told_on: string | null; ended_on: string | null };
type Change = { state: "open" | "approved"; from_on: string | null; items: { quote: string; line: string; price: number }[] };
type Billing = { status: "active" | "paused" | "ended"; ending: boolean; monthly: number; paid_to: string | null; currency: string; next_on: string; started_on: string; min_until: string | null; token: string; paused_why: "dispute" | null; failed_on: string | null; retry_on: string | null; failure: string | null; needs_card: boolean; billing_parts: Part[]; anchor: number; billing_changes: Change[] };
type Loaded = { usages: (Usage & { invoices: { status: string } })[]; told: { to_email: string; state: string }[]; proofs: { id: string; kind: string; to_email: string; state: string; created_at: string }[]; billing: Billing | null; cards: { kind: "card" | "bank"; brand: string; last4: string; exp_month: number | null; exp_year: number | null } | null; invoices: (Invoice & { part: number; sales: Pick<Sale, "id" | "plan" | "failed_on"> | null })[] };
type Dialog = { kind: "price"; quote: string; line: Line } | { kind: "renew" } | { kind: "end" } | { kind: "paid"; invoice: Invoice } | { kind: "refund"; payment: Payment };
type Run = (fn: string, body: object, done: string) => Promise<boolean>;

/** What a client pays each month, how it's going, and every invoice. Owners and admins change it; members read. */
export function BillingTab({ id, name, onChanged }: { id: string; name: string; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const ask = useBilling();
  const freed = useFreed();
  const router = useRouter();
  const emailed = useMail();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const rec = useLoad(async () => {
    const { data, error } = await sb
      .from("companies")
      .select(`usages(${USAGE}, invoices!usages_invoice_id_fkey(status)), told:emails(to_email, state), proofs:emails(id, kind, to_email, state, created_at), billing(status, ending, monthly, paid_to, currency, next_on, started_on, min_until, token, paused_why, failed_on, retry_on, failure, needs_card, anchor, billing_parts(quote_id, lines, tax_bp, monthly, from_on, pending, yearly_bp, raise_on, told_on, ended_on, created_at), billing_changes(state, from_on, items)), cards(kind, brand, last4, exp_month, exp_year), invoices(${INVOICE}, part, sales(id, plan, failed_on))`)
      .eq("id", id)
      .eq("workspace_id", ws.id)
      .in("billing.billing_changes.state", ["open", "approved"])
      .is("billing.billing_changes.applied_at", null)
      // Two looks at one table: both need a name of their own, or their conditions get mixed up.
      .eq("told.kind", "card_failed")
      .neq("told.state", "skipped")
      .order("created_at", { referencedTable: "told", ascending: false })
      .limit(1, { referencedTable: "told" })
      // Receipts for the monthly payments. A quote's and an invoice's are on their own page.
      .in("proofs.kind", ["receipt", "refund"])
      .is("proofs.quote_id", null)
      .is("proofs.sale_id", null)
      .neq("proofs.state", "skipped")
      .order("created_at", { referencedTable: "proofs", ascending: false })
      .limit(6, { referencedTable: "proofs" })
      .order("from_on", { referencedTable: "usages", ascending: false })
      .limit(24, { referencedTable: "usages" })
      .order("number", { referencedTable: "invoices", ascending: false })
      .order("part", { referencedTable: "invoices" })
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
    const ok = await attempt(() => freed("collection", id, () => sb.rpc(fn, body)));
    if (ok) notify(done);
    refresh();
    return Boolean(ok);
  };
  const remind = async () => {
    const r = await attempt(() => sb.rpc("billing_remind", { p_company: id }), "Couldn't send the email");
    if (r) notify(`Email sent to ${r.data as string}`);
    refresh();
  };
  const copyBill = () => copyLink(billLink(b!.token), "Billing link copied");
  async function retry() {
    if (busy) return;
    setBusy(true);
    const a = await ask({ retry: id });
    setBusy(false);
    notify(chargeWords(a));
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
  const told = rec.data.told[0];
  const lost = lostOf([...rec.data.proofs].reverse(), false);
  const parts = running(b?.billing_parts ?? []) as Part[];
  const waiting = b?.billing_changes[0];
  const renewal = b?.billing_parts.find((p) => p.pending && !p.ended_on);
  const yearly = parts.filter((p) => p.yearly_bp);
  // The first charge a change counts for.
  const starts = (from: string | null) => fmtDay(from ? firstCharge(b!.next_on, from, b!.anchor) : b!.next_on, { year: true });
  const room = parts.reduce((n, p) => n + roomOf(p.lines, p.tax_bp), 0);
  const usages = rec.data.usages.filter((u) => u.state !== "open" || !["void", "held"].includes(u.invoices.status));
  const repeats = b ? partRepeats(parts, b.next_on) : [];
  // A month with only free services isn't a payment, so the first one with an amount is the next.
  const nextSum = repeats.reduce((n, r) => n + (r.on === b!.next_on ? r.amount : 0), 0);
  const free = b && !nextSum && !b.ending ? repeats.filter((r) => r.on && r.amount).sort((x, y) => x.on!.localeCompare(y.on!))[0] : undefined;
  const count = parts.reduce((n, p) => n + p.lines.length, 0);
  const money = (n: number) => formatMoney(n, b?.currency ?? ws.currency);
  const value = "px-2 py-1.5 wrap-anywhere";
  return (
    <div className="space-y-8">
      {lost ? <LostNote lost={lost} client={id} reload={refresh} /> : null}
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
                <Mail size={14} /> {LOST.includes(told.state) ? lostWords(told) : `Payment link emailed to ${told.to_email}`}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {admin && !b.needs_card && b.status !== "paused" ? (
              <Button variant="ghost" className="!bg-panel" busy={busy} onClick={() => void retry()}>
                <Refresh size={14} /> Try again
              </Button>
            ) : null}
            {emailed && b.failure ? (
              <Button variant="ghost" className="!bg-panel" onClick={() => void remind()}>
                <Bell size={14} /> Send reminder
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
          label="Recurring billing"
          actions={
            <Menu
              label="Billing actions"
              icon={<MoreHorizontal size={16} />}
              items={[
                { label: "Copy billing link", icon: <LinkIcon size={14} />, onClick: () => void copyBill() },
                ...(b.status !== "ended" && parts.length && !renewal ? [{ label: "Renew", icon: <Repeat size={14} />, onClick: () => setDialog({ kind: "renew" }) }] : []),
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
            {repeats.map((r) => (
              <Property key={`${r.every}${r.on}`} icon={EVERY_ICON[r.every]} label={BOX[r.every].total}>
                <span className={`${value} tabular-nums`}><span className="font-medium">{money(r.amount)}</span>{r.every === "month" ? (room ? <span className="text-muted"> minimum, up to {money(r.amount + room)}</span> : null) : b.status === "active" && !b.ending ? <span className="text-muted">, next {fmtDay(r.on!, { year: true })}</span> : null}</span>
              </Property>
            ))}
            <Property icon={b.status === "active" ? <Calendar /> : b.status === "paused" ? <Pause /> : <StopSquare />} label={b.status !== "active" ? "Status" : b.ending ? "Final payment" : "Next payment"}>
              <span className={`${value} tabular-nums`}>{b.status === "active" ? <>{repeats.length > 1 && !b.ending ? `${money(free?.amount ?? nextSum)} on ` : ""}{fmtDay(free?.on ?? b.next_on, { year: true })}</> : b.status === "paused" ? (b.paused_why ? "Paused because of a dispute" : "Paused") : b.paid_to && b.paid_to >= todayIn(ws.timezone) ? `Ends ${fmtDay(b.paid_to, { year: true })}` : "Ended"}</span>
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
            {renewal ? (
              <Property icon={<Repeat />} label="Renewal">
                <span className={`${value} flex flex-wrap items-center gap-x-2`}>
                  <Badge tone="green">Signed</Badge> <span className="tabular-nums">{sumWords(partTotals([renewal]), money)} from {starts(renewal.from_on)}</span>
                </span>
              </Property>
            ) : null}
            {yearly.map((p) => (
              <Property key={p.quote_id} icon={<Trending />} label="Yearly increase">
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className={value}>
                    {percent(p.yearly_bp)}{yearly.length > 1 || parts.length > 1 ? ` on ${p.lines.map((l) => l.name).join(", ")}` : ""}, next {starts(p.raise_on)}
                  </span>
                  {admin ? (
                    <Button variant="plain" onClick={async () => { if (await askConfirm("Remove the yearly increase?", { body: "It can only be added again with a new agreement.", ok: "Remove", danger: true })) await run("billing_yearly_stop", { p_quote: p.quote_id }, "Yearly increase removed"); }}>
                      Remove
                    </Button>
                  ) : null}
                </span>
              </Property>
            ))}
          </div>
        </Section>
      ) : null}
      {count ? (
        <Section icon={<Package />} label="Services" count={count}>
          <ul className="mt-1 divide-y divide-line-light">
            {parts.flatMap((p) =>
              p.lines.map((l) => {
                const next = waiting?.items.find((i) => i.quote === p.quote_id && i.line === l.id);
                const agreed = waiting?.state === "approved";
                return (
                  <li key={`${p.quote_id}${l.id}`} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                    <span className="min-w-0 flex-1 basis-32 font-medium wrap-anywhere">
                      {l.name}
                      {l.qty > 1 ? <span className="font-normal text-muted"> × {l.qty}</span> : null}
                      {l.rate ? <span className="block text-[12px] font-normal text-muted tabular-nums">{rateWords({ price: l.price, rate: l.rate }, b!.currency)}</span> : null}
                    </span>
                    {next ? (
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone={agreed ? "green" : "amber"}>{agreed ? `${money(next.price * l.qty)} from ${starts(waiting!.from_on)}` : `Approval pending: ${money(next.price * l.qty)}`}</Badge>
                        {agreed ? null : (
                          <Button variant="plain" onClick={() => void copyBill()}>
                            <LinkIcon size={14} /> Copy link
                          </Button>
                        )}
                        {admin ? (
                          <Button variant="plain" aria-label={`Cancel the price change of ${l.name}`} onClick={async () => { if (waiting!.items.length < 2 || (await askConfirm("Cancel this price change?", { body: `It covers ${waiting!.items.length} services.`, ok: "Cancel change", cancel: "Keep" }))) await run("billing_price_cancel", { p_company: id }, "Price change cancelled"); }}>
                            Cancel
                          </Button>
                        ) : null}
                      </span>
                    ) : null}
                    <span className="tabular-nums">{l.rate ? <span className="text-muted">From </span> : null}{money(l.price * l.qty)}{SHORT[l.every]}</span>
                    {admin ? (
                      <span className="flex">
                        {l.rate ? null : (
                          <IconButton label={`Price of ${l.name}`} onClick={() => setDialog({ kind: "price", quote: p.quote_id, line: l })}>
                            <Pencil size={14} />
                          </IconButton>
                        )}
                        <IconButton
                          label={`Remove ${l.name}`}
                          onClick={async () => {
                            if (await askConfirm(`Remove “${l.name}”?`, { body: `Effective with the next ${l.every === "month" ? "" : `${EVERY_LABEL[l.every].toLowerCase()} `}payment.`, ok: "Remove", danger: true })) await run("billing_price", { p_quote: p.quote_id, p_line: l.id, p_price: null }, "Service removed");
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
      {b && usages.length ? <ClientAmounts rows={usages.map((u) => ({ ...u, companies: { id, name, billing: b } }))} reload={refresh} /> : null}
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
                <span key="n" className="tabular-nums">
                  {i.number}
                  {i.sales?.plan.length ? <span className="block text-[12px] wrap-anywhere text-muted">{partName(i.sales.plan, i.part)}</span> : null}
                </span>,
                <span key="a" className="font-medium tabular-nums">{formatMoney(i.amount, i.currency)}</span>,
                <span key="d">
                  {fmtDay(i.due_on, { year: true })}
                  {i.status === "processing" && p?.expected_on ? <span className="block text-[12px] text-muted">Expected {fmtDay(p.expected_on, { year: true })}</span> : null}
                </span>,
                i.sales ? <Badge key="s" tone={chargeState(i.sales, i as SaleCharge, todayIn(ws.timezone))[1]}>{chargeState(i.sales, i as SaleCharge, todayIn(ws.timezone))[0]}</Badge> : <InvoiceBadge key="s" i={i} failing={failing} />,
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
                      ...(i.sales ? [{ label: "Open invoice", icon: <Receipt size={14} />, onClick: () => router.push(`/invoices/${i.sales!.id}`) }] : []),
                      { label: "Download PDF", icon: <Download size={14} />, onClick: () => saveFile(`/i/${i.token}`) },
                      ...(p?.receipt_url && p.state === "paid" ? [{ label: "Stripe receipt", icon: <Receipt size={14} />, onClick: () => void window.open(p.receipt_url!, "_blank", "noopener") }] : []),
                      ...(admin && i.status === "held" ? [{ label: "Charge client", icon: <CreditCard size={14} />, onClick: () => decide("charge", "Invoice added to the next charge") }] : []),
                      ...(admin && due ? [{ label: "Record payment", icon: <Banknote size={14} />, onClick: () => setDialog({ kind: "paid", invoice: i }) }] : []),
                      ...(admin && due
                        ? [{ label: "Cancel invoice", icon: <Ban size={14} />, danger: true, onClick: async () => { if (await askConfirm(`Cancel invoice ${i.number}?`, { body: "The client will not be charged for it.", ok: "Cancel invoice", cancel: "Keep", danger: true })) decide("void", "Invoice cancelled"); } }]
                        : []),
                      ...(admin && p && p.state === "paid" && !p.disputed && p.refunded < p.amount ? [{ label: "Refund", icon: <Undo size={14} />, danger: true, onClick: () => setDialog({ kind: "refund", payment: p }) }] : []),
                      ...(admin && !p && i.status === "paid" ? [{ label: "Undo recorded payment", icon: <Undo size={14} />, danger: true, onClick: async () => { if (await askConfirm(`Undo the payment of invoice ${i.number}?`, { body: i.sales ? "It will be due again. It is not charged automatically." : "The invoice goes on hold and can then be charged, recorded or cancelled.", ok: "Undo payment", danger: true })) await run("invoice_undo", { p_id: i.id }, "Payment undone"); } }] : []),
                    ]}
                  />,
              ],
            };
          })}
        />
      </Section>
      {dialog?.kind === "price" ? <PriceDialog {...dialog} currency={b!.currency} run={run} onLink={emailed ? null : () => void copyBill()} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "renew" ? <RenewDialog id={id} name={name} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "end" ? <EndDialog b={b!} id={id} today={todayIn(ws.timezone)} unpaid={invoices.filter((i) => i.status === "open" || (i.status === "held" && !i.sales))} run={run} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "paid" ? <PaidDialog title={`Payment of invoice ${dialog.invoice.number}`} amount={formatMoney(dialog.invoice.amount, dialog.invoice.currency)} today={todayIn(ws.timezone)} save={(how, on) => run("invoice_decide", { p_id: dialog.invoice.id, p_what: how, p_on: on }, `Invoice ${dialog.invoice.number} paid`)} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "refund" ? <RefundDialog p={dialog.payment} ask={ask} onDone={() => { setDialog(null); refresh(); }} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

/** What this client's variable prices came to: the months to fill in first, then the ones that are in. */
function ClientAmounts({ rows, reload }: { rows: OwnUsage[]; reload: () => void }) {
  const { ws } = useApp();
  const [all, setAll] = useState(false);
  const admin = ws.role !== "member";
  const open = rows.filter((u) => u.state === "open").reverse();
  const a = useAmounts(open, reload);
  const rest = rows.filter((u) => u.state !== "open");
  const shown = all ? rest : rest.slice(0, 6);
  return (
    <Section icon={<Calculator />} label="Variable amounts" count={rows.length}>
      <ul className="mt-1 divide-y divide-line-light">
        {open.map((u) => (admin ? <AmountRow key={u.id} u={u} a={a} /> : <UsageRow key={u.id} u={u} reload={reload} />))}
        {admin && a.filled.length ? <li className="py-2.5"><AmountBar a={a} /></li> : null}
        {shown.map((u) => <UsageRow key={u.id} u={u} reload={reload} />)}
      </ul>
      {rest.length > shown.length ? <Button variant="plain" className="-ml-2" onClick={() => setAll(true)}>Show all {rest.length}</Button> : null}
    </Section>
  );
}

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
      <Field icon={<Dollar />} label={line.qty > 1 ? `${line.name}, ${EVERY_LABEL[line.every].toLowerCase()} price each` : `${line.name}, ${EVERY_LABEL[line.every].toLowerCase()} price`}>
        <MoneyInput value={price} currency={currency} label={`${EVERY_LABEL[line.every]} price`} onChange={setPrice} />
      </Field>
      <p className="mt-3 flex items-center gap-2 text-muted">
        {up ? <Hourglass size={14} /> : <Calendar size={14} />} {up ? "Client approval required. The current price stays until then." : `Effective with the next ${line.every === "month" ? "" : `${EVERY_LABEL[line.every].toLowerCase()} `}payment`}
      </p>
    </Modal>
  );
}

function EndDialog({ b, id, today, unpaid, run, onClose }: { b: Billing; id: string; today: string; /** Made and not paid, those on hold too. */ unpaid: Invoice[]; run: Run; onClose: () => void }) {
  // The final payment is one more month. A quarter or a year that would begin isn't charged any more.
  const last = partTotals(running(b.billing_parts)).find((t) => t.every === "month")?.total ?? 0;
  const [now, setNow] = useState(b.status === "paused" || !last);
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const open = unpaid.filter((i) => i.status === "open").reduce((n, i) => n + i.amount, 0);
  const [y, m, d] = (b.min_until ?? today).split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  const left = Math.max(0, (y - ty) * 12 + m - tm + (d > td ? 1 : 0));
  async function end() {
    setBusy(true);
    if (await run("billing_end", { p_company: id, p_now: now, p_unpaid: now && !keep ? "cancel" : "keep" }, now ? "Billing ended" : `Final payment: ${fmtDay(b.next_on, { year: true })}`)) return onClose();
    setBusy(false);
  }
  return (
    <Modal title="End billing" onClose={onClose} locked={busy} footer={<><Cancel onClose={onClose} /><HoldButton busy={busy} onDone={() => void end()}><StopSquare size={14} /> Hold to end billing</HoldButton></>}>
      {b.status === "active" && last ? <Segmented value={now ? "now" : "next"} onChange={(v: "now" | "next") => setNow(v === "now")} options={[{ value: "next", label: "After next payment" }, { value: "now", label: "Immediately" }]} /> : null}
      <div className="mt-3 space-y-0.5">
        <Property icon={<Calendar />} label="Final payment">
          <span className="px-2 py-1.5">{now ? (keep && open ? `${formatMoney(open, b.currency)}, already due` : "None") : `${formatMoney(last, b.currency)} on ${fmtDay(b.next_on, { year: true })}`}</span>
        </Property>
        <Property icon={<Hourglass />} label="Minimum term">
          <span className="px-2 py-1.5">{left ? `${left} ${left === 1 ? "month" : "months"} remaining` : "Complete"}</span>
        </Property>
        {unpaid.map((i) => (
          <Property key={i.id} icon={<Receipt />} label={`Invoice ${i.number}`}>
            <span className="px-2 py-1.5 tabular-nums">{formatMoney(i.amount, i.currency)}, {i.status === "held" ? "on hold" : "unpaid"}</span>
          </Property>
        ))}
      </div>
      {now && unpaid.length ? (
        <div className="mt-3">
          <Segmented value={keep ? "keep" : "cancel"} onChange={(v: "keep" | "cancel") => setKeep(v === "keep")} options={[{ value: "keep", label: "Keep unpaid invoices" }, { value: "cancel", label: "Cancel unpaid invoices" }]} />
        </div>
      ) : null}
    </Modal>
  );
}
