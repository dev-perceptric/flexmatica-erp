"use client";

import { useTeamChoices } from "../FieldColumns";
import { useTimeReport } from "./Time";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Bars, CHART, Columns, type Bar, type Series } from "../Chart";
import { Building, Calendar, CalendarClock, ChartColumn, CheckSquare, CircleAlert, CircleDashed, Clock, Dollar, FileIcon, Hash, Hourglass, LayoutDashboard, Package, Repeat, Shapes, Trending, Users } from "../Icons";
import { applyView, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Avatar, Badge, CompanyChip, Empty, ErrorNote, Loading, must, Page, Segmented, Stat, StatStrip, TabNav, useApp, useLoad, type Tone } from "../ui";
import { areaOf, may } from "@/lib/roles";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { nameFromEmail } from "@/lib/names";
import {
  AGES, ageOf, ages, daysText, fromFirst, lengthText, median, monthLong, monthShort, percent, quoteMonths, RANGES, shareOf, shares,
  type ClientRow, type Clients, type Forecast, type ForecastRow, type QuoteRow, type Quotes, type QuoteState, type Range, type Revenue, type RevenueRow, type Unpaid, type UnpaidRow,
} from "@/lib/reports";
import { blank, STATUSES, statusOf } from "./shared";

const TABS = [
  { value: "revenue", href: "/reports", label: "Monthly revenue", icon: <Trending size={14} /> },
  { value: "quotes", href: "/reports/quotes", label: "Quotes", icon: <FileIcon size={14} /> },
  { value: "forecast", href: "/reports/forecast", label: "Forecast", icon: <CalendarClock size={14} /> },
  { value: "unpaid", href: "/reports/unpaid", label: "Unpaid", icon: <CircleAlert size={14} /> },
  { value: "clients", href: "/reports/clients", label: "Clients", icon: <Building size={14} /> },
  { value: "tasks", href: "/reports/tasks", label: "Tasks", icon: <CheckSquare size={14} /> },
  { value: "workload", href: "/reports/workload", label: "Workload", icon: <Users size={14} /> },
  { value: "time", href: "/reports/time", label: "Time", icon: <Clock size={14} /> },
  { value: "dashboards", href: "/reports/dashboards", label: "Dashboards", icon: <LayoutDashboard size={14} /> },
] as const;
type Tab = (typeof TABS)[number]["value"];

export function ReportTabs({ tab }: { tab: Tab }) {
  const router = useRouter();
  const can = useApp().ws.can;
  return <TabNav<Tab> look="line" label="Reports" value={tab} onChange={(t) => t !== tab && router.push(TABS.find((x) => x.value === t)!.href)} tabs={TABS.filter((t) => { const a = areaOf(t.href); return !a || may(can, a); })} />;
}

/** A report: its figures and one chart on top, then the list. The top keeps the width of the screen while a wide list scrolls under it. */
export function Frame({ tab, error, figures, controls, chart, bar, children }: { tab: Tab; error: string; figures: React.ReactNode; controls?: React.ReactNode; chart: React.ReactNode; bar: React.ReactNode; children: React.ReactNode }) {
  const router = useRouter();
  useEffect(() => { for (const t of TABS) if (t.value !== tab) router.prefetch(t.href); }, [router, tab]);
  return (
    <Page icon={<ChartColumn size={14} />} title="Reports" flush tabs={<ReportTabs tab={tab} />}>
      <div className="@container">
        <div className="w-max min-w-full">
          <div className="sticky left-0 w-[100cqw]">
            <div className="space-y-6 px-(--gutter) pt-4 pb-6 md:pt-6">
              {error ? <ErrorNote message={error} /> : null}
              {figures}
              {controls ? <div className="flex flex-wrap items-center justify-between gap-2">{controls}</div> : null}
              {chart}
            </div>
            <div className="flex min-h-10 flex-wrap items-center gap-2 border-y border-line bg-panel px-[calc(var(--gutter)-8px)] py-1">{bar}</div>
          </div>
          {children}
        </div>
      </div>
    </Page>
  );
}

export const Waiting = ({ tab, error }: { tab: Tab; error: string }) => (
  <Page icon={<ChartColumn size={14} />} title="Reports" tabs={<ReportTabs tab={tab} />}>
    {error ? <ErrorNote message={error} /> : <Loading />}
  </Page>
);

/** One report from the database. While another range loads, the one before stays. */
function useReport<T>(fn: string, months?: Range) {
  const { sb, ws } = useApp();
  return useLoad(async () => must(await sb.rpc(fn, { p_ws: ws.id, ...(months ? { p_months: months } : {}) })) as T, `${ws.id}:${fn}:${months ?? ""}`);
}
const Ranges = ({ value, onChange }: { value: Range; onChange: (r: Range) => void }) => <Segmented<`${Range}`> value={`${value}`} onChange={(v) => onChange(Number(v) as Range)} options={RANGES.map((r) => ({ value: `${r}` as `${Range}`, label: `${r} months` }))} />;

const clients = (n: number) => `${n} ${n === 1 ? "client" : "clients"}`;
/** For the axis: no cents, and short from ten thousand on. */
const axisMoney = (currency: string) => (n: number) => {
  const v = Number(fromMinor(Math.round(n), currency));
  return v.toLocaleString("en-US", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: Math.abs(v) >= 10_000 ? 1 : Math.abs(v) < 10 ? 2 : 0, ...(Math.abs(v) >= 10_000 ? { notation: "compact" } : {}) });
};
const signed = (n: number, currency: string) => (n ? `${n > 0 ? "+" : "−"}${formatMoney(Math.abs(n), currency)}` : formatMoney(0, currency));
const date = (iso: string | null) => (iso ? fmtDay(iso, { year: true }) : blank);

type Named = { id: string; name: string };
const nameColumn = <T extends Named>(): Column<T> => ({ key: "client", label: "Client", type: "text", first: true, width: 200, icon: <Building size={13} />, get: (r) => r.name, render: (r) => <CompanyChip name={r.name} /> });
const moneyColumn = <T,>(key: string, label: string, currency: string, get: (r: T) => number, more: Partial<Column<T>> = {}): Column<T> => ({
  key, label, type: "currency", currency, icon: <Dollar size={13} />, get: (r) => Number(fromMinor(get(r), currency)), render: (r) => (get(r) ? <span className="tabular-nums">{formatMoney(get(r), currency)}</span> : blank), ...more,
});

// Monthly revenue -------------------------------------------------------------------------------------------------------------

const KIND: Record<RevenueRow["kind"], { label: string; tone: Tone; color: string }> = {
  new: { label: "New", tone: "green", color: CHART.main },
  raised: { label: "Raised", tone: "brand", color: CHART.blue },
  lowered: { label: "Lowered", tone: "violet", color: CHART.violet },
  lost: { label: "Lost", tone: "red", color: CHART.red },
};
const KINDS = ["new", "raised", "lowered", "lost"] as const;

export function RevenueReport() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [range, setRange] = useState<Range>(12);
  const [show, setShow] = useState<"total" | "changes">("total");
  const { data, error } = useReport<Revenue>("report_revenue", range);
  const v = useViews(sb, ws.id, "report_revenue", { base: { calc: { change: "sum" } } });
  if (!data) return <Waiting tab="revenue" error={error} />;
  const { currency } = data;
  const months = fromFirst(data.months, (m) => m.total + m.new + m.raised + m.lowered + m.lost > 0);
  const now = data.months.at(-1)!;
  const sum = (k: RevenueRow["kind"]) => data.months.reduce((n, m) => n + m[k], 0);
  const base = data.rows.map((r) => ({ ...r, id: `${r.company}:${r.month}` }));
  type Row = (typeof base)[number];
  const columns: Column<Row>[] = [
    nameColumn<Row>(),
    { key: "month", label: "Month", type: "date", icon: <Calendar size={13} />, get: (r) => r.month, render: (r) => monthLong(r.month) },
    { key: "kind", label: "Type", type: "select", icon: <Shapes size={13} />, options: KINDS.map((k) => KIND[k].label), tones: Object.fromEntries(KINDS.map((k) => [KIND[k].label, KIND[k].tone])), get: (r) => KIND[r.kind].label, render: (r) => <Badge tone={KIND[r.kind].tone}>{KIND[r.kind].label}{r.paused ? " while paused" : ""}</Badge> },
    moneyColumn<Row>("change", "Change", currency, (r) => r.now - r.was, { render: (r) => <span className="font-medium tabular-nums">{signed(r.now - r.was, currency)}</span> }),
    moneyColumn<Row>("was", "Before", currency, (r) => r.was),
    moneyColumn<Row>("now", "After", currency, (r) => r.now),
  ];
  const rows = applyView(base, columns, v.config);
  const some = months.some((m) => m.total + m.new + m.raised + m.lowered + m.lost > 0);
  const series: Series[] = show === "total" ? [{ name: "Monthly revenue", color: CHART.main }] : KINDS.map((k) => ({ name: KIND[k].label, color: KIND[k].color, below: k === "lowered" || k === "lost" }));
  return (
    <Frame
      tab="revenue"
      error={error}
      figures={
        <StatStrip cols={5} className="max-md:[&>:first-child]:col-span-2">
          <Stat label="Monthly revenue" value={formatMoney(now.total, currency)} sub={`${clients(now.clients)}, before tax`} />
          {KINDS.map((k) => <Stat key={k} label={KIND[k].label} value={signed(k === "new" || k === "raised" ? sum(k) : -sum(k), currency)} sub={`Last ${range} months`} />)}
        </StatStrip>
      }
      controls={<><Ranges value={range} onChange={setRange} /><Segmented value={show} onChange={setShow} options={[{ value: "total", label: "Total" }, { value: "changes", label: "Changes" }]} /></>}
      chart={
        some ? (
          <Columns
            key={show}
            label={show === "total" ? "Monthly revenue at the end of each month" : "What changed monthly revenue, by month"}
            series={series}
            format={(n) => (show === "total" ? formatMoney(n, currency) : signed(n, currency))}
            axis={axisMoney(currency)}
            columns={months.map((m) => ({
              key: m.month, label: monthShort(m.month), title: monthLong(m.month), values: show === "total" ? [m.total] : KINDS.map((k) => m[k]),
              more: show === "total" ? [["Clients", String(m.clients)]] : [["Monthly revenue", formatMoney(m.total, currency)]],
            }))}
          />
        ) : <Empty compact figure="plot" title="No monthly revenue yet" />
      }
      bar={<ViewBar columns={columns} v={v} base={base} count={rows.length} noun="changes" />}
    >
      <ListTable columns={columns} base={base} rows={rows} v={v} noun="changes" onOpen={(r) => router.push(`/clients/${r.company}/billing`)} />
    </Frame>
  );
}

// Quotes ------------------------------------------------------------------------------------------------------------------------

const STATE: Record<QuoteState, { label: string; tone: Tone; color: string }> = {
  signed: { label: "Signed", tone: "green", color: CHART.main },
  pending: { label: "Pending", tone: "brand", color: CHART.blue },
  declined: { label: "Declined", tone: "amber", color: CHART.orange },
  expired: { label: "Expired", tone: "gray", color: CHART.rest },
};
const STATES = ["signed", "pending", "declined", "expired"] as const;
const GONE = "Former teammate";
const who = (r: QuoteRow) => (r.by ? nameFromEmail(r.by) : GONE);
const many = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export function QuotesReport() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [range, setRange] = useState<Range>(12);
  const [show, setShow] = useState<"month" | "person" | "service">("month");
  const { data, error } = useReport<Quotes>("report_quotes", range);
  const v = useViews(sb, ws.id, "report_quotes", { base: { calc: { monthly: "sum", once: "sum" } } });
  if (!data) return <Waiting tab="quotes" error={error} />;
  const base = data.rows;
  const all = shareOf(base);
  const won = base.filter((r) => r.state === "signed" && r.currency === data.currency);
  const days = median(base.flatMap((r) => (r.days == null ? [] : [r.days])));
  const money = (n: number) => formatMoney(n, data.currency);
  const worth = { monthly: won.reduce((n, r) => n + r.monthly, 0), once: won.reduce((n, r) => n + r.once, 0) };
  const columns: Column<QuoteRow>[] = [
    nameColumn<QuoteRow>(),
    { key: "number", label: "Quote", type: "number", icon: <Hash size={13} />, get: (r) => r.number, render: (r) => <span className="text-muted tabular-nums">{r.number}</span> },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: STATES.map((s) => STATE[s].label), tones: Object.fromEntries(STATES.map((s) => [STATE[s].label, STATE[s].tone])), get: (r) => STATE[r.state].label, render: (r) => <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge> },
    { key: "sent", label: "Sent", type: "date", icon: <Calendar size={13} />, get: (r) => r.sent, render: (r) => date(r.sent) },
    { key: "days", label: "Days to sign", type: "number", icon: <Clock size={13} />, get: (r) => r.days, render: (r) => (r.days == null ? blank : <span className="tabular-nums">{r.days}</span>) },
    { key: "person", label: "Created by", type: "select", icon: <Users size={13} />, options: [...new Set(base.map(who))].sort(), get: who, render: (r) => <span className="flex items-center gap-1.5"><Avatar label={who(r)} size={16} /><span className="wrap-anywhere">{who(r)}</span></span> },
    { key: "services", label: "Services", type: "text", width: 240, icon: <Package size={13} />, get: (r) => r.services.join(", ") || null, render: (r) => (r.services.length ? <span className="wrap-anywhere">{r.services.join(", ")}</span> : blank) },
    { key: "type", label: "Type", type: "select", icon: <Shapes size={13} />, options: ["New", "Renewal"], tones: { New: "gray", Renewal: "violet" }, get: (r) => (r.renewal ? "Renewal" : "New"), render: (r) => <Badge tone={r.renewal ? "violet" : "gray"}>{r.renewal ? "Renewal" : "New"}</Badge> },
    moneyColumn<QuoteRow>("monthly", "Monthly", data.currency, (r) => r.monthly, { render: (r) => (r.monthly ? <span className="tabular-nums">{formatMoney(r.monthly, r.currency)}</span> : blank) }),
    moneyColumn<QuoteRow>("once", "One-time", data.currency, (r) => r.once, { render: (r) => (r.once ? <span className="tabular-nums">{formatMoney(r.once, r.currency)}</span> : blank) }),
  ];
  const rows = applyView(base, columns, v.config);
  const only = (key: string, op: "is" | "contains", value: string) => v.setConfig({ ...v.config, filters: [...v.config.filters.filter((f) => f.key !== key), { key, op, value }] });
  const bars = (list: ReturnType<typeof shares>, open: (key: string) => void): Bar[] => list.map((s) => ({ key: s.key, label: s.key, value: s.share ?? 0, text: s.share == null ? "—" : percent(s.share), note: s.closed ? `${s.signed} of ${s.closed}` : `${s.sent} pending`, onOpen: () => open(s.key) }));
  return (
    <Frame
      tab="quotes"
      error={error}
      figures={
        <StatStrip cols={4}>
          <Stat label="Sent" value={all.sent} sub={`${all.sent - all.closed} pending`} />
          <Stat label="Signed" value={all.share == null ? "—" : percent(all.share)} sub={`${all.signed} of ${all.closed} closed`} />
          <Stat label="Time to sign" value={days == null ? "—" : days === 0 ? "Same day" : daysText(days)} sub="Median" />
          <Stat label="Signed value" value={money(worth.monthly)} sub={worth.once ? `Per month, and ${money(worth.once)} one-time` : "Per month"} />
        </StatStrip>
      }
      controls={<><Ranges value={range} onChange={setRange} /><Segmented value={show} onChange={setShow} options={[{ value: "month", label: "By month" }, { value: "person", label: "By person" }, { value: "service", label: "By service" }]} /></>}
      chart={
        !base.length ? <Empty compact figure="plot" title={`No quotes sent in the last ${range} months`} /> : show === "month" ? (
          <Columns
            label="Quotes by the month they were sent in"
            series={STATES.map((s) => ({ name: STATE[s].label, color: STATE[s].color }))}
            format={String}
            axis={(n) => (Number.isInteger(n) ? String(n) : "")}
            columns={fromFirst(quoteMonths(data), (m) => m.signed + m.pending + m.declined + m.expired > 0).map((m) => {
              const s = base.filter((r) => r.sent.slice(0, 7) === m.month.slice(0, 7));
              const { share, sent } = shareOf(s);
              return { key: m.month, label: monthShort(m.month), title: `${monthLong(m.month)}, ${many(sent, "quote")}`, values: STATES.map((k) => m[k]), more: share == null ? [] : [["Share signed", percent(share)]] };
            })}
          />
        ) : show === "person" ? <Bars label="Share signed by person" most={1} bars={bars(shares(base, (r) => [who(r)]), (k) => only("person", "is", k))} />
          : <Bars label="Share signed by service" most={1} bars={bars(shares(base, (r) => r.services), (k) => only("services", "contains", k))} />
      }
      bar={<ViewBar columns={columns} v={v} base={base} count={rows.length} noun="quotes" />}
    >
      <ListTable columns={columns} base={base} rows={rows} v={v} noun="quotes" onOpen={(r) => router.push(`/quotes/${r.id}`)} />
    </Frame>
  );
}

// Forecast ----------------------------------------------------------------------------------------------------------------------

const PARTS = [
  { key: "term", name: "Minimum term", color: CHART.main },
  { key: "open", name: "Ongoing", color: CHART.blue },
  { key: "once", name: "One-time", color: CHART.orange },
] as const;

export function ForecastReport() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const { data, error } = useReport<Forecast>("report_forecast");
  const v = useViews(sb, ws.id, "report_forecast", { base: { calc: { total: "sum", term: "sum", open: "sum", once: "sum" } } });
  if (!data) return <Waiting tab="forecast" error={error} />;
  const { currency } = data;
  const base = data.rows.map((r) => ({ ...r, id: r.company }));
  type Row = ForecastRow & { id: string };
  const sum = (k: "total" | "term" | "open" | "once" | "done") => data.rows.reduce((n, r) => n + r[k], 0);
  const total = sum("total");
  const done = sum("done");
  const part = (n: number) => (total ? `${percent(n / total)} of total` : "\u00a0");
  const columns: Column<Row>[] = [
    nameColumn<Row>(),
    moneyColumn<Row>("total", "Next 12 months", currency, (r) => r.total, { render: (r) => <span className="font-medium tabular-nums">{formatMoney(r.total, currency)}</span> }),
    ...PARTS.map((p) => moneyColumn<Row>(p.key, p.name, currency, (r) => r[p.key])),
    moneyColumn<Row>("done", "On completion", currency, (r) => r.done, { hide: !done }),
    { key: "next", label: "Next payment", type: "date", icon: <Calendar size={13} />, get: (r) => r.next, render: (r) => date(r.next) },
    { key: "until", label: "Term ends", type: "date", icon: <Hourglass size={13} />, get: (r) => r.until, render: (r) => date(r.until) },
  ];
  const rows = applyView(base, columns, v.config);
  return (
    <Frame
      tab="forecast"
      error={error}
      figures={
        <StatStrip cols={4}>
          <Stat label="Next 12 months" value={formatMoney(total, currency)} sub={`${clients(data.rows.filter((r) => r.total).length)}, with tax`} />
          <Stat label="Minimum term" value={formatMoney(sum("term"), currency)} sub={part(sum("term"))} />
          <Stat label="Ongoing" value={formatMoney(sum("open"), currency)} sub={part(sum("open"))} />
          <Stat label="One-time" value={formatMoney(sum("once"), currency)} sub={done ? `And ${formatMoney(done, currency)} on completion` : part(sum("once"))} />
        </StatStrip>
      }
      chart={
        total ? (
          <Columns
            label="Scheduled payments for the next 12 months"
            series={PARTS.map(({ name, color }) => ({ name, color }))}
            format={(n) => formatMoney(n, currency)}
            axis={axisMoney(currency)}
            columns={data.months.map((m) => ({ key: m.month, label: monthShort(m.month), title: monthLong(m.month), values: PARTS.map((p) => m[p.key]), more: [["Total", formatMoney(m.term + m.open + m.once, currency)]] }))}
          />
        ) : <Empty compact figure="plot" title="No payments scheduled" />
      }
      bar={<ViewBar columns={columns} v={v} base={base} count={rows.length} noun="clients" />}
    >
      <ListTable columns={columns} base={base} rows={rows} v={v} noun="clients" onOpen={(r) => router.push(`/clients/${r.company}/billing`)} />
    </Frame>
  );
}

// Unpaid ------------------------------------------------------------------------------------------------------------------------

export function UnpaidReport() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const { data, error } = useReport<Unpaid>("report_unpaid");
  const v = useViews(sb, ws.id, "report_unpaid", { base: { calc: { amount: "sum" } } });
  if (!data) return <Waiting tab="unpaid" error={error} />;
  const { currency, rows: base } = data;
  const mine = base.filter((r) => r.currency === currency);
  const late = mine.filter((r) => r.late > 0);
  const sum = (list: UnpaidRow[]) => list.reduce((n, r) => n + r.amount, 0);
  const invoices = (n: number) => many(n, "invoice");
  const oldest = Math.max(0, ...base.map((r) => r.late));
  const columns: Column<UnpaidRow>[] = [
    nameColumn<UnpaidRow>(),
    { key: "number", label: "Invoice", type: "number", icon: <Hash size={13} />, get: (r) => r.number, render: (r) => <span className="text-muted tabular-nums">{r.number}</span> },
    moneyColumn<UnpaidRow>("amount", "Amount", currency, (r) => r.amount, { render: (r) => <span className="font-medium tabular-nums">{formatMoney(r.amount, r.currency)}</span> }),
    { key: "due", label: "Due", type: "date", icon: <Calendar size={13} />, get: (r) => r.due, render: (r) => date(r.due) },
    { key: "late", label: "Days overdue", type: "number", icon: <Clock size={13} />, get: (r) => r.late, render: (r) => (r.late ? <span className="text-danger tabular-nums">{r.late}</span> : blank) },
    { key: "age", label: "Age", type: "select", icon: <Hourglass size={13} />, options: AGES.map((a) => a.label), get: (r) => ageOf(r.late), render: (r) => ageOf(r.late) },
    { key: "type", label: "Type", type: "select", icon: <Shapes size={13} />, options: ["Agreement", "Invoice"], tones: { Agreement: "green", Invoice: "gray" }, get: (r) => (r.sale ? "Invoice" : "Agreement"), render: (r) => <span className="flex flex-wrap gap-1"><Badge tone={r.sale ? "gray" : "green"}>{r.sale ? "Invoice" : "Agreement"}</Badge>{r.failed ? <Badge tone="red">Payment failed</Badge> : null}</span> },
  ];
  const rows = applyView(base, columns, v.config);
  return (
    <Frame
      tab="unpaid"
      error={error}
      figures={
        <StatStrip cols={4}>
          <Stat label="Unpaid" value={formatMoney(sum(mine), currency)} sub={`${invoices(mine.length)}, with tax`} />
          <Stat label="Overdue" value={formatMoney(sum(late), currency)} sub={invoices(late.length)} tone={late.length ? "red" : undefined} />
          <Stat label="Clients" value={new Set(mine.map((r) => r.company)).size} sub={`${new Set(late.map((r) => r.company)).size} overdue`} />
          <Stat label="Oldest" value={oldest ? daysText(oldest) : "—"} sub="Past the due date" />
        </StatStrip>
      }
      chart={
        mine.length ? (
          <Columns
            caps
            label="Unpaid by days overdue"
            series={[{ name: "Unpaid", color: CHART.main }]}
            format={(n) => formatMoney(n, currency)}
            axis={axisMoney(currency)}
            columns={ages(data).map((a) => ({ key: a.label, label: a.label, title: a.label, values: [a.amount], more: [["Invoices", String(a.count)]] }))}
          />
        ) : <Empty compact figure="plot" title="No unpaid invoices" />
      }
      bar={<ViewBar columns={columns} v={v} base={base} count={rows.length} noun="invoices" />}
    >
      <ListTable columns={columns} base={base} rows={rows} v={v} noun="invoices" onOpen={(r) => router.push(r.sale ? `/invoices/${r.sale}` : `/clients/${r.company}/billing`)} />
    </Frame>
  );
}

// Clients -----------------------------------------------------------------------------------------------------------------------

export function ClientsReport() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const { data, error } = useReport<Clients>("report_clients");
  const v = useViews(sb, ws.id, "report_clients", { base: { calc: { paid: "sum", monthly: "sum" } } });
  if (!data) return <Waiting tab="clients" error={error} />;
  const { currency } = data;
  const base = data.rows.map((r) => ({ ...r, id: r.company }));
  type Row = ClientRow & { id: string };
  const paid = base.reduce((n, r) => n + r.paid, 0);
  const active = base.filter((r) => r.monthly > 0);
  const monthly = active.reduce((n, r) => n + r.monthly, 0);
  const top = base[0];
  const stay = median(active.flatMap((r) => (r.months == null ? [] : [r.months])));
  const share = (r: ClientRow) => (paid > 0 ? r.paid / paid : 0);
  const columns: Column<Row>[] = [
    nameColumn<Row>(),
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: STATUSES.map((s) => s.label), tones: Object.fromEntries(STATUSES.map((s) => [s.label, s.tone])), get: (r) => statusOf(r.status).label, render: (r) => <Badge tone={statusOf(r.status).tone}>{statusOf(r.status).label}</Badge> },
    moneyColumn<Row>("paid", "Paid", currency, (r) => r.paid, { render: (r) => <span className="font-medium tabular-nums">{formatMoney(r.paid, currency)}</span> }),
    { key: "share", label: "Share of total", type: "number", icon: <ChartColumn size={13} />, get: (r) => Math.round(share(r) * 1000) / 10, render: (r) => <span className="tabular-nums">{percent(share(r))}</span> },
    moneyColumn<Row>("monthly", "Monthly revenue", currency, (r) => r.monthly, { icon: <Repeat size={13} /> }),
    { key: "since", label: "Client since", type: "date", icon: <Calendar size={13} />, get: (r) => r.since, render: (r) => date(r.since) },
    { key: "months", label: "Months", type: "number", icon: <Clock size={13} />, get: (r) => r.months, render: (r) => (r.months == null ? blank : <span className="tabular-nums">{r.months}</span>) },
    { key: "until", label: "Term ends", type: "date", icon: <Hourglass size={13} />, get: (r) => r.until, render: (r) => (r.until ? <span className="flex flex-wrap items-center gap-1.5">{date(r.until)}{r.final ? <Badge tone="amber">Final payment</Badge> : null}</span> : blank) },
    { key: "last", label: "Last payment", type: "date", icon: <Calendar size={13} />, hide: true, get: (r) => r.last, render: (r) => date(r.last) },
  ];
  const rows = applyView(base, columns, v.config);
  return (
    <Frame
      tab="clients"
      error={error}
      figures={
        <StatStrip cols={4}>
          <Stat label="Paid in total" value={formatMoney(paid, currency)} sub="After refunds, with tax" />
          <Stat label="Average monthly revenue" value={active.length ? formatMoney(Math.round(monthly / active.length), currency) : "—"} sub={`${many(active.length, "active client")}, before tax`} />
          <Stat label="Time as a client" value={stay == null ? "—" : lengthText(Math.round(stay))} sub="Median, active clients" />
          <Stat label="Largest client" value={top && top.paid > 0 ? percent(share(top)) : "—"} sub={top && top.paid > 0 ? top.name : "\u00a0"} />
        </StatStrip>
      }
      chart={
        top && top.paid > 0 ? (
          <Bars label="Clients by what they paid in total" bars={base.filter((r) => r.paid > 0).slice(0, 10).map((r) => ({ key: r.id, label: r.name, value: r.paid, text: formatMoney(r.paid, currency), note: percent(share(r)), onOpen: () => router.push(`/clients/${r.company}`) }))} />
        ) : <Empty compact figure="plot" title="No payments yet" />
      }
      bar={<ViewBar columns={columns} v={v} base={base} count={rows.length} noun="clients" />}
    >
      <ListTable columns={columns} base={base} rows={rows} v={v} noun="clients" onOpen={(r) => router.push(`/clients/${r.company}`)} />
    </Frame>
  );
}

// Time ---------------------------------------------------------------------------------------------------------------------------

export function TimeReport() {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const r = useTimeReport(team);
  if (!r.ready) return <Waiting tab="time" error={r.error} />;
  return (
    <Frame tab="time" error={r.error} figures={r.figures} controls={r.controls} chart={r.chart} bar={r.entries.bar}>
      {r.entries.table}
      {r.entries.form}
    </Frame>
  );
}
