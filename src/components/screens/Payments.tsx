"use client";

import { useRouter } from "next/navigation";
import { Calculator, Calendar, CalendarClock, CircleDashed, CreditCard, Dollar, LinkIcon, Receipt } from "../Icons";
import { applyView, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Button, ErrorNote, Loading, Page, useApp, useLoad } from "../ui";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { cardWords, PAYMENT, PAYMENT_STATES, PaymentBadge, paymentState, type Payment } from "./payBits";
import { useStripeAccount } from "./SettingsStripe";
import { blank, clientColumn, day } from "./shared";

type Row = Payment & { companies: RecordName | null; invoices: { number: number }[] };

const numbers = (p: Row) => p.invoices.map((i) => i.number).sort((a, b) => a - b).join(", ") || null;

/** Every payment clients have made, newest first. */
export function PaymentsScreen() {
  const { sb, ws, session } = useApp();
  const owner = ws.role === "owner";
  const stripe = useStripeAccount({ sb, id: ws.id, token: session.access_token, owner });
  const router = useRouter();
  const list = useLoad(
    () => allRows<Row>((a, b) => sb.from("payments").select(`${PAYMENT}, companies(id, name), invoices(number)`).eq("workspace_id", ws.id).order("paid_at", { ascending: false }).order("id").range(a, b)),
    `${ws.id}:payments`,
    `scr:${ws.id}:payments`,
  );
  // Only agencies with variable prices see their page.
  const variable = useLoad(async () => (await sb.from("usages").select("id").eq("workspace_id", ws.id).limit(1)).data?.length ?? 0, `${ws.id}:any-usage`);
  const v = useViews(sb, ws.id, "payment", { base: { calc: { amount: "sum" } } });
  const columns: Column<Row>[] = [
    { ...clientColumn<Row>(), first: true },
    { key: "amount", label: "Amount", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (p) => Number(fromMinor(p.amount, p.currency)), sumAs: (p) => (p.state === "paid" && !p.disputed ? Number(fromMinor(p.amount - p.refunded, p.currency)) : null), render: (p) => <span className="tabular-nums">{formatMoney(p.amount, p.currency)}</span> },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: PAYMENT_STATES.map(([label]) => label), tones: Object.fromEntries(PAYMENT_STATES), get: (p) => paymentState(p)[0], render: (p) => <PaymentBadge p={p} /> },
    { key: "paid", label: "Date", type: "date", icon: <Calendar size={13} />, get: (p) => p.paid_at, render: (p) => day(p.paid_at) },
    { key: "expected", label: "Expected", type: "date", icon: <CalendarClock size={13} />, hide: true, get: (p) => (p.state === "processing" ? p.expected_on : null), render: (p) => (p.state === "processing" ? day(p.expected_on) : blank) },
    { key: "invoice", label: "Invoice", type: "text", icon: <Receipt size={13} />, get: numbers, render: (p) => (numbers(p) ? <span className="tabular-nums wrap-anywhere">{numbers(p)}</span> : blank) },
    { key: "card", label: "Payment method", type: "text", icon: <CreditCard size={13} />, get: (p) => (p.last4 ? cardWords(p) : null), render: (p) => (p.last4 ? cardWords(p) : blank) },
    { key: "refunded", label: "Refunded", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, hide: true, get: (p) => Number(fromMinor(p.refunded, p.currency)) || null, render: (p) => (p.refunded ? <span className="tabular-nums">{formatMoney(p.refunded, p.currency)}</span> : blank) },
  ];
  const all = list.data;
  const rows = all ? applyView(all, columns, v.config) : null;
  // Nothing can be paid before this.
  const connect = owner && stripe.rec.data && !stripe.account?.details_submitted;
  return (
    <Page icon={<CreditCard size={14} />} title="Payments" flush actions={connect ? <Button busy={stripe.busy} onClick={() => void stripe.connect()}><LinkIcon size={14} /> Connect Stripe</Button> : variable.data ? <Button variant="ghost" onClick={() => router.push("/payments/variable")}><Calculator size={14} /> Variable amounts</Button> : null} toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="payments" />}>
      {list.error || stripe.error ? (
        <div className="p-4">
          <ErrorNote message={list.error || stripe.error} />
        </div>
      ) : null}
      {!all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun="payments" onOpen={(p) => p.companies && router.push(`/clients/${p.companies.id}/billing`)} />}
    </Page>
  );
}
