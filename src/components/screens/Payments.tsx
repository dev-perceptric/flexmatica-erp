"use client";

import { useRouter } from "next/navigation";
import { Calendar, CircleDashed, CreditCard, Dollar, FileIcon } from "../Icons";
import { applyView, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Empty, ErrorNote, Loading, Page, useApp, useLoad } from "../ui";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { cardWords, PAYMENT, PAYMENT_STATES, PaymentBadge, paymentState, type Payment } from "./payBits";
import { blank, clientColumn, day } from "./shared";

type Row = Payment & { companies: RecordName | null; quotes: { number: number; title: string } | null };

/** Every payment clients have made, newest first. */
export function PaymentsScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const list = useLoad(
    () => allRows<Row>((a, b) => sb.from("payments").select(`${PAYMENT}, companies(id, name), quotes(number, title)`).eq("workspace_id", ws.id).order("paid_at", { ascending: false }).order("id").range(a, b)),
    `${ws.id}:payments`,
    `scr:${ws.id}:payments`,
  );
  const v = useViews(sb, ws.id, "payment");
  const columns: Column<Row>[] = [
    { ...clientColumn<Row>(), first: true },
    { key: "amount", label: "Amount", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (p) => Number(fromMinor(p.amount, p.currency)), render: (p) => <span className="tabular-nums">{formatMoney(p.amount, p.currency)}</span> },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: PAYMENT_STATES.map(([label]) => label), tones: Object.fromEntries(PAYMENT_STATES), get: (p) => paymentState(p)[0], render: (p) => <PaymentBadge p={p} /> },
    { key: "paid", label: "Date", type: "date", icon: <Calendar size={13} />, get: (p) => p.paid_at, render: (p) => day(p.paid_at) },
    { key: "quote", label: "Quote", type: "text", icon: <FileIcon size={13} />, get: (p) => (p.quotes ? `${p.quotes.number} ${p.quotes.title}` : null), render: (p) => (p.quotes ? <span className="wrap-anywhere"><span className="text-muted tabular-nums">{p.quotes.number}</span> {p.quotes.title}</span> : blank) },
    { key: "card", label: "Payment method", type: "text", icon: <CreditCard size={13} />, get: (p) => (p.last4 ? cardWords(p) : null), render: (p) => (p.last4 ? cardWords(p) : blank) },
    { key: "refunded", label: "Refunded", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, hide: true, get: (p) => Number(fromMinor(p.refunded, p.currency)) || null, render: (p) => (p.refunded ? <span className="tabular-nums">{formatMoney(p.refunded, p.currency)}</span> : blank) },
  ];
  const all = list.data;
  const rows = all ? applyView(all, columns, v.config) : null;
  const none = all?.length === 0;
  return (
    <Page icon={<CreditCard size={14} />} title="Payments" flush toolbar={none ? undefined : <ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="payments" />}>
      {list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} />
        </div>
      ) : null}
      {none ? <Empty figure="plot" title="No payments yet" /> : !all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun="payments" onOpen={(p) => p.companies && router.push(`/clients/${p.companies.id}/billing`)} />}
    </Page>
  );
}
