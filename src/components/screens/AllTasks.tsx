"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { ChoiceMenu } from "../CellPicker";
import { listSaver, useTeamChoices } from "../FieldColumns";
import { Building, CheckSquare, CircleDashed, Folder, Plus } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, deleteRecords } from "../Records";
import { Select } from "../Select";
import { Badge, Button, ErrorNote, Loading, must, Page, useApp, useLoad } from "../ui";
import { deleteLater, useHidden } from "../Undo";
import { KINDS, type State } from "@/lib/projects";
import { taskActions } from "./bulkTasks";
import { NewTaskIn } from "./NewTask";
import type { Unit } from "@/lib/planning";
import { blank } from "./shared";
import { TaskTabs } from "./TaskPlaces";
import { DayTask, loadCounts, ON_CARD, TASK, TaskCard, useTaskColumns, useTaskLabels, type Task } from "./taskBits";
import { TaskSheet } from "./TaskSheet";
import { useTimeline } from "./timelineBits";

type Any = Task & { projects: { id: string; name: string; key: string; archived_at: string | null; estimate_in: Unit } | null; companies: { id: string; name: string } | null };
type Whose = "assigned" | "created" | "following";
const WHOSE: { value: Whose | ""; label: string }[] = [{ value: "", label: "Everyone's" }, { value: "assigned", label: "Assigned to me" }, { value: "created", label: "Created by me" }, { value: "following", label: "Following" }];

/** "New task" where no project is open: it asks which project first. `initial` is what it starts with. */
export function useNewTask(to: Named[], refresh: () => void, initial?: { assignees: string[] }) {
  const [choosing, setChoosing] = useState(false);
  const [into, setInto] = useState<string | null>(null);
  const at = useRef<HTMLSpanElement>(null);
  return {
    ask: () => setChoosing(true),
    button: <span ref={at}><Button aria-haspopup="dialog" aria-expanded={choosing} onClick={() => setChoosing(true)}><Plus size={14} /> New task</Button></span>,
    dialogs: <>
      {choosing ? <ChoiceMenu anchor={at} label="Project for the new task" placeholder="Find a project" choices={to.map((p) => ({ value: p.id, label: p.name, look: <span className="flex min-w-0 items-center gap-2"><span className="min-w-0 wrap-anywhere">{p.name}</span><span className="text-[12px] text-faint">{p.key}</span></span> }))} picked={[]} onPick={(p) => { setChoosing(false); setInto(p); }} onClose={() => setChoosing(false)} onTab={() => setChoosing(false)} /> : null}
      {into ? <NewTaskIn key={into} project={into} initial={initial} onClose={() => { setInto(null); refresh(); }} onMade={(id) => { refresh(); if (id) setInto(null); }} /> : null}
    </>,
  };
}
/** The projects a task can go into. */
export function useProjectNames() {
  const { sb, ws } = useApp();
  return useLoad(async () => must(await sb.from("projects").select("id, name, key").eq("workspace_id", ws.id).is("archived_at", null).order("name")) as Named[], `${ws.id}:project-names`, `scr:${ws.id}:project-names`);
}

/** Every task someone can open, across projects and clients. */
export const AllTasksScreen = () => <TasksAcross>{(x) => <Page icon={<CheckSquare size={14} />} title="All tasks" flush actions={x.actions} tabs={<TaskTabs value="all" />} toolbar={x.toolbar}>{x.body}</Page>}</TasksAcross>;

type Show = "people" | "mine";
const SHOW: { value: Show | ""; label: string }[] = [{ value: "", label: "In its projects" }, { value: "people", label: "Assigned to its people" }, { value: "mine", label: "Assigned to me" }];
type Named = { id: string; name: string; key: string };

/** Tasks of several projects in one list, all of them or one team's. Projects have their own columns, so here status goes by the five kinds behind them. */
export function TasksAcross({ of, children }: { of?: { id: string; projects: Named[]; members: string[] }; children: (parts: { actions: React.ReactNode; toolbar: React.ReactNode; body: React.ReactNode }) => React.ReactNode }) {
  const { sb, ws, session } = useApp();
  const me = session.user.id;
  const hidden = useHidden();
  const [openId, setOpenId] = useState<string | null>(null);
  const team = useTeamChoices(sb, ws.id);
  const v = useViews(sb, ws.id, of ? "team_task" : "all_task", { team: of?.id, presets: [...(of ? [] : WHOSE.slice(1)).map((w) => ({ id: w.value, name: w.label, config: { extra: { whose: w.value } } })), { id: "board", name: "Board", config: { layout: "kanban" as const, board: "state" } }, { id: "timeline", name: "Timeline", config: { layout: "timeline" as const } }] });
  const finished = !!v.config.finished;
  const picked = (v.config.extra?.whose as string | undefined) ?? "";
  // A team's tasks are those of its projects, or everything its people have.
  const people = !!of && picked === "people", inside = of ? (people ? of.members : of.projects.map((p) => p.id)) : null;
  const which = inside ? `${of!.id}:${people}:${inside.join()}:` : "";
  const list = useLoad(
    async () => inside && !inside.length ? [] : allRows<Any>((a, b) => { const every = sb.from("tasks").select(`${TASK}, projects(id, name, key, archived_at, estimate_in), companies(id, name)`).eq("workspace_id", ws.id).is("archived_at", null), q = !inside ? every : people ? every.overlaps("assignees", inside) : every.in("project_id", inside); return (finished ? q : q.is("done_at", null)).order("created_at", { ascending: false }).order("id").range(a, b); }),
    `${ws.id}:all-tasks:${which}${finished}`,
    `scr:${ws.id}:all-tasks:${which}${finished}`,
  );
  const states = useLoad(() => allRows<State & { project_id: string }>((a, b) => sb.from("project_states").select("id, project_id, name, kind, position, projects!inner(workspace_id)").eq("projects.workspace_id", ws.id).order("position").order("id").range(a, b)), `${ws.id}:all-states`, `scr:${ws.id}:all-states`);
  const follows = useLoad(async () => new Set((await allRows<{ task_id: string }>((a, b) => sb.from("task_followers").select("task_id").eq("workspace_id", ws.id).eq("user_id", me).eq("following", true).order("task_id").range(a, b))).map((f) => f.task_id)), `${ws.id}:follows:${me}`);
  const projects = useProjectNames();
  const counts = useLoad(() => loadCounts(sb, ws.id, null, true), `${ws.id}:all-counts:${which}${list.data?.length}`);
  const refresh = () => { list.reload(); counts.reload(); follows.reload(); };
  const save = listSaver<Any>(sb, "task", { ...list, reload: refresh });
  const byState = useMemo(() => new Map(states.data?.map((s) => [s.id, s]) ?? []), [states.data]);
  const kindOf = (t: Any) => (t.state_id ? byState.get(t.state_id)?.kind : t.done_at ? "done" : "todo") ?? null;
  const closed = (t: Any) => { const k = kindOf(t); return k ? k === "done" || k === "cancelled" : !!t.done_at; };
  const code = (t: Any) => (t.projects && t.number ? `${t.projects.key}-${t.number}` : null);
  const where = (t: Any) => t.projects?.name ?? t.companies?.name ?? null;
  async function moveTo(t: Any, label: unknown) {
    const kind = KINDS.find((k) => k.label === label)?.value;
    if (!kind || kind === kindOf(t)) return;
    if (!t.project_id) {
      if (kind !== "done" && kind !== "todo") throw new Error("A client's task without a project is either to do or done");
      return save(t, "done_at", kind === "done" ? new Date().toISOString() : null, "row");
    }
    // The first column of that kind in the task's own project.
    const to = states.data?.find((s) => s.project_id === t.project_id && s.kind === kind);
    if (!to) throw new Error(`${where(t)} has no column for ${KINDS.find((k) => k.value === kind)!.label.toLowerCase()} tasks`);
    return save(t, "state_id", to.id, "row");
  }
  const tones = Object.fromEntries(KINDS.map((k) => [k.label, k.tone]));
  const place: Column<Any>[] = [
    {
      key: "where", label: "Project or client", type: "text", icon: <Folder size={13} />, get: where,
      groups: { options: (projects.data ?? []).map((p) => p.name), of: (t) => { const w = where(t); return w ? [w] : []; } },
      render: (t) => (t.projects ? <Link href={`/projects/${t.projects.id}`} onClick={(e) => e.stopPropagation()} className="wrap-anywhere hover:underline">{t.projects.name}</Link> : t.companies ? <Link href={`/clients/${t.companies.id}/tasks`} onClick={(e) => e.stopPropagation()} className="wrap-anywhere hover:underline">{t.companies.name}</Link> : blank),
      brief: (t) => <span className="flex items-center gap-1.5">{t.projects ? <Folder size={12} className="shrink-0" /> : <Building size={12} className="shrink-0" />}<span className="wrap-anywhere">{where(t)}</span></span>,
    },
    {
      key: "state", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: KINDS.filter((k) => finished || (k.value !== "done" && k.value !== "cancelled")).map((k) => k.label), tones,
      edit: { type: "select", options: KINDS.map((k) => k.label), value: (t) => KINDS.find((k) => k.value === kindOf(t))?.label ?? null, save: moveTo },
      get: (t) => KINDS.find((k) => k.value === kindOf(t))?.label ?? null,
      // Its own column's name, in the color of its kind.
      render: (t) => { const k = KINDS.find((x) => x.value === kindOf(t)); return k ? <Badge tone={k.tone}>{(t.state_id && byState.get(t.state_id)?.name) || k.label}</Badge> : blank; },
    },
  ];
  const live = list.data?.filter((t) => !hidden.has(t.id) && !t.projects?.archived_at) ?? null;
  const byId = new Map(live?.map((t) => [t.id, t]) ?? []);
  const whose = of ? (picked === "mine" ? "assigned" : "") : (picked as Whose | "");
  const board = v.config.layout === "kanban";
  const subtasks = v.config.subtasks ?? (!board || !!whose);
  const all = live?.filter((t) => (whose === "assigned" ? t.assignees.includes(me) : whose === "created" ? t.owner_id === me : whose === "following" ? !!follows.data?.has(t.id) : true) && (subtasks || !t.parent_id || !byId.has(t.parent_id))) ?? null;
  const labels = useTaskLabels(null, true);
  const columns = useTaskColumns(save, { unitOf: (t) => t.projects?.estimate_in, team, people: team, labels: [...new Set(labels.rows.map((l) => l.name))], tone: labels.tone, count: (t) => counts.data?.get(t.id), closed, code, state: place, under: (t) => (t.parent_id ? (byId.get(t.parent_id)?.title ?? null) : null), cards: board });
  const timeline = useTimeline({ project: null, on: v.config.layout === "timeline", list, all: live ?? [], done: closed, tone: (t) => KINDS.find((k) => k.value === kindOf(t))?.tone ?? "sky" });
  const rows = all ? applyView(all, columns, v.config) : null;
  const fresh = useNewTask(of ? of.projects : (projects.data ?? []), refresh);
  return children({
    actions: of && !of.projects.length ? null : fresh.button,
    toolbar: (
        <ViewBar
          columns={columns} v={v} timeline base={all ?? undefined} count={rows?.length} noun="tasks"
          lead={<Select className="!h-8 min-w-36" ariaLabel={of ? "Tasks to show" : "Whose tasks"} value={picked} onChange={(w) => v.setConfig({ ...v.config, extra: w ? { whose: w } : undefined })} options={of ? SHOW : WHOSE} />}
          switches={[{ label: "Subtasks", on: subtasks, set: (on) => v.setConfig({ ...v.config, subtasks: on === (!board || !!whose) ? undefined : on }) }, { label: "Finished tasks", on: finished, set: (on) => v.setConfig({ ...v.config, finished: on || undefined }) }]}
        />
    ),
    body: <>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows || !states.data ? (
        list.error ? null : <Loading shape="table" />
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="tasks"
          openId={openId}
          onOpen={(t) => setOpenId(t.id)}
          onNew={fresh.ask}
          onRename={(t, title) => save(t, "title", title, "row")}
          fills
          timeline={timeline}
          look={(t) => <DayTask task={t} closed={closed(t)} />}
          card={{ covers: ON_CARD, draw: (t, shown) => <TaskCard shown={shown} task={t} code={code(t)} team={team} closed={closed(t)} tone={labels.tone} count={counts.data?.get(t.id)} /> }}
          onDelete={(ids) => deleteLater(`Deleted ${countOf(ids.length, "tasks")}`, ids, () => deleteRecords(sb, "task", ids), refresh)}
          actions={taskActions(sb, refresh, (ids) => all.filter((t) => ids.includes(t.id) && closed(t)).length)}
        />
      )}
      {fresh.dialogs}
      {openId ? <TaskSheet key={openId} id={openId} onOpen={setOpenId} onClose={() => setOpenId(null)} onChanged={refresh} /> : null}
    </>,
  });
}
