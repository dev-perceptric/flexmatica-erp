"use client";

import { useState } from "react";
import { Bars, CHART, Columns as Chart, type Bar } from "../Chart";
import { AlignLeft, Building, Calendar, CheckSquare, Clock, Dollar, Folder, User } from "../Icons";
import { applyView, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows } from "../Records";
import { Select } from "../Select";
import { Empty, ErrorNote, Input, Loading, must, Segmented, Stat, StatStrip, useApp, useLoad } from "../ui";
import { useHidden } from "../Undo";
import { fmtDay, fmtNum } from "@/lib/format";
import { nameFromEmail } from "@/lib/names";
import type { Mate, State } from "@/lib/projects";
import { ENTRY, PERIODS, periodOf, spans, sumBy, timeText, type DaySum, type Entry, type Period } from "@/lib/time";
import { useToday, type Plan } from "./planBits";
import { blank } from "./shared";
import type { Task } from "./taskBits";
import { EntryForm, loadLogged, useTimeChanges, whoLogged } from "./timeBits";

type Planned = Pick<Task, "id" | "title" | "estimate" | "assignees" | "cycle_id" | "state_id">;
type Row = Entry & { projects: { id: string; name: string; companies: { id: string; name: string } | null } | null };

export function usePeriod(start: Period) {
  const today = useToday();
  const [period, setPeriod] = useState<Period>(start);
  const [own, setOwn] = useState(() => periodOf("month", today));
  const { from, to } = period === "own" ? own : periodOf(period, today);
  const good = !!from && !!to && from <= to;
  const picker = (
    <div className="flex flex-wrap items-center gap-3">
      <Select ariaLabel="Period" value={period} onChange={setPeriod} options={PERIODS.map((p) => ({ value: p.value, label: p.label }))} />
      {period === "own" ? <><Input aria-label="From" type="date" className="!w-auto" value={own.from} onChange={(e) => setOwn({ ...own, from: e.target.value })} /><span className="text-[13px] text-muted">to</span><Input aria-label="To" type="date" className="!w-auto" value={own.to} onChange={(e) => setOwn({ ...own, to: e.target.value })} /></> : null}
    </div>
  );
  return { from: good ? from : today, to: good ? to : today, picker };
}

/** A period's sums, and every entry in it. */
export function useTime(from: string, to: string, project: string | null) {
  const { sb, ws } = useApp();
  const key = `${ws.id}:${from}:${to}:${project}`;
  const sums = useLoad(async () => must(await sb.rpc("time_sums", { p_ws: ws.id, p_from: from, p_to: to, p_project: project })) as DaySum[], `time-sums:${key}`);
  const list = useLoad(() => allRows<Row>((a, b) => {
    const q = sb.from("time_entries").select(`${ENTRY}, projects(id, name, companies(id, name))`).eq("workspace_id", ws.id).gte("day", from).lte("day", to);
    return (project ? q.eq("project_id", project) : q).order("day", { ascending: false }).order("id").range(a, b) as never;
  }), `time-list:${key}`);
  const reload = () => { sums.reload(); list.reload(); };
  useTimeChanges(sums.reload);
  useTimeChanges(list.reload);
  return { sums: sums.data, rows: list.data, error: sums.error || list.error, reload };
}

/** Billable and other time for each day, week or month. */
export function TimeChart({ rows, from, to }: { rows: DaySum[]; from: string; to: string }) {
  const parts = spans(from, to);
  const year = from.slice(0, 4) !== to.slice(0, 4);
  return (
    <Chart
      label="Logged time"
      series={[{ name: "Billable", color: CHART.main }, { name: "Not billable", color: CHART.rest }]}
      format={(h) => timeText(h * 60)}
      axis={(h) => `${fmtNum(h, 1)} h`}
      columns={parts.map((p) => {
        const inside = rows.filter((r) => r.day >= p.from && r.day <= p.to), all = inside.reduce((n, r) => n + r.minutes, 0), billable = inside.reduce((n, r) => n + r.billable, 0);
        const month = new Date(`${p.from}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
        return { key: p.from, label: p.by === "month" ? month : p.by === "day" && parts.length > 7 ? String(Number(p.from.slice(8))) : fmtDay(p.from), title: p.by === "day" ? fmtDay(p.from, { year }) : `${fmtDay(p.from, { year })} to ${fmtDay(p.to, { year })}`, values: [billable / 60, (all - billable) / 60], more: [["In total", timeText(all)]] };
      })}
    />
  );
}

/** Every entry of a period as a list that filters, groups and exports. */
export function useEntries({ v, rows, team, wide }: { v: ReturnType<typeof useViews>; rows: Row[] | null; team: Mate[]; /** With project and client. */ wide: boolean }) {
  const { ws, session } = useApp();
  const hidden = useHidden();
  const [form, setForm] = useState<Entry | null>(null);
  const base = rows?.filter((r) => !hidden.has(r.id)) ?? [];
  const columns: Column<Row>[] = [
    { key: "task", label: "Task", type: "text", first: true, width: 260, icon: <CheckSquare size={13} />, get: (r) => r.title, render: (r) => <span className="wrap-anywhere">{r.title}</span> },
    { key: "day", label: "Day", type: "date", icon: <Calendar size={13} />, get: (r) => r.day, render: (r) => fmtDay(r.day, { year: true }) },
    { key: "person", label: "Person", type: "text", icon: <User size={13} />, get: (r) => whoLogged(team, r), render: (r) => whoLogged(team, r) },
    { key: "hours", label: "Hours", type: "number", icon: <Clock size={13} />, get: (r) => Math.round((r.minutes / 60) * 100) / 100, sumAs: (r) => r.minutes / 60, render: (r) => <span className="tabular-nums">{timeText(r.minutes)}</span>, exportAlso: [{ label: "Minutes", get: (r) => r.minutes }] },
    { key: "billable", label: "Billable", type: "checkbox", icon: <Dollar size={13} />, get: (r) => r.billable, render: (r) => (r.billable ? "Yes" : <span className="text-muted">No</span>) },
    ...(wide ? [
      { key: "project", label: "Project", type: "text" as const, icon: <Folder size={13} />, get: (r: Row) => r.projects?.name ?? null, render: (r: Row) => r.projects?.name ?? blank },
      { key: "client", label: "Client", type: "text" as const, icon: <Building size={13} />, get: (r: Row) => r.projects?.companies?.name ?? null, render: (r: Row) => r.projects?.companies?.name ?? blank },
    ] : []),
    { key: "note", label: "Note", type: "text", long: true, icon: <AlignLeft size={13} />, get: (r) => r.note || null, render: (r) => (r.note ? <span className="line-clamp-2 wrap-anywhere">{r.note}</span> : blank) },
  ];
  const shown = applyView(base, columns, v.config);
  const mine = (r: Row) => r.user_id === session.user.id || ws.role !== "member";
  return {
    bar: <ViewBar columns={columns} v={v} base={base} count={shown.length} noun="entries" />,
    table: <ListTable columns={columns} base={base} rows={shown} v={v} noun="entries" onOpen={(r) => { if (mine(r)) setForm(r); }} />,
    form: form ? <EntryForm task={null} was={form} onClose={() => setForm(null)} /> : null,
  };
}

type Barred = { key: string; label: string; minutes: number; note?: string };
/** The most first. Past a dozen, the rest are one bar together. */
const topped = (rows: Barred[]): Barred[] => (rows.length <= 12 ? rows : [...rows.slice(0, 11), { key: "rest", label: `${rows.length - 11} others`, minutes: rows.slice(11).reduce((n, r) => n + r.minutes, 0) }]);
const bars = (rows: Barred[]): Bar[] => topped(rows).map((r) => ({ key: r.key, label: r.label, value: r.minutes, text: timeText(r.minutes), note: r.note }));

/** A project's time: planned next to logged, by person, cycle and task, then every entry of a period. */
export function ProjectTime({ project, plan, states, stamp, team }: { project: { id: string; estimate_in: string }; plan: Plan; states: State[]; /** Changes when its tasks do. */ stamp: string; team: Mate[] }) {
  const { sb, ws } = useApp();
  const [by, setBy] = useState<"person" | "cycle" | "task" | "service">("person");
  const { from, to, picker } = usePeriod("month");
  const ever = useLoad(async () => {
    const [sums, each, tasks, services] = await Promise.all([
      sb.rpc("time_sums", { p_ws: ws.id, p_from: "2000-01-01", p_to: "2100-01-01", p_project: project.id }), loadLogged(sb, ws.id, project.id),
      // Archived ones too: their time counts, so their estimates do.
      allRows<Planned>((a, b) => sb.from("tasks").select("id, title, estimate, assignees, cycle_id, state_id").eq("project_id", project.id).order("id").range(a, b)),
      sb.rpc("time_by_service", { p_project: project.id }),
    ]);
    return { sums: must(sums) as DaySum[], each, tasks, services: must(services) as { id: string; name: string; minutes: number; estimate: number }[] };
  }, `time-ever:${project.id}:${stamp}`);
  useTimeChanges(ever.reload);
  const time = useTime(from, to, project.id);
  const v = useViews(sb, ws.id, "time", { project: project.id, base: { calc: { hours: "sum" } } });
  const entries = useEntries({ v, rows: time.rows, team, wide: false });
  if (ever.error || time.error) return <div className="p-4"><ErrorNote message={ever.error || time.error} /></div>;
  if (!ever.data || !time.sums) return <Loading />;
  const hours = project.estimate_in === "hours";
  const { sums, each, tasks, services } = ever.data;
  const dropped = new Set(states.filter((s) => s.kind === "cancelled").map((s) => s.id));
  const logged = sums.reduce((n, r) => n + r.minutes, 0), billable = sums.reduce((n, r) => n + r.billable, 0);
  const minutes = (t: Planned) => (dropped.has(t.state_id ?? "") ? 0 : (t.estimate ?? 0) * 60);
  const planned = hours ? tasks.reduce((n, t) => n + minutes(t), 0) : 0;
  // An estimate for several people is shared between them.
  const perPerson = new Map<string, number>();
  if (hours) for (const t of tasks) for (const a of t.assignees) perPerson.set(a, (perPerson.get(a) ?? 0) + minutes(t) / t.assignees.length);
  const names = new Map(sums.map((r) => [r.user_id ?? r.person, whoLogged(team, r)]));
  const people = [...new Set([...names.keys(), ...perPerson.keys()])].map((k) => ({ key: k, label: names.get(k) ?? team.find((m) => m.value === k)?.label ?? "Former member", logged: sums.filter((r) => (r.user_id ?? r.person) === k).reduce((n, r) => n + r.minutes, 0), planned: perPerson.get(k) ?? 0 }));
  const cycles = plan.cycles.map((c) => ({ key: c.id, label: c.name, logged: sums.filter((r) => r.day >= c.start_on && r.day <= c.end_on).reduce((n, r) => n + r.minutes, 0), planned: hours ? tasks.filter((t) => t.cycle_id === c.id).reduce((n, t) => n + minutes(t), 0) : 0 })).toReversed();
  const list = tasks.map((t) => ({ key: t.id, label: t.title, logged: each.get(t.id) ?? 0, planned: hours ? minutes(t) : 0 }));
  // Time whose task is gone, so the rows still add up to what's logged.
  const other = logged - list.reduce((n, r) => n + r.logged, 0);
  // What a quote brought, by the service that brought it.
  const sold = services.map((s) => ({ key: s.id, label: s.name, logged: s.minutes, planned: hours ? s.estimate * 60 : 0 }));
  const rows = (by === "service" ? sold : by === "person" ? people : by === "cycle" ? cycles : other > 0 ? [...list, { key: "other", label: "Deleted tasks", logged: other, planned: 0 }] : list).filter((r) => r.logged || r.planned);
  if (by !== "cycle") rows.sort((a, b) => b.logged - a.logged || b.planned - a.planned);
  return (
    <div className="@container">
      <div className="w-max min-w-full">
        <div className="sticky left-0 w-[100cqw]">
          <div className="space-y-6 px-(--gutter) pt-4 pb-6">
            <StatStrip cols={hours ? 4 : 3}>
              {hours ? <Stat label="Planned" value={timeText(planned)} sub="Estimates on its tasks" /> : null}
              <Stat label="Logged" value={timeText(logged)} sub={planned ? `${Math.round((logged / planned) * 100)}% of planned` : "In total"} />
              <Stat label="Billable" value={timeText(billable)} sub={logged ? `${Math.round((billable / logged) * 100)}% of logged` : "\u00a0"} />
              {hours ? <Stat label={logged > planned ? "Over plan" : "Left"} value={planned ? timeText(Math.abs(planned - logged)) : "—"} tone={planned && logged > planned ? "amber" : undefined} /> : <Stat label="People" value={names.size} sub="Who logged time" />}
            </StatStrip>
            <section aria-label={hours ? "Planned and logged" : "Logged"} className="space-y-3">
              <Segmented value={by} onChange={setBy} options={[{ value: "person", label: "By person" }, ...(plan.parts.includes("cycles") ? [{ value: "cycle" as const, label: "By cycle" }] : []), { value: "task", label: "By task" }, ...(sold.length ? [{ value: "service" as const, label: "By service" }] : [])]} />
              {rows.length ? <Compare rows={rows} planned={hours} /> : null}
              {logged ? null : <p className="text-[13px] text-muted">Start a timer on a task, or log time from it.</p>}
            </section>
            <div className="flex flex-wrap items-center gap-3">{picker}<span className="text-[13px] text-muted">{timeText(time.sums.reduce((n, r) => n + r.minutes, 0))} logged</span></div>
            {time.sums.length ? <TimeChart rows={time.sums} from={from} to={to} /> : null}
          </div>
          <div className="flex min-h-10 flex-wrap items-center gap-2 border-y border-line bg-panel px-[calc(var(--gutter)-8px)] py-1">{entries.bar}</div>
        </div>
        {entries.table}
      </div>
      {entries.form}
    </div>
  );
}

/** Logged time as a bar, with a mark where the plan is. */
function Compare({ rows, planned }: { rows: { key: string; label: string; logged: number; planned: number }[]; planned: boolean }) {
  const [all, setAll] = useState(false);
  const top = Math.max(1, ...rows.map((r) => Math.max(r.logged, r.planned)));
  return (
    <div>
      {planned ? <ul className="mb-2 flex gap-4 text-[12px] text-muted"><li className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-chart-1" />Logged</li><li className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-ink" />Planned</li></ul> : null}
      <ul className="space-y-2">
        {rows.slice(0, all ? undefined : 10).map((r) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_max-content] items-center gap-x-3 gap-y-1 text-[13px] md:grid-cols-[220px_minmax(0,1fr)_200px]">
            <span className="min-w-0 truncate max-md:col-span-2" title={r.label}>{r.label}</span>
            <span aria-hidden className="relative block h-4 rounded-r-[4px] bg-hover">
              <span style={{ width: `${(r.logged / top) * 100}%` }} className={`block h-full rounded-r-[4px] bg-chart-1 ${r.logged ? "min-w-[3px]" : ""}`} />
              {planned && r.planned ? <span style={{ left: `${(r.planned / top) * 100}%` }} className="absolute -top-0.5 h-5 w-0.5 -translate-x-full bg-ink ring-1 ring-panel" /> : null}
            </span>
            <span className="tabular-nums"><span className="font-medium">{timeText(r.logged)}</span>{planned && r.planned ? <span className={r.logged > r.planned ? "text-warning" : "text-muted"}> of {timeText(r.planned)}</span> : null}</span>
          </li>
        ))}
      </ul>
      {rows.length > 10 ? <button type="button" onClick={() => setAll(!all)} className="mt-2 text-[13px] text-muted hover:text-ink hover:underline">{all ? "Show fewer" : `Show all ${rows.length}`}</button> : null}
    </div>
  );
}

/** The figures, chart and list of the time report. The report's frame goes around them. */
export function useTimeReport(team: Mate[]) {
  const { sb, ws } = useApp();
  const [show, setShow] = useState<"days" | "person" | "project" | "client">("days");
  const { from, to, picker } = usePeriod("month");
  const time = useTime(from, to, null);
  const v = useViews(sb, ws.id, "report_time", { base: { calc: { hours: "sum" } } });
  const entries = useEntries({ v, rows: time.rows, team, wide: true });
  const sums = time.sums ?? [];
  const logged = sums.reduce((n, r) => n + r.minutes, 0), billable = sums.reduce((n, r) => n + r.billable, 0);
  const place = new Map(time.rows?.map((r) => [r.project_id, r.projects]) ?? []);
  const clients = new Map([...place.values()].flatMap((p) => (p?.companies ? [[p.companies.id, p.companies.name] as const] : [])));
  const who = new Map(sums.map((r) => [r.user_id ?? r.person, whoLogged(team, r)]));
  const label = { person: (k: string) => who.get(k) ?? nameFromEmail(k), project: (k: string) => place.get(k)?.name ?? "Project", client: (k: string) => clients.get(k) ?? "No client" };
  const pickOf = { person: (r: DaySum) => r.user_id ?? r.person, project: (r: DaySum) => r.project_id, client: (r: DaySum) => place.get(r.project_id)?.companies?.id ?? "" };
  return {
    ready: !!time.sums && !!time.rows, error: time.error,
    figures: (
      <StatStrip cols={4}>
        <Stat label="Logged" value={timeText(logged)} />
        <Stat label="Billable" value={timeText(billable)} sub={logged ? `${Math.round((billable / logged) * 100)}% of logged` : "\u00a0"} />
        <Stat label="People" value={who.size} />
        <Stat label="Projects" value={new Set(sums.map((r) => r.project_id)).size} />
      </StatStrip>
    ),
    controls: <>{picker}<Segmented value={show} onChange={setShow} options={[{ value: "days", label: "Over time" }, { value: "person", label: "By person" }, { value: "project", label: "By project" }, { value: "client", label: "By client" }]} /></>,
    chart: !sums.length ? <Empty compact figure="plot" title="No time logged in this period">Turn on Time in a project&apos;s settings, then log it from a task.</Empty>
      : show === "days" ? <TimeChart rows={sums} from={from} to={to} />
      : <Bars label={`Logged time by ${show}`} bars={bars(sumBy(sums, pickOf[show]).map((r) => ({ ...r, label: label[show](r.key), note: `${Math.round((r.billable / r.minutes) * 100)}% billable` })))} />,
    entries,
  };
}
