"use client";

import { Badge, hue, Avatar, must, useApp, useLoad } from "../ui";
import { useTeamChoices, type listSaver } from "../FieldColumns";
import { Calendar, CheckSquare, CircleDashed, Clock, Flag, ListTree, Tag, Users } from "../Icons";
import type { Added, Column } from "../ListTools";
import type { TeamRow } from "../Records";
import type { FieldValue } from "@/lib/fieldTypes";
import { fmtNum } from "@/lib/format";
import { isClosed, priorityOf, PRIORITIES, stateTones, type Mate, type Priority, type State } from "@/lib/projects";
import { todayIn } from "@/lib/quotes";
import { blank, day, saveError } from "./shared";
import type { SupabaseClient } from "@supabase/supabase-js";

// What every place with tasks shares: a project's board and lists, My tasks and an open task.

export type Task = {
  id: string; title: string; project_id: string | null; state_id: string | null; number: number | null; parent_id: string | null; priority: Priority; assignees: string[]; labels: string[];
  start_on: string | null; due_at: string | null; estimate: number | null; done_at: string | null; board_position: number | null; created_at: string;
};
export const TASK = "id, title, project_id, state_id, number, parent_id, priority, assignees, labels, start_on, due_at, estimate, done_at, board_position, created_at";

/** Who can be given a task, or named in a comment: the team, or whoever is in the project when it's private. */
export function useProjectPeople(project: { id: string; private: boolean; lead_id: string | null } | null | undefined): { team: Mate[]; people: Mate[]; reload: () => void } {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const closed = project?.private ? project : null;
  const inside = useLoad(
    async () => {
      if (!closed) return null;
      const [members, all] = await Promise.all([sb.from("project_members").select("user_id").eq("project_id", closed.id), sb.rpc("team", { p_ws: ws.id })]);
      return [...(must(members) as { user_id: string }[]).map((m) => m.user_id), ...(must(all) as TeamRow[]).flatMap((m) => (m.role !== "member" && m.user_id ? [m.user_id] : [])), ...(closed.lead_id ? [closed.lead_id] : [])];
    },
    `project-people:${closed?.id}`,
  );
  return { team, people: closed ? team.filter((m) => inside.data?.includes(m.value)) : team, reload: inside.reload };
}

export const nameIn = (team: Mate[], id: string | null | undefined) => team.find((m) => m.value === id)?.label ?? "Former member";

export function Faces({ who, team, names = false }: { who: string[]; team: Mate[]; names?: boolean }) {
  if (names)
    return (
      <span className="flex flex-wrap gap-x-3 gap-y-1">
        {who.map((id) => (
          <span key={id} className="flex min-w-0 items-center gap-1.5">
            <Avatar label={nameIn(team, id)} size={16} />
            <span className="wrap-anywhere">{nameIn(team, id)}</span>
          </span>
        ))}
      </span>
    );
  const shown = who.slice(0, 3);
  return (
    <span className="flex items-center" role="img" aria-label={who.map((id) => nameIn(team, id)).join(", ")} title={who.map((id) => nameIn(team, id)).join(", ")}>
      {shown.map((id, i) => (
        <span key={id} className={`rounded-full bg-panel p-px ${i ? "-ml-1.5" : ""}`}>
          <Avatar label={nameIn(team, id)} size={18} />
        </span>
      ))}
      {who.length > 3 ? <span className="ml-1 text-[12px] text-muted">+{who.length - 3}</span> : null}
    </span>
  );
}

export function Due({ due, closed, today }: { due: string; closed: boolean; today: string }) {
  return <span className={closed ? "text-muted" : due < today ? "text-danger" : ""}>{due === today ? "Today" : day(due)}</span>;
}
export const PriorityTag = ({ value }: { value: string }) => <Badge tone={priorityOf(value).tone}>{priorityOf(value).label}</Badge>;

type Save<T extends { id: string }> = ReturnType<typeof listSaver<T>>;
type Opts<T> = { team: Mate[]; people: Mate[]; labels: string[]; closed: (t: T) => boolean; code: (t: T) => string | null; state: Column<T>[]; under?: (t: T) => string | null };

/** The columns every list of tasks has. `state` goes in after the title. */
export function useTaskColumns<T extends Task>(save: Save<T>, o: Opts<T>): Column<T>[] {
  const { ws } = useApp();
  const today = todayIn(ws.timezone);
  const labelsOf = (v: FieldValue) => (Array.isArray(v) ? v.map(String) : []);
  return [
    {
      key: "title",
      label: "Task",
      type: "text",
      first: true,
      icon: <CheckSquare size={13} />,
      fresh: { key: "title", edit: { type: "text" } },
      get: (t) => [o.code(t), t.title].filter(Boolean).join(" "),
      render: (t) => (
        <span className="flex gap-2">
          {o.code(t) ? <span className="shrink-0 text-muted tabular-nums">{o.code(t)}</span> : null}
          <span className="min-w-0">
            <span className={`font-medium wrap-anywhere ${o.closed(t) ? "text-muted" : ""}`}>{t.title}</span>
            {o.under?.(t) ? <span className="ml-2 text-[12px] text-faint wrap-anywhere">in {o.under(t)}</span> : null}
          </span>
        </span>
      ),
    },
    ...o.state,
    {
      key: "assignees",
      label: "Assignees",
      type: "text",
      icon: <Users size={13} />,
      edit: {
        type: "multi_select",
        options: o.people.map((m) => m.label),
        value: (t) => t.assignees.map((id) => nameIn(o.team, id)),
        save: (t, v) => save(t, "assignees", labelsOf(v).flatMap((l) => o.team.find((m) => m.label === l)?.value ?? []), "row"),
      },
      fresh: { key: "assignees", edit: { type: "multi_select", options: o.people.map((m) => m.label) }, to: (v) => labelsOf(v).flatMap((l) => o.team.find((m) => m.label === l)?.value ?? []) },
      get: (t) => t.assignees.map((id) => nameIn(o.team, id)).join(", ") || null,
      many: (t) => (t.assignees.length ? t.assignees.map((id) => nameIn(o.team, id)) : [null]),
      render: (t) => (t.assignees.length ? <Faces who={t.assignees} team={o.team} names /> : blank),
    },
    {
      key: "priority",
      label: "Priority",
      type: "select",
      icon: <Flag size={13} />,
      options: PRIORITIES.map((p) => p.label),
      tones: Object.fromEntries(PRIORITIES.map((p) => [p.label, p.tone])),
      edit: { type: "select", options: PRIORITIES.map((p) => p.label), value: (t) => priorityOf(t.priority).label, save: (t, v) => save(t, "priority", PRIORITIES.find((p) => p.label === v)?.value ?? "none", "row") },
      fresh: { key: "priority", to: (v) => PRIORITIES.find((p) => p.label === v)?.value ?? "none" },
      get: (t) => priorityOf(t.priority).label,
      render: (t) => (t.priority === "none" ? blank : <PriorityTag value={t.priority} />),
    },
    { key: "due", label: "Due date", type: "date", icon: <Calendar size={13} />, edit: { type: "date", value: (t) => t.due_at, save: (t, v) => save(t, "due_at", v, "row") }, fresh: { key: "due_at" }, get: (t) => t.due_at, render: (t) => (t.due_at ? <Due due={t.due_at} closed={o.closed(t)} today={today} /> : blank) },
    {
      key: "labels",
      label: "Labels",
      type: "text",
      icon: <Tag size={13} />,
      edit: { type: "multi_select", options: o.labels, value: (t) => t.labels, save: (t, v) => save(t, "labels", labelsOf(v), "row") },
      fresh: { key: "labels", to: labelsOf },
      get: (t) => t.labels.join(", ") || null,
      many: (t) => (t.labels.length ? t.labels : [null]),
      render: (t) => (t.labels.length ? <span className="flex flex-wrap gap-1">{t.labels.map((l) => <Badge key={l}>{l}</Badge>)}</span> : blank),
    },
    { key: "start", label: "Start date", type: "date", hide: true, icon: <Calendar size={13} />, edit: { type: "date", value: (t) => t.start_on, save: (t, v) => save(t, "start_on", v, "row") }, fresh: { key: "start_on" }, get: (t) => t.start_on, render: (t) => day(t.start_on) ?? blank },
    { key: "estimate", label: "Estimate (hours)", type: "number", hide: true, icon: <Clock size={13} />, edit: { type: "number", value: (t) => t.estimate, save: (t, v) => save(t, "estimate", v, "row") }, fresh: { key: "estimate" }, get: (t) => t.estimate, render: (t) => (t.estimate == null ? blank : <span className="tabular-nums">{fmtNum(t.estimate)}</span>) },
    { key: "created", label: "Created", type: "date", hide: true, get: (t) => t.created_at, render: (t) => <span className="text-muted">{day(t.created_at)}</span> },
  ];
}

/** The status column of one project: its own columns, in their order. */
export function stateColumn<T extends Task>(states: State[], save: Save<T>): Column<T> {
  const tones = stateTones(states);
  const nameOf = (id: string | null) => states.find((s) => s.id === id)?.name ?? null;
  const idOf = (name: FieldValue) => states.find((s) => s.name === name)?.id ?? null;
  return {
    key: "state",
    label: "Status",
    type: "select",
    icon: <CircleDashed size={13} />,
    options: states.map((s) => s.name),
    tones,
    edit: { type: "select", options: states.map((s) => s.name), value: (t) => nameOf(t.state_id), save: (t, v) => (idOf(v) ? save(t, "state_id", idOf(v), "row") : Promise.resolve()) },
    fresh: { key: "state_id", to: idOf },
    get: (t) => nameOf(t.state_id),
    render: (t) => { const n = nameOf(t.state_id); return n ? <Badge tone={tones[n] ?? "gray"}>{n}</Badge> : blank; },
  };
}

/** A task on the board. */
const Chip = ({ children, ...rest }: { children: React.ReactNode; "aria-label"?: string }) => <span {...rest} className="flex h-6 items-center gap-1 rounded-md border border-line px-1.5">{children}</span>;

export function TaskCard({ task, code, team, closed, subs }: { task: Task; code: string | null; team: Mate[]; closed: boolean; subs?: { done: number; total: number } }) {
  const { ws } = useApp();
  const foot = task.due_at || subs?.total || task.priority !== "none" || task.assignees.length;
  return (
    <>
      {code ? <span className="block text-[12px] text-faint tabular-nums">{code}</span> : null}
      <span className={`block text-[13px] leading-5 font-medium wrap-anywhere ${closed ? "text-muted" : ""}`}>{task.title}</span>
      {task.labels.length ? <span className="mt-1.5 flex flex-wrap gap-1">{task.labels.map((l) => <Badge key={l}>{l}</Badge>)}</span> : null}
      {foot ? (
        <span className="mt-2 flex min-h-5 flex-wrap items-center gap-1.5 text-[12px]">
          {task.priority !== "none" ? <Chip><span style={{ color: `var(--${hue(priorityOf(task.priority).tone)}-9)` }}><Flag size={12} /></span>{priorityOf(task.priority).label}</Chip> : null}
          {task.due_at ? <Chip><Calendar size={12} className="text-faint" /><Due due={task.due_at} closed={closed} today={todayIn(ws.timezone)} /></Chip> : null}
          {subs?.total ? <Chip aria-label={`${subs.done} of ${subs.total} subtasks done`}><ListTree size={12} className="text-faint" />{subs.done}/{subs.total}</Chip> : null}
          {task.assignees.length ? <span className="ml-auto"><Faces who={task.assignees} team={team} /></span> : null}
        </span>
      ) : null}
    </>
  );
}

export async function newTask(sb: SupabaseClient, wsId: string, values: Record<string, unknown>): Promise<string> {
  const { data, error } = await sb.from("tasks").insert({ workspace_id: wsId, ...values }).select("id").single();
  if (error) throw new Error(saveError(error.message));
  return (data as { id: string }).id;
}

/** Rows typed or pasted into a list of tasks. All at once, or one by one when one of them can't be added, so the rest still are. */
export async function addTasks(sb: SupabaseClient, wsId: string, rows: Record<string, unknown>[]): Promise<Added[]> {
  const out: Added[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    const part = rows.slice(i, i + 200).map((r) => ({ workspace_id: wsId, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v != null && v !== "")) }));
    const { data, error } = await sb.from("tasks").insert(part, { defaultToNull: false }).select("id");
    if (!error) out.push(...(data as { id: string }[]).map((d) => ({ id: d.id, error: null })));
    else for (const r of part) out.push(await newTask(sb, wsId, r).then((id) => ({ id, error: null }), (e) => ({ id: null, error: saveError(e) })));
  }
  return out;
}

export const closedIn = (states: State[]) => { const shut = new Set(states.filter((s) => isClosed(s.kind)).map((s) => s.id)); return (t: Task) => (t.state_id ? shut.has(t.state_id) : !!t.done_at); };
