"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ListOrdered, Calendar, CalendarCheck, CalendarClock, CircleDashed, CreditCard, Dollar, Hash, Plus, Receipt, Shapes } from "../Icons";
import { applyView, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Button, ErrorNote, Loading, must, Page, TabNav, useApp, useLoad, Badge, type Tone } from "../ui";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { todayIn, type Line } from "@/lib/quotes";
import type { Plan } from "@/lib/plans";
import { REPEATS, saleState, saleSums, type Repeat } from "@/lib/sales";
import { cardWords, INVOICE, INVOICE_LABELS, invoiceState, methodWords, type Card, type Invoice } from "./payBits";
import { attempt, NewQuote } from "./quoteBits";
import { chargeState, makeSale, type Sale, type SaleCharge } from "./saleBits";
import { blank, clientColumn, day } from "./shared";
import { deleteLater, useHidden } from "../Undo";

const TABS = [
  { value: "invoices", href: "/invoices", label: "Invoices", icon: <Receipt size={14} /> },
  { value: "scheduled", href: "/invoices/scheduled", label: "Scheduled", icon: <CalendarClock size={14} /> },
] as const;
type Tab = (typeof TABS)[number]["value"];

function Frame({ tab, toolbar, children }: { tab: Tab; toolbar: React.ReactNode; children: React.ReactNode }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  useEffect(() => { for (const t of TABS) if (t.value !== tab) router.prefetch(t.href); }, [router, tab]);
  return (
    <Page
      icon={<Receipt size={14} />}
      title="Invoices"
      flush
      actions={<Button onClick={() => setAdding(true)}><Plus size={14} /> New invoice</Button>}
      toolbar={toolbar}
      tabs={<TabNav<Tab> look="line" label="Invoices" value={tab} onChange={(t) => t !== tab && router.push(TABS.find((x) => x.value === t)!.href)} tabs={[...TABS]} />}
    >
      {children}
      {adding ? <NewQuote noun="invoice" make={makeSale} onClose={() => setAdding(false)} onMade={(id) => router.push(`/invoices/${id}`)} /> : null}
    </Page>
  );
}

// Every invoice -----------------------------------------------------------------------------------------------------------

type Client = RecordName & { billing: { failed_on: string | null } | null };
type Part = Pick<Sale, "id" | "status" | "plan" | "repeat" | "stopped_at" | "failed_on" | "lines" | "tax_bp">;
type Saved = Omit<Invoice, "status"> & { status: Invoice["status"]; part: number; companies: Client | null; sales: Part | null };
type Row = { id: string; companies: RecordName | null; number: number | null; amount: number; currency: string; type: string; state: readonly [string, Tone, string?]; due: string | null; paid: string | null; method: string | null; open: string; draft: boolean; void: boolean };
const TYPES: [string, Tone][] = [["One-time", "gray"], ["Payment plan", "violet"], ["Repeat", "sky"], ["Agreement", "green"]];

/** One row per invoice number: every payment of a plan is one invoice. */
function rowsOf(list: Saved[], today: string): Row[] {
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const i of list) {
    const s = i.sales;
    const base = { id: i.id, companies: i.companies, number: i.number, currency: i.currency, due: i.due_on, paid: i.paid_at, method: methodWords(i), draft: false, void: i.status === "void" };
    if (!s) {
      rows.push({ ...base, amount: i.amount, type: "Agreement", state: invoiceState(i, Boolean(i.companies?.billing?.failed_on)), open: `/clients/${i.companies?.id}/billing` });
      continue;
    }
    const open = `/invoices/${s.id}`;
    if (!s.plan.length) {
      rows.push({ ...base, amount: i.amount, type: s.repeat ? "Repeat" : "One-time", state: chargeState(s, i as SaleCharge, today), open });
      continue;
    }
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const parts = list.filter((x) => x.sales?.id === s.id) as SaleCharge[];
    const live = parts.filter((c) => c.status !== "void");
    const paid = live.filter((c) => c.status === "paid");
    // With its other payments cancelled, an invoice is what was charged.
    const amount = s.status === "void" || !s.stopped_at ? saleSums(s.lines, s.tax_bp).total : live.reduce((n, c) => n + c.amount, 0);
    const sum = saleState({ status: s.status, parts: s.plan.length, repeat: null, stopped: Boolean(s.stopped_at), failing: Boolean(s.failed_on) }, live, today);
    const odd = sum.label === "Paid" ? paid.map((c) => invoiceState(c, false)).find(([label]) => label !== "Paid") : undefined;
    const late = live.find((c) => c.status === "due") ?? live.at(-1) ?? i;
    rows.push({ ...base, amount, type: "Payment plan", state: odd ?? [sum.label, sum.tone, sum.words], due: late.due_on, paid: sum.label === "Paid" ? (paid.at(-1)?.paid_at ?? null) : null, method: methodWords(paid.at(-1) ?? i), void: s.status === "void", open });
  }
  return rows;
}

/** Every invoice, newest first: the ones the agency writes, and the ones its agreements make by themselves. */
export function InvoicesScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const today = todayIn(ws.timezone);
  const list = useLoad(
    async () => {
      const [made, drafts] = await Promise.all([
        allRows<Saved>((a, b) => sb.from("invoices").select(`${INVOICE}, part, companies(id, name, billing(failed_on)), sales(id, status, plan, repeat, stopped_at, failed_on, lines, tax_bp)`).eq("workspace_id", ws.id).order("number", { ascending: false }).order("part").range(a, b)),
        allRows<{ id: string; lines: Line[]; tax_bp: number; currency: string; plan: Plan; repeat: Repeat | null; companies: RecordName }>((a, b) => sb.from("sales").select("id, lines, tax_bp, currency, plan, repeat, companies(id, name)").eq("workspace_id", ws.id).eq("status", "draft").order("created_at", { ascending: false }).order("id").range(a, b)),
      ]);
      return [...drafts.map((s): Row => ({ id: s.id, companies: s.companies, number: null, amount: saleSums(s.lines, s.tax_bp).total, currency: s.currency, type: s.plan.length ? "Payment plan" : s.repeat ? "Repeat" : "One-time", state: ["Draft", "gray"], due: null, paid: null, method: null, open: `/invoices/${s.id}`, draft: true, void: false })), ...rowsOf(made, today)];
    },
    `${ws.id}:invoices`,
    `scr:${ws.id}:invoices3`,
  );
  const v = useViews(sb, ws.id, "invoice", { base: { calc: { amount: "sum" } } });
  const columns: Column<Row>[] = [
    { ...clientColumn<Row>(), first: true },
    { key: "number", label: "Number", type: "number", icon: <Hash size={13} />, get: (i) => i.number, render: (i) => (i.number ? <span className="text-muted tabular-nums">{i.number}</span> : blank) },
    { key: "amount", label: "Amount", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (i) => Number(fromMinor(i.amount, i.currency)), sumAs: (i) => (i.void || i.draft ? null : Number(fromMinor(i.amount, i.currency))), render: (i) => <span className="tabular-nums">{formatMoney(i.amount, i.currency)}</span> },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: INVOICE_LABELS.map(([label]) => label), tones: Object.fromEntries(INVOICE_LABELS), get: (i) => i.state[0], render: (i) => <Badge tone={i.state[1]}>{i.state[2] ?? i.state[0]}</Badge> },
    { key: "type", label: "Type", type: "select", icon: <Shapes size={13} />, options: TYPES.map(([t]) => t), tones: Object.fromEntries(TYPES), get: (i) => i.type, render: (i) => <span className="text-body">{i.type}</span> },
    { key: "due", label: "Due date", type: "date", icon: <Calendar size={13} />, get: (i) => i.due, render: (i) => day(i.due) ?? blank },
    { key: "paid", label: "Payment date", type: "date", icon: <CalendarCheck size={13} />, get: (i) => i.paid, render: (i) => day(i.paid) ?? blank },
    { key: "method", label: "Payment method", type: "text", width: 190, icon: <CreditCard size={13} />, get: (i) => i.method, render: (i) => i.method ?? blank },
  ];
  const all = list.data?.filter((i) => !hidden.has(i.id));
  const rows = all ? applyView(all, columns, v.config) : null;
  return (
    <Frame tab="invoices" toolbar={<ViewBar columns={columns} v={v} base={all} count={rows?.length} noun="invoices" />}>
      {list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} />
        </div>
      ) : null}
      {!all || !rows ? (
        list.error ? null : <Loading shape="table" />
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="invoices"
          onOpen={(i) => router.push(i.open)}
          onDelete={
            all.some((i) => i.draft)
              ? (ids) => {
                  // Only drafts go: a sent one has a number, and maybe money.
                  const go = all.filter((i) => i.draft && ids.includes(i.id)).map((i) => i.id);
                  if (go.length) deleteLater(`Deleted ${go.length} ${go.length === 1 ? "draft" : "drafts"}`, go, async () => { await attempt(() => sb.from("sales").delete().in("id", go).select("id"), "Couldn't delete it"); });
                }
              : undefined
          }
          deleteNote="Sent invoices are kept."
        />
      )}
    </Frame>
  );
}

// What's still to come ------------------------------------------------------------------------------------------------------

type Next = { id: string; what: "monthly" | "later" | Repeat | "plan" | "usage"; /** Which payment of a plan, of how many, and its name. */ part?: number; of?: number; payment?: string; company: string; name: string; sale?: string; number?: number; day: string | null; amount: number; currency: string; last?: boolean; card: Card | null };
type NextRow = Next & { companies: RecordName };
const WHAT: Record<Next["what"], [string, Tone]> = { monthly: ["Services", "green"], later: ["Services", "green"], month: [REPEATS.month.label, "sky"], quarter: [REPEATS.quarter.label, "sky"], year: [REPEATS.year.label, "sky"], plan: ["Payment plan", "violet"], usage: ["Variable amount", "amber"] };

/** Every payment that will be charged by itself, soonest first, and those waiting for work to be complete. */
export function ScheduledScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const list = useLoad(async () => (must(await sb.rpc("scheduled", { p_ws: ws.id })) as Next[]).map((n): NextRow => ({ ...n, id: `${n.what === "monthly" ? "m" : "s"}${n.id}`, companies: { id: n.company, name: n.name } })), `${ws.id}:scheduled`, `scr:${ws.id}:scheduled`);
  const v = useViews(sb, ws.id, "scheduled", { base: { calc: { amount: "sum" } } });
  const when = (n: Next) => (n.day ? day(n.day)! : "On completion");
  const columns: Column<NextRow>[] = [
    { ...clientColumn<NextRow>(), first: true },
    { key: "day", label: "Date", type: "date", icon: <Calendar size={13} />, get: (n) => n.day, render: (n) => (n.day ? when(n) : <span className="text-muted">{when(n)}</span>) },
    { key: "amount", label: "Amount", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (n) => Number(fromMinor(n.amount, n.currency)), render: (n) => <span className="tabular-nums">{formatMoney(n.amount, n.currency)}</span> },
    { key: "what", label: "Type", type: "select", icon: <Shapes size={13} />, options: Object.values(WHAT).map(([label]) => label), tones: Object.fromEntries(Object.values(WHAT)), get: (n) => WHAT[n.what][0], render: (n) => <Badge tone={WHAT[n.what][1]}>{n.last ? "Final payment" : WHAT[n.what][0]}</Badge> },
    { key: "payment", label: "Payment", type: "text", icon: <ListOrdered size={13} />, get: (n) => n.payment ?? null, render: (n) => (n.payment ? <span className="wrap-anywhere tabular-nums">{n.of ? <>{n.payment === `Payment ${n.part}` ? "" : `${n.payment}, `}{n.part} of {n.of}</> : n.payment}</span> : blank) },
    { key: "number", label: "Invoice", type: "number", icon: <Hash size={13} />, get: (n) => n.number ?? null, render: (n) => (n.number ? <span className="text-muted tabular-nums">{n.number}</span> : blank) },
    { key: "method", label: "Payment method", type: "text", width: 190, icon: <CreditCard size={13} />, get: (n) => (n.card ? cardWords(n.card) : "Payment link"), render: (n) => (n.card ? cardWords(n.card) : <span className="text-muted">Payment link</span>) },
  ];
  const all = list.data;
  const rows = all ? applyView(all, columns, v.config) : null;
  return (
    <Frame tab="scheduled" toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="payments" />}>
      {list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} />
        </div>
      ) : null}
      {!all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun="payments" onOpen={(n) => router.push(n.sale ? `/invoices/${n.sale}` : `/clients/${n.company}/billing`)} />}
    </Frame>
  );
}
