"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Calendar, CalendarCheck, CircleDashed, CreditCard, Dollar, Hash, Plus, Receipt } from "../Icons";
import { applyView, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Button, ErrorNote, Loading, Page, useApp, useLoad } from "../ui";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { INVOICE, INVOICE_LABELS, InvoiceBadge, invoiceState, methodWords, type Invoice } from "./payBits";
import { NewQuote } from "./quoteBits";
import { blank, clientColumn, day } from "./shared";

type Row = Invoice & { companies: (RecordName & { billing: { failed_on: string | null } | null }) | null };
const failing = (i: Row) => Boolean(i.companies?.billing?.failed_on);

/** Every invoice, newest first. The app makes them all, one at signing and one each month, so a new one starts as a quote. */
export function InvoicesScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const list = useLoad(
    () => allRows<Row>((a, b) => sb.from("invoices").select(`${INVOICE}, companies(id, name, billing(failed_on))`).eq("workspace_id", ws.id).order("number", { ascending: false }).range(a, b)),
    `${ws.id}:invoices`,
    `scr:${ws.id}:invoices`,
  );
  const v = useViews(sb, ws.id, "invoice", { base: { calc: { amount: "sum" } } });
  const columns: Column<Row>[] = [
    { ...clientColumn<Row>(), first: true },
    { key: "number", label: "Number", type: "number", icon: <Hash size={13} />, get: (i) => i.number, render: (i) => <span className="text-muted tabular-nums">{i.number}</span> },
    { key: "amount", label: "Amount", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (i) => Number(fromMinor(i.amount, i.currency)), sumAs: (i) => (i.status === "void" ? null : Number(fromMinor(i.amount, i.currency))), render: (i) => <span className="tabular-nums">{formatMoney(i.amount, i.currency)}</span> },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: INVOICE_LABELS.map(([label]) => label), tones: Object.fromEntries(INVOICE_LABELS), get: (i) => invoiceState(i, failing(i))[0], render: (i) => <InvoiceBadge i={i} failing={failing(i)} /> },
    { key: "due", label: "Date", type: "date", icon: <Calendar size={13} />, get: (i) => i.due_on, render: (i) => day(i.due_on) },
    { key: "paid", label: "Payment date", type: "date", icon: <CalendarCheck size={13} />, get: (i) => i.paid_at, render: (i) => day(i.paid_at) ?? blank },
    { key: "method", label: "Payment method", type: "text", width: 190, icon: <CreditCard size={13} />, get: methodWords, render: (i) => methodWords(i) ?? blank },
  ];
  const all = list.data;
  const rows = all ? applyView(all, columns, v.config) : null;
  return (
    <Page icon={<Receipt size={14} />} title="Invoices" flush actions={<Button onClick={() => setAdding(true)}><Plus size={14} /> New quote</Button>} toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="invoices" />}>
      {list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} />
        </div>
      ) : null}
      {!all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun="invoices" onOpen={(i) => i.companies && router.push(`/clients/${i.companies.id}/billing`)} />}
      {adding ? <NewQuote onClose={() => setAdding(false)} onMade={(id) => router.push(`/quotes/${id}`)} /> : null}
    </Page>
  );
}
