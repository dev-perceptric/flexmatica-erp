"use client";

import { PlanNeeded, usePlanHas } from "../PlanBits";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Bars, CHART, Columns } from "../Chart";
import { Calendar, Check, CheckSquare, Clock, Flag, Folder, Hash, Hourglass, Kanban, Plus, Repeat, User } from "../Icons";
import { applyView, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Select } from "../Select";
import { Badge, Empty, must, Segmented, Stat, StatStrip, useApp, useLoad } from "../ui";
import { fmtDay, fmtNum } from "@/lib/format";
import { KINDS, PRIORITIES } from "@/lib/projects";
import { daysText } from "@/lib/reports";
import { amount, datesOf, engine, hoursLeft, overTime, SPANS, stillTo, workload, type Dates, type Engine, type Fact, type Facts, type Filter, type LoadRow, type Span } from "@/lib/work";
import { Frame, Waiting } from "./Reports";
import { blank } from "./shared";
import { seriesOf } from "./WidgetView";

// Reports on tasks: what came in and got finished, and who has how much. src/lib/work.ts does the counting.

type Home = { id: string; name: string };
type Cycle = { id: string; name: string; start_on: string; end_on: string };
const NAMES = PRIORITIES.map((p) => p.label);

/** Every project someone can open, for a picker. Archived ones too: their work counts. */
export function useHomes() {
  const { sb, ws } = useApp();
  return useLoad(async () => must(await sb.from("projects").select("id, name").eq("workspace_id", ws.id).order("name").limit(1000)) as Home[], `homes:${ws.id}`).data ?? [];
}

const TASKS = "report_tasks", LOAD = "report_workload";
const dayCell = (d: string | null | undefined) => (d ? fmtDay(d, { year: true }) : blank);

/** The tasks behind the figures, as a list that filters, groups and exports. */
function useFacts(e: Engine | null, rows: Fact[], object: typeof TASKS | typeof LOAD) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const v = useViews(sb, ws.id, object);
  const who = (t: Fact) => (t.who ?? []).map((id) => e!.person(id));
  const inHours = (t: Fact) => e!.f.projects.find((p) => p.id === t.project)?.in === "hours";
  const tones = Object.fromEntries((e?.f.states ?? []).map(([n, k]) => [n, KINDS.find((x) => x.value === k)?.tone ?? "gray"]));
  const columns: Column<Fact>[] = e ? [
    { key: "task", label: "Task", type: "text", first: true, width: 280, icon: <CheckSquare size={13} />, get: (t) => t.title, render: (t) => <span className="wrap-anywhere">{t.title}</span> },
    { key: "code", label: "Number", type: "text", icon: <Hash size={13} />, get: (t) => t.code, render: (t) => <span className="text-muted tabular-nums">{t.code}</span> },
    { key: "project", label: "Project", type: "text", icon: <Folder size={13} />, get: (t) => e.project(t.project), render: (t) => e.project(t.project) },
    { key: "state", label: "Status", type: "select", icon: <Kanban size={13} />, options: e.f.states.map(([n]) => n), tones, get: (t) => t.state, render: (t) => <Badge tone={tones[t.state]}>{t.state}</Badge> },
    { key: "who", label: "Assignee", type: "text", icon: <User size={13} />, get: (t) => who(t).join(", ") || null, render: (t) => who(t).join(", ") || blank, groups: { options: [...new Set(rows.flatMap(who))].sort(), several: true, of: who } },
    { key: "priority", label: "Priority", type: "select", icon: <Flag size={13} />, options: NAMES, tones: Object.fromEntries(PRIORITIES.map((p) => [p.label, p.tone])), get: (t) => PRIORITIES.find((p) => p.value === (t.priority ?? "none"))!.label, render: (t) => { const p = PRIORITIES.find((x) => x.value === (t.priority ?? "none"))!; return p.value === "none" ? blank : <Badge tone={p.tone}>{p.label}</Badge>; } },
    { key: "due", label: "Due", type: "date", icon: <Calendar size={13} />, get: (t) => t.due ?? null, render: (t) => <span className={e.isLate(t) ? "text-danger" : ""}>{dayCell(t.due)}</span> },
    { key: "made", label: "Created", type: "date", icon: <Plus size={13} />, get: (t) => t.made, render: (t) => dayCell(t.made), hide: object === LOAD },
    ...(object === TASKS ? [
      { key: "done", label: "Finished", type: "date" as const, icon: <Check size={13} />, get: (t: Fact) => (t.kind === "done" ? (t.done ?? null) : null), render: (t: Fact) => dayCell(t.kind === "done" ? t.done : null) },
      { key: "took", label: "Days to finish", type: "number" as const, icon: <Hourglass size={13} />, get: (t: Fact) => (t.kind === "done" ? (t.took ?? null) : null), render: (t: Fact) => (t.kind === "done" && t.took != null ? <span className="tabular-nums">{fmtNum(t.took, 1)}</span> : blank) },
    ] : []),
    { key: "estimate", label: "Estimate", type: "number", icon: <Clock size={13} />, hide: object === TASKS, get: (t) => t.estimate ?? null, render: (t) => (t.estimate ? <span className="tabular-nums">{fmtNum(t.estimate, 2)}{inHours(t) ? " h" : ""}</span> : blank) },
    ...(object === LOAD ? [{ key: "left", label: "Hours left", type: "number" as const, icon: <Hourglass size={13} />, get: (t: Fact) => inHours(t) && hoursLeft(t) !== null ? Math.max(0, hoursLeft(t)!) : null, render: (t: Fact) => { const n = inHours(t) ? hoursLeft(t) : null; return n === null ? blank : n < 0 ? <Badge tone="amber">{fmtNum(-n, 1)} h over</Badge> : <span className="tabular-nums">{fmtNum(n, 1)} h</span>; } }] : []),
    { key: "cycle", label: "Cycle", type: "text", hide: true, icon: <Repeat size={13} />, get: (t) => e.cycle(t), render: (t) => e.cycle(t) ?? blank },
  ] : [];
  const shown = applyView(rows, columns, v.config);
  return { bar: <ViewBar columns={columns} v={v} base={rows} count={shown.length} noun="tasks" />, table: <ListTable columns={columns} base={rows} rows={shown} v={v} noun="tasks" onOpen={(t) => router.push(`/tasks/${t.id}`)} /> };
}

type Wait = { state: string; days: number; middle: number; tasks: number };
type By = "days" | "who" | "project" | "state" | "waits";

/** What was created and finished in a period, or in one cycle. */
export function TasksReport({ asked }: { /** A project's own page links here. */ asked?: string }) {
  const { sb, ws } = useApp();
  const homes = useHomes();
  const [span, setSpan] = useState<Span>("30");
  const [project, setProject] = useState(/^[0-9a-f-]{36}$/.test(asked ?? "") ? asked! : "");
  const [cycle, setCycle] = useState("");
  const [by, setBy] = useState<By>("days");
  const load = useLoad(async () => {
    const cycles = project ? (must(await sb.from("cycles").select("id, name, start_on, end_on").eq("project_id", project).order("start_on", { ascending: false })) as Cycle[]) : [];
    const { data: today, error } = await sb.rpc("agency_today", { p_ws: ws.id });
    if (error) throw new Error(error.message);
    const c = cycles.find((x) => x.id === cycle);
    const r: Dates = c ? { from: c.start_on, to: c.end_on < (today as string) ? c.end_on : (today as string) } : datesOf(span, today as string);
    const only = project ? [project] : [];
    const [facts, waits] = await Promise.all([
      sb.rpc("work_load", { p_ws: ws.id, p_projects: only, p_since: r.from }),
      sb.rpc("work_waits", { p_ws: ws.id, p_projects: only, p_from: r.from, p_to: r.to, p_cycle: c?.id ?? null }),
    ]);
    return { facts: must(facts) as Facts, waits: must(waits) as Wait[], r, cycles, cycle: c ?? null };
  }, `work:${ws.id}:${project}:${cycle}:${span}`);
  const d = load.data;
  const e = useMemo(() => (d ? engine(d.cycle ? { ...d.facts, tasks: d.facts.tasks.filter((t) => t.cycle === d.cycle!.id) } : d.facts) : null), [d]);
  const rows = useMemo(() => { if (!e || !d) return []; const all = [...e.items("done", d.r), ...e.items("made", d.r), ...(d.cycle ? e.items("open", d.r) : [])].map((i) => i.t!); return [...new Map(all.map((t) => [t.id, t])).values()]; }, [e, d]);
  const list = useFacts(e, rows, TASKS);
  if (!d || !e) return <Waiting tab="tasks" error={load.error} />;
  const early = d.cycle && d.cycle.start_on > d.facts.today;
  const period = d.cycle ? `In ${d.cycle.name}` : SPANS.find((s) => s.value === span)!.label;
  const show: By = by === "project" && project ? "days" : by;
  const flow = overTime(e, "flow", d.r);
  const grouped = (dim: "who" | "project") => {
    const [made, done, open] = (["made", "done", "open"] as const).map((m) => new Map(e.groups(m, e.items(m, d.r), dim).map((g) => [g.key, g])));
    const keys = new Map([made!, done!, open!].flatMap((m) => [...m.values()].map((g) => [g.key, g.label] as const)));
    return [...keys].map(([key, label]) => ({ key, label, value: done!.get(key)?.value ?? 0, note: `${made!.get(key)?.value ?? 0} created, ${open!.get(key)?.value ?? 0} open` })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)).map((b) => ({ ...b, text: `${b.value} finished` }));
  };
  const nothing = <Empty compact figure="plot" title="Nothing to show for this period">Pick a longer period or another project.</Empty>;
  const waits = [...d.waits].filter((w) => e.f.states.find(([n]) => n === w.state)?.[1] !== "done").sort((a, b) => place(e, a.state) - place(e, b.state));
  const bars = show === "who" || show === "project" ? grouped(show) : show === "state" ? e.groups("open", e.items("open", d.r), "state").map((g) => ({ key: g.key, label: g.label, value: g.value, text: fmtNum(g.value) })) : waits.map((w) => ({ key: w.state, label: w.state, value: w.days, text: daysText(Math.round(w.days * 10) / 10), note: `half within ${daysText(Math.round(w.middle * 10) / 10)}` }));
  return (
    <Frame
      tab="tasks"
      error={load.error}
      figures={
        <StatStrip cols={5} className="max-md:[&>:first-child]:col-span-2">
          <Stat label="Finished" value={fmtNum(e.value("done", d.r)!)} sub={period} />
          <Stat label="Created" value={fmtNum(e.value("made", d.r)!)} sub={period} />
          <Stat label="Time to finish" value={amount("took", e.value("took", d.r))} sub="Half took less" />
          <Stat label="Open" value={fmtNum(e.value("open", d.r)!)} sub="Right now" />
          <Stat label="Overdue" value={fmtNum(e.value("late", d.r)!)} sub="Right now" tone={e.value("late", d.r) ? "red" : undefined} />
        </StatStrip>
      }
      controls={
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Select ariaLabel="Project" value={project} onChange={(v) => { setProject(v); setCycle(""); }} options={[{ value: "", label: "All projects" }, ...homes.map((p) => ({ value: p.id, label: p.name }))]} />
            {project && d.cycles.length ? <Select ariaLabel="Cycle" value={cycle} onChange={setCycle} options={[{ value: "", label: "Any cycle" }, ...d.cycles.map((c) => ({ value: c.id, label: c.name, hint: `${fmtDay(c.start_on)} to ${fmtDay(c.end_on)}` }))]} /> : null}
            {cycle ? null : <Select ariaLabel="Period" value={span} onChange={setSpan} options={SPANS} />}
          </div>
          <Segmented value={show} onChange={setBy} options={[{ value: "days", label: "Over time" }, { value: "who", label: "By person" }, ...(project ? [] : [{ value: "project" as const, label: "By project" }]), { value: "state", label: "By status" }, { value: "waits", label: "Time in status" }]} />
        </>
      }
      chart={
        early ? <Empty compact figure="plot" title="This cycle hasn't started yet" />
          : show === "days" ? (flow.empty ? nothing : <Columns label="Tasks created and finished" beside series={seriesOf(flow.series)} format={(n) => fmtNum(n)} axis={(n) => (Number.isInteger(n) ? fmtNum(n) : "")} columns={flow.columns} />)
          : bars.length ? <Bars label={show === "waits" ? "Average time finished tasks spent in each status" : show === "state" ? "Open tasks by status" : "Finished tasks"} bars={bars} /> : nothing
      }
      bar={list.bar}
    >
      {list.table}
    </Frame>
  );
}
const place = (e: Engine, name: string) => { const i = e.f.states.findIndex(([n]) => n === name); return i < 0 ? 999 : i; };

const DUE = [
  { key: "late", label: "Overdue", color: CHART.red }, { key: "week", label: "This week", color: CHART.main }, { key: "next", label: "Next two weeks", color: "bg-chart-1/55" }, { key: "later", label: "Later", color: "bg-chart-1/25" }, { key: "none", label: "No due date", color: CHART.rest },
] as const satisfies readonly { key: keyof LoadRow; label: string; color: string }[];

/** Open work for each person, by when it's due. */
export function WorkloadReport() {
  // A chart of who has how much is part of a larger plan. The tasks themselves are all in Tasks.
  return usePlanHas("workload") ? <Workload /> : <Frame tab="workload" error="" figures={null} controls={null} bar={null} chart={<PlanNeeded part="workload">Workload shows who has room and who has too much.</PlanNeeded>}>{null}</Frame>;
}
function Workload() {
  const { sb, ws } = useApp();
  const homes = useHomes();
  const [project, setProject] = useState("");
  const [unit, setUnit] = useState<"tasks" | "hours">("tasks");
  const [picked, setPicked] = useState<string | null>(null);
  const load = useLoad(async () => must(await sb.rpc("work_load", { p_ws: ws.id, p_projects: project ? [project] : [] })) as Facts, `workload:${ws.id}:${project}`);
  const e = useMemo(() => (load.data ? engine(load.data) : null), [load.data]);
  const open = useMemo(() => {
    const none = { from: "", to: "" };
    const only: Filter[] = picked == null ? [] : [{ field: "who", not: false, values: [picked] }];
    return e ? e.items("open", none, only).map((i) => i.t!).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999")) : [];
  }, [e, picked]);
  const list = useFacts(e, open, LOAD);
  if (!e) return <Waiting tab="workload" error={load.error} />;
  const people = workload(e, unit), named = people.filter((p) => p.key), nobody = people.find((p) => !p.key);
  const all = e.items(unit === "hours" ? "hours" : "open", { from: "", to: "" }).reduce((n, i) => n + stillTo(i, unit), 0);
  const text = (n: number) => (unit === "hours" ? `${fmtNum(n, 1)} h` : fmtNum(n));
  const top = Math.max(1, ...people.map((p) => p.total));
  const bare = e.items("open", { from: "", to: "" }).filter((i) => !i.t!.estimate).length;
  const who = picked == null ? null : people.find((p) => p.key === picked);
  return (
    <Frame
      tab="workload"
      error={load.error}
      figures={
        <StatStrip cols={4}>
          <Stat label={unit === "hours" ? "Hours left" : "Open tasks"} value={text(all)} sub={unit === "hours" && bare ? `${fmtNum(bare)} tasks without an estimate` : "Right now"} />
          <Stat label="Overdue" value={text(sum(e, unit, "late"))} tone={sum(e, unit, "late") ? "red" : undefined} sub="Past their due date" />
          <Stat label="With nobody" value={text(nobody?.total ?? 0)} sub="No assignee" />
          <Stat label="People" value={named.length} sub="With open work" />
        </StatStrip>
      }
      controls={
        <>
          <Select ariaLabel="Project" value={project} onChange={(v) => { setProject(v); setPicked(null); }} options={[{ value: "", label: "All projects" }, ...homes.map((p) => ({ value: p.id, label: p.name }))]} />
          <Segmented value={unit} onChange={setUnit} options={[{ value: "tasks", label: "Tasks" }, { value: "hours", label: "Hours left" }]} />
        </>
      }
      chart={
        people.length ? (
          <section aria-label="Open work by person" className="space-y-3">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">{DUE.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className={`size-2.5 rounded-[3px] ${s.color}`} />{s.label}</li>)}</ul>
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]">
                <thead><tr className="text-left text-[12px] text-muted"><th className="w-[180px] px-2 py-1 font-medium">Assignee</th><th className="px-2 py-1 font-medium"><span className="sr-only">Share of each</span></th>{DUE.map((s) => <th key={s.key} className="w-px px-2 py-1 text-right font-medium whitespace-nowrap">{s.label}</th>)}<th className="w-px px-2 py-1 text-right font-medium">All</th></tr></thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.key} className={`border-t border-line-light ${picked === p.key ? "bg-hover" : ""}`}>
                      <th scope="row" className="max-w-[180px] px-2 py-1.5 text-left font-normal"><button type="button" aria-pressed={picked === p.key} title={`Show the tasks of ${p.label}`} onClick={() => setPicked(picked === p.key ? null : p.key)} className="max-w-full truncate text-left hover:underline">{p.label}</button></th>
                      <td className="px-2 py-1.5">
                        <span aria-hidden className="flex h-4 min-w-40 gap-0.5" style={{ width: `${Math.max(2, (p.total / top) * 100)}%`, minWidth: 0 }}>
                          {DUE.filter((s) => p[s.key]).map((s) => <span key={s.key} title={`${s.label}: ${text(p[s.key])}`} style={{ flexGrow: p[s.key] }} className={`h-full min-w-[3px] basis-0 last:rounded-r-[4px] ${s.color}`} />)}
                        </span>
                      </td>
                      {DUE.map((s) => <td key={s.key} className={`px-2 py-1.5 text-right tabular-nums ${!p[s.key] ? "text-faint" : s.key === "late" ? "text-danger" : ""}`}>{text(p[s.key])}</td>)}
                      <td className="px-2 py-1.5 text-right font-medium tabular-nums">{text(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[12px] text-muted">A task with several people counts for each of them{unit === "hours" ? ", with an equal part of its hours. Hours already logged are taken off the estimate" : ""}.</p>
          </section>
        ) : <Empty compact figure="plot" title={unit === "hours" ? "No estimated hours" : "No open tasks"}>{unit === "hours" ? "Estimate open tasks in hours to see them here." : "Open tasks show up here with who they're assigned to."}</Empty>
      }
      bar={<>{who ? <button type="button" onClick={() => setPicked(null)} className="mx-2 rounded-md bg-gray-soft px-2 py-1 text-[12px]">{who.label} <span aria-hidden>×</span><span className="sr-only">, show everyone</span></button> : null}{list.bar}</>}
    >
      {list.table}
    </Frame>
  );
}
const sum = (e: Engine, unit: "tasks" | "hours", what: "late") => e.items(unit === "hours" ? "hours" : "open", { from: "", to: "" }).filter((i) => (what === "late" ? e.isLate(i.t!) : true)).reduce((n, i) => n + stillTo(i, unit), 0);
