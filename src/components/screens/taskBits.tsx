"use client";

import { timeText } from "@/lib/time";
import { allRows } from "../Records";
import { useEffect, useState } from "react";
import { Badge, hue, Avatar, must, useApp, useLoad } from "../ui";
import { useTeamChoices, type listSaver } from "../FieldColumns";
import { MENU, MENU_ROW, SEARCH, useFocusSoon } from "../CellPicker";
import { Floating } from "../Floating";
import { Ban, Calendar, CalendarSync, CheckSquare, CircleDashed, Clock, Eye, FileIcon, Flag, History, LinkIcon, Lock, ListTree, MessageCircle, Milestone, Package, Rocket, SearchIcon, Tag, UserIcon, Users } from "../Icons";
import type { Added, Column } from "../ListTools";
import type { TeamRow } from "../Records";
import type { FieldValue } from "@/lib/fieldTypes";
import { swapOne } from "@/lib/boardOrder";
import { fmtNum } from "@/lib/format";
import { isClosed, priorityOf, PRIORITIES, stateTones, type Mate, type Priority, type State, type Tone } from "@/lib/projects";
import { estimateText, unitLabel, type Unit } from "@/lib/planning";
import { todayIn } from "@/lib/quotes";
import { phaseTone, type Plan } from "./planBits";
import { releaseStateOf } from "@/lib/above";
import { useReleaseNames } from "./aboveNames";
import { blank, day, saveError } from "./shared";
import type { SupabaseClient } from "@supabase/supabase-js";

// What every place with tasks shares: a project's board and lists, My tasks and an open task.

export type Task = {
  id: string; title: string; project_id: string | null; state_id: string | null; number: number | null; parent_id: string | null; priority: Priority; assignees: string[]; labels: string[];
  start_on: string | null; due_at: string | null; estimate: number | null; done_at: string | null; board_position: number | null; created_at: string; archived_at: string | null; owner_id: string | null;
  cycle_id: string | null; milestone_id: string | null; release_id: string | null; modules: string[]; repeat_id: string | null; type_id: string | null; /** By field id. */ fields: Record<string, unknown>; /** The client sees it, where the project has a client page or guests. */ shared: boolean; /** Only for some people. */ private: boolean;
};
export const TASK = "id, title, project_id, state_id, number, parent_id, priority, assignees, labels, start_on, due_at, estimate, done_at, board_position, created_at, archived_at, owner_id, cycle_id, milestone_id, release_id, modules, repeat_id, shared, private, type_id, fields";

/** Who can be given a task, or named in a comment: the team, or whoever is in the project when it's private. */
export function useProjectPeople(project: { id: string; private: boolean; lead_id: string | null } | null | undefined): { team: Mate[]; people: Mate[]; reload: () => void; /** Whether everyone is in yet. */ ready: boolean } {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const closed = project?.private ? project : null;
  const inside = useLoad(
    async () => {
      if (!closed) return null;
      const [members, teams, all] = await Promise.all([sb.from("project_members").select("user_id").eq("project_id", closed.id), sb.from("team_projects").select("teams(team_members(user_id))").eq("project_id", closed.id), sb.rpc("team", { p_ws: ws.id })]);
      return [...(must(members) as { user_id: string }[]).map((m) => m.user_id), ...(must(teams) as unknown as { teams: { team_members: { user_id: string }[] } | null }[]).flatMap((t) => t.teams?.team_members.map((m) => m.user_id) ?? []), ...(must(all) as TeamRow[]).flatMap((m) => (m.role !== "member" && m.user_id ? [m.user_id] : [])), ...(closed.lead_id ? [closed.lead_id] : [])];
    },
    `project-people:${closed?.id}`,
  );
  return { team, people: closed ? team.filter((m) => inside.data?.includes(m.value)) : team, reload: inside.reload, ready: team.length > 0 && (!closed || !!inside.data) };
}

export const nameIn = (team: Mate[], id: string | null | undefined) => team.find((m) => m.value === id)?.label ?? "Former member";

export function Faces({ who, team, names = false }: { who: string[]; team: Mate[]; names?: boolean }) {
  if (names)
    return (
      <span className="flex flex-wrap gap-x-3 gap-y-1">
        {who.map((id) => (
          <span key={id} className="flex min-w-0 items-center gap-1.5">
            <Avatar label={nameIn(team, id)} size={16} />
            <span className="truncate" title={nameIn(team, id)}>{nameIn(team, id)}</span>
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

/** Teammates to tick in a menu. */
export const mateChoices = (people: Mate[]) => people.map((m) => ({ value: m.value, label: m.label, look: <span className="flex min-w-0 items-center gap-2"><Avatar label={m.label} size={18} /><span className="min-w-0 wrap-anywhere">{m.label}</span></span> }));

export function Due({ due, closed, today }: { due: string; closed: boolean; today: string }) {
  return <span className={closed ? "text-muted" : due < today ? "text-danger" : ""}>{due === today ? "Today" : day(due)}</span>;
}
export type Label = { id: string; project_id: string | null; name: string; color: Tone; grp: string; position: number };
/** The labels of a project (null: of clients' tasks), or of everything someone can open. */
export function useTaskLabels(project: string | null | undefined, all = false) {
  const { sb, ws } = useApp();
  const key = `${ws.id}:labels:${all ? "all" : project}`;
  const list = useLoad(async () => {
    if (!all && project === undefined) return [];
    const q = sb.from("task_labels").select("id, project_id, name, color, grp, position").eq("workspace_id", ws.id);
    return must(await (all ? q : project ? q.eq("project_id", project) : q.is("project_id", null)).order("position").order("name").limit(1000)) as Label[];
  }, key, `scr:${key}`);
  const rows = list.data ?? [];
  return { rows, reload: list.reload, tone: (name: string, of?: string | null): Tone => rows.find((l) => l.name === name && (of === undefined || l.project_id === of))?.color ?? "gray" };
}
export type ToneOf = (name: string, project?: string | null) => Tone;

export const PriorityTag = ({ value }: { value: string }) => <Badge tone={priorityOf(value).tone}>{priorityOf(value).label}</Badge>;

const SEEN = ["Visible to client", "Hidden"];
type Save<T extends { id: string }> = ReturnType<typeof listSaver<T>>;
type Opts<T> = { /** Its project shows tasks to the client. */ client?: boolean; /** Minutes logged on each task. */ logged?: Map<string, number>; team: Mate[]; people: Mate[]; labels: string[]; closed: (t: T) => boolean; code: (t: T) => string | null; tone: ToneOf; count?: (t: T) => Count | undefined; state: Column<T>[]; under?: (t: T) => string | null; /** On cards, subtasks and what blocks a task show unless they're turned off. */ cards?: boolean; /** The parts its project turned on. */ plan?: Plan; /** What its project estimates in. Without it, each task says. */ unit?: Unit; unitOf?: (t: T) => Unit | undefined };

/** The columns every list of tasks has. `state` goes in after the title. */
export function useTaskColumns<T extends Task>(save: Save<T>, o: Opts<T>): Column<T>[] {
  const { ws } = useApp();
  const today = todayIn(ws.timezone);
  const releases = useReleaseNames().data ?? [];
  const release = (t: T) => releases.find((r) => r.id === t.release_id);
  const labelsOf = (v: FieldValue) => (Array.isArray(v) ? v.map(String) : []);
  const idOf = (name: string) => o.people.find((m) => m.label === name)?.value ?? o.team.find((m) => m.label === name)?.value;
  /** From one person's group to another's. Whoever isn't on the team any more shares a group. */
  const swapPerson = async (t: T, from: string, to: string) => {
    if (to && !idOf(to)) throw new Error("Only people on your team can be assigned");
    return save(t, "assignees", swapOne(t.assignees, from ? (t.assignees.find((id) => nameIn(o.team, id) === from) ?? "") : "", to ? idOf(to)! : ""), "row");
  };
  const counted = (key: "files" | "links" | "comments", label: string, icon: React.ReactNode): Column<T> => ({ key, label, type: "number", hide: true, icon, get: (t) => o.count!(t)?.[key] || null, render: (t) => { const n = o.count!(t)?.[key]; return n ? <span className="tabular-nums">{fmtNum(n)}</span> : blank; } });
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
            <span className={`font-medium wrap-anywhere ${o.closed(t) ? "text-muted" : ""}`}>{t.private ? <Lock size={12} className="mr-1 inline align-[-1px] text-faint" aria-label="Only for some people" /> : null}{t.title}</span>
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
      brief: (t) => <Faces who={t.assignees} team={o.team} />,
      groups: { several: true, options: o.people.map((m) => m.label), of: (t) => [...new Set(t.assignees.map((id) => nameIn(o.team, id)))], move: swapPerson },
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
      render: (t) => (t.labels.length ? <span className="flex flex-wrap gap-1">{t.labels.map((l) => <Badge key={l} tone={o.tone(l, t.project_id)}>{l}</Badge>)}</span> : blank),
      tones: Object.fromEntries(o.labels.map((l) => [l, o.tone(l)])),
      groups: { several: true, options: o.labels, of: (t) => t.labels, move: (t, from, to) => save(t, "labels", swapOne(t.labels, from, to), "row") },
      brief: (t) => <span className="flex flex-wrap gap-1">{t.labels.map((l) => <Badge key={l} tone={o.tone(l, t.project_id)}>{l}</Badge>)}</span>,
    },
    { key: "start", label: "Start date", type: "date", hide: true, icon: <Calendar size={13} />, edit: { type: "date", value: (t) => t.start_on, save: (t, v) => save(t, "start_on", v, "row") }, fresh: { key: "start_on" }, get: (t) => t.start_on, render: (t) => day(t.start_on) ?? blank },
    ...planColumns(save, o, today),
    ...(releases.length ? [{
      key: "release", label: "Release", type: "select" as const, hide: true, icon: <Rocket size={13} />, options: releases.map((r) => r.name), tones: Object.fromEntries(releases.map((r) => [r.name, releaseStateOf(r.state).tone])),
      edit: { type: "select" as const, options: releases.filter((r) => r.state === "open").map((r) => r.name), value: (t: T) => release(t)?.name ?? null, save: (t: T, v: FieldValue) => save(t, "release_id", releases.find((r) => r.name === v)?.id ?? null, "row") },
      get: (t: T) => release(t)?.name ?? null, render: (t: T) => { const r = release(t); return r ? <Badge tone={releaseStateOf(r.state).tone}>{r.name}</Badge> : blank; },
    }] : []),
    {
      key: "estimate", label: o.unit ? unitLabel(o.unit) : "Estimate", type: "number", hide: true, icon: <Clock size={13} />,
      edit: { type: "number", value: (t) => t.estimate, save: (t, v) => save(t, "estimate", v, "row") }, fresh: { key: "estimate" }, get: (t) => t.estimate,
      render: (t) => (t.estimate == null ? blank : <span className="tabular-nums">{o.unit && o.unit !== "sizes" ? fmtNum(t.estimate) : estimateText(t.estimate, o.unit ?? o.unitOf?.(t))}</span>),
    },
    ...(o.logged ? [{ key: "logged", label: "Logged", type: "number" as const, hide: o.cards, icon: <History size={13} />, get: (t: T) => { const n = o.logged!.get(t.id); return n ? Math.round((n / 60) * 100) / 100 : null; }, sumAs: (t: T) => { const n = o.logged!.get(t.id); return n ? n / 60 : null; }, render: (t: T) => (o.logged!.get(t.id) ? <span className="tabular-nums">{timeText(o.logged!.get(t.id)!)}</span> : blank) }] : []),
    ...(o.count
      ? [
          { key: "subs", label: "Subtasks", type: "number", hide: !o.cards, icon: <ListTree size={13} />, get: (t) => o.count!(t)?.subs || null, render: (t) => { const c = o.count!(t); return c?.subs ? <span className="tabular-nums">{c.done} of {c.subs}</span> : blank; } },
          { key: "blocked", label: "Blocked", type: "select", hide: !o.cards, icon: <Ban size={13} />, options: ["Blocked"], tones: { Blocked: "red" }, get: (t) => (o.count!(t)?.blocked && !o.closed(t) ? "Blocked" : null), render: (t) => (o.count!(t)?.blocked && !o.closed(t) ? <Badge tone="red">Blocked</Badge> : blank) },
          counted("files", "Files", <FileIcon size={13} />),
          counted("links", "Links", <LinkIcon size={13} />),
          counted("comments", "Comments", <MessageCircle size={13} />),
        ] satisfies Column<T>[]
      : []),
    ...(o.client ? [{ key: "shared", label: "Client", type: "select" as const, hide: true, icon: <Eye size={13} />, options: SEEN, tones: { [SEEN[0]!]: "sky" as const, [SEEN[1]!]: "gray" as const }, edit: { type: "select" as const, options: SEEN, value: (t: T) => (t.shared ? SEEN[0]! : SEEN[1]!), save: (t: T, v: FieldValue) => save(t, "shared", v === SEEN[0], "row") }, fresh: { key: "shared", to: (v: FieldValue) => v === SEEN[0] }, get: (t: T) => (t.shared ? SEEN[0]! : SEEN[1]!), render: (t: T) => (t.shared ? <Badge tone="sky">{SEEN[0]}</Badge> : blank) }] : []),
    { key: "creator", label: "Created by", type: "text", hide: true, icon: <UserIcon size={13} />, get: (t) => (t.owner_id ? nameIn(o.team, t.owner_id) : null), render: (t) => (t.owner_id ? <Faces who={[t.owner_id]} team={o.team} names /> : blank) },
    { key: "created", label: "Created", type: "date", hide: true, get: (t) => t.created_at, render: (t) => <span className="text-muted">{day(t.created_at)}</span> },
  ];
}

/** Cycle, milestone and modules, for a project that uses them. */
function planColumns<T extends Task>(save: Save<T>, o: Opts<T>, today: string): Column<T>[] {
  const p = o.plan;
  if (!p) return [];
  const out: Column<T>[] = [];
  const one = (key: "cycle" | "milestone", label: string, icon: React.ReactNode, all: { id: string; name: string }[], open: string[], tones: Record<string, Tone>): Column<T> => {
    const field = `${key}_id` as "cycle_id" | "milestone_id";
    const nameOf = (id: string | null) => all.find((x) => x.id === id)?.name ?? null;
    const idOf = (v: FieldValue) => all.find((x) => x.name === v)?.id ?? null;
    return {
      key, label, type: "select", hide: o.cards, icon, options: all.map((x) => x.name), tones,
      edit: { type: "select", options: open, value: (t) => nameOf(t[field]), save: (t, v) => save(t, field, idOf(v), "row") },
      fresh: { key: field, to: idOf }, get: (t) => nameOf(t[field]), render: (t) => { const n = nameOf(t[field]); return n ? <Badge tone={tones[n] ?? "gray"}>{n}</Badge> : blank; },
    };
  };
  if (p.parts.includes("cycles")) out.push(one("cycle", "Cycle", <CalendarSync size={13} />, p.cycles, p.cycles.filter((c) => !c.ended_at).map((c) => c.name), Object.fromEntries(p.cycles.map((c) => [c.name, phaseTone(c, today)]))));
  if (p.parts.includes("modules")) {
    const name = (id: string) => p.modules.find((m) => m.id === id)?.name ?? [];
    const names = (t: T) => t.modules.flatMap(name);
    const ids = (v: FieldValue) => (Array.isArray(v) ? v.flatMap((n) => p.modules.find((m) => m.name === n)?.id ?? []) : []);
    const all = p.modules.map((m) => m.name);
    out.push({
      key: "modules", label: "Modules", type: "text", hide: o.cards, icon: <Package size={13} />, edit: { type: "multi_select", options: all, value: names, save: (t, v) => save(t, "modules", ids(v), "row") },
      fresh: { key: "modules", edit: { type: "multi_select", options: all }, to: ids }, get: (t) => names(t).join(", ") || null, many: (t) => (names(t).length ? names(t) : [null]),
      render: (t) => (names(t).length ? <span className="flex flex-wrap gap-1">{names(t).map((n) => <Badge key={n}>{n}</Badge>)}</span> : blank),
      groups: { several: true, options: all, of: names, move: (t, from, to) => save(t, "modules", ids(swapOne(names(t), from, to)), "row") },
    });
  }
  if (p.parts.includes("milestones")) out.push(one("milestone", "Milestone", <Milestone size={13} />, p.milestones, p.milestones.map((m) => m.name), Object.fromEntries(p.milestones.map((m) => [m.name, m.done_at ? "gray" : m.due_on && m.due_on < today ? "red" : "violet"]))));
  return out;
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

export type Count = { subs: number; done: number; blocked: boolean; files: number; links: number; comments: number };
/** What the card below already says, so its fields aren't listed again. */
export const ON_CARD = ["title", "type", "labels", "priority", "due", "assignees", "subs", "blocked", "files", "links", "comments"];
export function TaskCard({ task, code, team, closed, tone, count, shown, kind }: { /** Its type, when that isn't the usual one. */ kind?: React.ReactNode; /** Which fields this view shows. */ shown: (key: string) => boolean; task: Task; code: string | null; team: Mate[]; closed: boolean; tone: ToneOf; count?: Count }) {
  const { ws } = useApp();
  const due = shown("due") && task.due_at;
  const priority = shown("priority") && task.priority !== "none";
  const blocked = shown("blocked") && count?.blocked && !closed;
  const subs = shown("subs") && count?.subs;
  const who = shown("assignees") && task.assignees.length;
  const extras = ([["files", FileIcon, "files"], ["links", LinkIcon, "links"], ["comments", MessageCircle, "comments"]] as const).filter(([key]) => shown(key) && count?.[key]);
  const foot = due || subs || blocked || priority || who || extras.length;
  return (
    <>
      {code || kind ? <span className="flex min-h-5 flex-wrap items-center gap-x-2 text-[12px] text-faint tabular-nums">{code}{shown("type") ? kind : null}</span> : null}
      <span className={`block text-[13px] leading-5 font-medium wrap-anywhere ${closed ? "text-muted" : ""}`}>{task.private ? <Lock size={12} className="mr-1 inline align-[-1px] text-faint" aria-label="Only for some people" /> : null}{task.title}</span>
      {shown("labels") && task.labels.length ? <span className="mt-1.5 flex flex-wrap gap-1">{task.labels.map((l) => <Badge key={l} tone={tone(l, task.project_id)}>{l}</Badge>)}</span> : null}
      {foot ? (
        <span className="mt-2 flex min-h-5 flex-wrap items-center gap-1.5 text-[12px]">
          {priority ? <Chip><span style={{ color: `var(--${hue(priorityOf(task.priority).tone)}-9)` }}><Flag size={12} /></span>{priorityOf(task.priority).label}</Chip> : null}
          {due ? <Chip><Calendar size={12} className="text-faint" /><Due due={due} closed={closed} today={todayIn(ws.timezone)} /></Chip> : null}
          {blocked ? <Chip><Ban size={12} className="text-danger" />Blocked</Chip> : null}
          {subs ? <Chip aria-label={`${count!.done} of ${subs} subtasks done`}><ListTree size={12} className="text-faint" />{count!.done}/{subs}</Chip> : null}
          {extras.map(([key, Icon, name]) => <Chip key={key} aria-label={`${count![key]} ${name}`}><Icon size={12} className="text-faint" />{count![key]}</Chip>)}
          {who ? <span className="ml-auto"><Faces who={task.assignees} team={team} /></span> : null}
        </span>
      ) : null}
    </>
  );
}

/** A project's own fields come by their id, and are kept together. */
const FIELD_ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;
function inFields(values: Record<string, unknown>): Record<string, unknown> {
  const own = Object.entries(values).filter(([k]) => FIELD_ID.test(k));
  return own.length ? { ...Object.fromEntries(Object.entries(values).filter(([k]) => !FIELD_ID.test(k))), fields: Object.fromEntries(own) } : values;
}
export async function newTask(sb: SupabaseClient, wsId: string, values: Record<string, unknown>): Promise<string> {
  const { data, error } = await sb.from("tasks").insert({ workspace_id: wsId, ...inFields(values) }).select("id").single();
  if (error) throw new Error(saveError(error.message));
  return (data as { id: string }).id;
}

/** Rows typed or pasted into a list of tasks. All at once, or one by one when one of them can't be added, so the rest still are. */
export async function addTasks(sb: SupabaseClient, wsId: string, rows: Record<string, unknown>[]): Promise<Added[]> {
  const out: Added[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    const part = rows.slice(i, i + 200).map((r) => ({ workspace_id: wsId, ...inFields(Object.fromEntries(Object.entries(r).filter(([, v]) => v != null && v !== ""))) }));
    const { data, error } = await sb.from("tasks").insert(part, { defaultToNull: false }).select("id");
    if (!error) out.push(...(data as { id: string }[]).map((d) => ({ id: d.id, error: null })));
    else for (const r of part) out.push(await newTask(sb, wsId, r).then((id) => ({ id, error: null }), (e) => ({ id: null, error: saveError(e) })));
  }
  return out;
}

export const closedIn = (states: State[]) => { const shut = new Set(states.filter((s) => isClosed(s.kind)).map((s) => s.id)); return (t: Task) => (t.state_id ? shut.has(t.state_id) : !!t.done_at); };

/** Each task's subtasks and whether something open blocks it: of a project, or of what's assigned to whoever is signed in. */
export const loadCounts = async (sb: SupabaseClient, wsId: string, project: string | null, all = false) =>
  new Map((await allRows<Count & { task_id: string }>((a, b) => sb.rpc("task_counts", { p_ws: wsId, p_project: project, p_all: all }).order("task_id").range(a, b))).map((c) => [c.task_id, c]));

export type Found = { id: string; title: string; code: string | null; closed: boolean; project?: string };
/** Finds another task by number or by words, across every project someone can open. */
export function TaskPicker({ anchor, label, not, onPick, onClear, onClose }: { anchor: React.RefObject<HTMLElement | null>; label: string; /** The task it's for, which isn't found. */ not?: string; onPick: (t: Found) => void; /** Offers to take off the one that's picked. */ onClear?: () => void; onClose: () => void }) {
  const { sb, ws } = useApp();
  const input = useFocusSoon();
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [hot, setHot] = useState(0);
  useEffect(() => { const wait = setTimeout(() => setAsked(q.trim()), 200); return () => clearTimeout(wait); }, [q]);
  const found = useLoad(async () => must(await sb.rpc("task_find", { p_ws: ws.id, p_words: asked, p_not: not ?? null })) as Found[], `find:${not}:${asked}`);
  const rows = found.data ?? [];
  const last = rows.length + (onClear ? 1 : 0);
  const pick = (i: number) => { if (rows[i]) onPick(rows[i]); else if (onClear) onClear(); onClose(); };
  const row = (i: number, body: React.ReactNode) => (
    <div key={i} role="option" aria-selected={i === hot} onMouseMove={() => i !== hot && setHot(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)} className={`${MENU_ROW} cursor-pointer ${i === hot ? "bg-hover" : ""}`}>{body}</div>
  );
  return (
    <Floating anchor={anchor} matchWidth={320} onClose={onClose} role="dialog" aria-label={label} className={MENU}>
      <label className={SEARCH}>
        <SearchIcon size={14} className="shrink-0 text-faint" />
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setHot(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (last) setHot((hot + (e.key === "ArrowDown" ? 1 : last - 1)) % last); }
            // What's on screen has to belong to what was typed.
            else if (e.key === "Enter") { e.preventDefault(); if (q.trim() === asked && last) pick(hot); }
            else if (e.key === "Tab") { e.preventDefault(); onClose(); }
          }}
          placeholder="Title or number"
          aria-label={label}
          className="min-w-20 flex-1 bg-transparent py-0.5 text-[13px] text-ink outline-none placeholder:text-faint"
        />
      </label>
      <div role="listbox" aria-label={label} className="flex max-h-64 flex-col gap-px overflow-y-auto">
        {rows.map((t, i) => row(i, <span className="min-w-0"><span className={`block wrap-anywhere ${t.closed ? "text-muted line-through" : ""}`}>{t.title}</span><span className="block text-[12px] text-faint wrap-anywhere">{t.code} in {t.project}</span></span>))}
        {found.error ? <p className="px-2 py-1.5 text-danger">Couldn&apos;t load tasks</p> : found.data && !rows.length ? <p className="px-2 py-1.5 text-faint">No matches</p> : null}
        {onClear ? row(rows.length, <span className="text-muted">Clear</span>) : null}
      </div>
    </Floating>
  );
}

/** A task in a day of the calendar. */
export const DayTask = ({ task, closed }: { task: Task; closed: boolean }) => (
  <span className={`flex items-start gap-1.5 ${closed ? "text-muted line-through" : ""}`}>
    {task.priority === "none" ? null : <span className="mt-0.5 shrink-0" style={{ color: `var(--${hue(priorityOf(task.priority).tone)}-9)` }}><Flag size={11} /></span>}
    <span className="min-w-0 wrap-anywhere">{task.title}</span>
  </span>
);
