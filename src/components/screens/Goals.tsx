"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ChoiceMenu } from "../CellPicker";
import { askConfirm } from "../Dialogs";
import { EditableField } from "../EditableField";
import { useTeamChoices } from "../FieldColumns";
import { Activity, AlignLeft, Calendar, CheckSquare, CircleDashed, Folder, Gauge, LinkIcon, MoreHorizontal, Plus, Tag, Target, Trash, User, X } from "../Icons";
import { applyView, countOf, listError, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Modal } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { allRows } from "../Records";
import { Select } from "../Select";
import { Avatar, Badge, Button, Empty, ErrorNote, Field, IconButton, Input, Loading, must, Page, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { goalClosed, goalStateOf, GOAL_STATES, worstHealth, type GoalState } from "@/lib/above";
import { healthOf, HEALTHS } from "@/lib/planning";
import { share, type ProjectStatus, type Tone } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { dropRows, GOAL, rowSaver, setRow, StageTag, TASK_ROW, TaskRows, Text, useAboveProgress, useDates, useMine, useStages, type Goal, type TaskRow } from "./aboveBits";
import { Part, PLAN_PAGE, ROW, ROW_END } from "./Cycles";
import { HealthTag, useToday } from "./planBits";
import { loadProgress, ProgressBar, ProjectIcon } from "./projectBits";
import { ProjectTabs } from "./ProjectPlaces";
import { copyLink } from "./quoteBits";
import { blank, day, saveError } from "./shared";
import { Due, nameIn } from "./taskBits";
import { TaskSheet } from "./TaskSheet";

type Linked = { goal_id: string; project_id: string; projects: { status: string; archived_at: string | null } | null };

/** The last update's health of every project someone can open. */
function useHealth() {
  const { sb, ws } = useApp();
  return useLoad(async () => new Map((must(await sb.rpc("project_health", { p_ws: ws.id })) as { project_id: string; health: string }[]).map((h) => [h.project_id, h.health])), `${ws.id}:goal-health`, `scr:${ws.id}:goal-health`);
}
/** Only projects still going say how a goal is doing. */
const going = (p: { status: string; archived_at: string | null } | null) => !!p && p.status !== "done" && !p.archived_at;

export function GoalsScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const today = useToday();
  const hidden = useHidden();
  const mine = useMine();
  const team = useTeamChoices(sb, ws.id);
  const [adding, setAdding] = useState(false);
  const list = useLoad(() => allRows<Goal>((a, b) => sb.from("goals").select(GOAL).eq("workspace_id", ws.id).order("due_on", { nullsFirst: false }).order("created_at").order("id").range(a, b)), `${ws.id}:goals`, `scr:${ws.id}:goals`);
  const links = useLoad(() => allRows<Linked>((a, b) => sb.from("goal_projects").select("goal_id, project_id, projects(status, archived_at)").eq("workspace_id", ws.id).order("goal_id").order("project_id").range(a, b)), `${ws.id}:goal-links`, `scr:${ws.id}:goal-links`);
  const health = useHealth();
  const progress = useAboveProgress();
  const save = rowSaver<Goal>(sb, "goals", list);
  const v = useViews(sb, ws.id, "goal", { presets: [{ id: "board", name: "Board", config: { layout: "kanban", board: "state" } }, { id: "timeline", name: "Timeline", config: { layout: "timeline" } }] });
  const linked = new Map<string, Linked[]>();
  for (const l of links.data ?? []) linked.set(l.goal_id, [...(linked.get(l.goal_id) ?? []), l]);
  const doing = (g: Goal) => (goalClosed(g.state) ? null : worstHealth((linked.get(g.id) ?? []).filter((l) => going(l.projects)).map((l) => health.data?.get(l.project_id))));
  const lead = (g: Goal) => team.find((m) => m.value === g.lead_id)?.label ?? null;
  const columns: Column<Goal>[] = [
    { key: "name", label: "Goal", type: "text", first: true, icon: <Target size={13} />, get: (g) => g.name, render: (g) => <span className="font-medium wrap-anywhere">{g.name}</span> },
    { key: "state", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: GOAL_STATES.map((s) => s.label), tones: Object.fromEntries(GOAL_STATES.map((s) => [s.label, s.tone])), edit: { type: "select", options: GOAL_STATES.map((s) => s.label), value: (g) => goalStateOf(g.state).label, save: (g, x) => save(g, { state: GOAL_STATES.find((s) => s.label === x)?.value ?? "planned" }) }, get: (g) => goalStateOf(g.state).label, render: (g) => <Badge tone={goalStateOf(g.state).tone}>{goalStateOf(g.state).label}</Badge> },
    { key: "progress", label: "Progress", type: "number", width: 170, icon: <CheckSquare size={13} />, get: (g) => { const p = progress.of(g.id); return p ? share(p.done, p.total) : null; }, render: (g) => (progress.ready ? <ProgressBar p={progress.of(g.id)} /> : blank) },
    { key: "health", label: "Health", type: "select", icon: <Activity size={13} />, options: HEALTHS.map((h) => h.label), tones: Object.fromEntries(HEALTHS.map((h) => [h.label, h.tone])), get: (g) => { const h = doing(g); return h ? healthOf(h).label : null; }, render: (g) => { const h = doing(g); return h ? <HealthTag value={h} /> : blank; } },
    { key: "projects", label: "Projects", type: "number", icon: <Folder size={13} />, get: (g) => linked.get(g.id)?.length ?? null, render: (g) => (linked.get(g.id)?.length ? <span className="tabular-nums">{linked.get(g.id)!.length}</span> : blank) },
    { key: "lead", label: "Lead", type: "select", icon: <User size={13} />, options: team.map((m) => m.label), edit: { type: "user", people: team, value: (g) => g.lead_id, save: (g, x) => save(g, { lead_id: x ? String(x) : null }) }, get: lead, render: (g) => (lead(g) ? <span className="flex items-center gap-1.5"><Avatar label={lead(g)!} size={16} /><span className="wrap-anywhere">{lead(g)}</span></span> : blank) },
    { key: "due", label: "Due date", type: "date", icon: <Calendar size={13} />, edit: { type: "date", value: (g) => g.due_on, save: (g, x) => save(g, { due_on: x ? String(x) : null }) }, get: (g) => g.due_on, render: (g) => (g.due_on ? <Due due={g.due_on} closed={goalClosed(g.state)} today={today} /> : blank) },
    { key: "start", label: "Start date", type: "date", hide: true, icon: <Calendar size={13} />, edit: { type: "date", value: (g) => g.start_on, save: (g, x) => save(g, { start_on: x ? String(x) : null }) }, get: (g) => g.start_on, render: (g) => day(g.start_on) ?? blank },
    { key: "created", label: "Created", type: "date", hide: true, get: (g) => g.created_at, render: (g) => <span className="text-muted">{day(g.created_at)}</span> },
  ];
  const all = list.data?.filter((g) => !hidden.has(g.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const timeline = useDates<Goal>("goals", { list, all: all ?? [], done: (g) => goalClosed(g.state), tone: (g) => goalStateOf(g.state).tone });
  const button = <Button onClick={() => setAdding(true)}><Plus size={14} /> New goal</Button>;
  return (
    <Page icon={<Folder size={14} />} title="Projects" flush actions={button} tabs={<ProjectTabs value="goals" />} toolbar={<ViewBar columns={columns} v={v} timeline gallery base={all ?? undefined} count={rows?.length} noun="goals" />}>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : !all || !rows ? <Loading shape="table" /> : !all.length ? (
        <Empty figure="format" title="No goals yet" action={button}>A goal is something several projects or tasks work toward, like ten new retainer clients this year.</Empty>
      ) : (
        <ListTable
          columns={columns} base={all} rows={rows} v={v} noun="goals" timeline={timeline}
          onOpen={(g) => router.push(`/projects/goals/${g.id}`)}
          onNew={() => setAdding(true)}
          onRename={(g, name) => save(g, { name })}
          card={{ covers: ["name", "progress"], draw: (g) => <><span className="block text-[13px] leading-5 font-medium wrap-anywhere">{g.name}</span><span className="mt-2 block text-[12px]"><ProgressBar p={progress.of(g.id)} /></span></> }}
          onDelete={(ids) => { if (!all.filter((g) => ids.includes(g.id)).every(mine)) return listError("You can delete goals you made or lead"); deleteLater(`Deleted ${countOf(ids.length, "goals")}`, ids, () => dropRows(sb, "goals", ids), list.reload); }}
        />
      )}
      {adding ? <NewGoal onClose={() => setAdding(false)} onMade={(id) => router.push(`/projects/goals/${id}`)} /> : null}
    </Page>
  );
}

function NewGoal({ onClose, onMade }: { onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws, session } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const [v, setV] = useState({ name: "", lead_id: session.user.id as string | null, due_on: null as string | null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (busy) return;
    if (!v.name.trim()) return setError("Name required");
    setBusy(true);
    const { data, error: e } = await sb.from("goals").insert({ workspace_id: ws.id, ...v }).select("id").single();
    if (!e) return onMade((data as { id: string }).id);
    setBusy(false);
    setError(saveError(e.message));
  }
  return (
    <Modal title="New goal" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void add()}>Create</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name"><Input aria-label="Name" autoFocus maxLength={200} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field icon={<User />} label="Lead"><Select ariaLabel="Lead" value={v.lead_id ?? ""} onChange={(id) => setV({ ...v, lead_id: id || null })} options={[{ value: "", label: "Nobody" }, ...team.map((m) => ({ value: m.value, label: m.label }))]} /></Field>
          <Field icon={<Calendar />} label="Due date (optional)"><Input aria-label="Due date" type="date" value={v.due_on ?? ""} onChange={(e) => setV({ ...v, due_on: e.target.value || null })} /></Field>
        </div>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

type Inside = { project_id: string; projects: { id: string; name: string; color: Tone; private: boolean; status: ProjectStatus; stage_id: string | null; archived_at: string | null } | null };

/** One goal: what it's about, the projects and tasks that work toward it, and how far they are. */
export function GoalScreen({ id }: { id: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const today = useToday();
  const mine = useMine();
  const team = useTeamChoices(sb, ws.id);
  const { stages } = useStages();
  const [openId, setOpenId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const pick = useRef<HTMLSpanElement>(null);
  const goal = useLoad(async () => must(await sb.from("goals").select(GOAL).eq("id", id).maybeSingle()) as Goal | null, `goal:${id}`, `scr:goal:${id}`);
  const inside = useLoad(async () => {
    const [projects, tasks] = await Promise.all([
      sb.from("goal_projects").select("project_id, projects(id, name, color, private, status, stage_id, archived_at)").eq("goal_id", id).order("created_at"),
      allRows<{ tasks: (TaskRow & { trashed_at: string | null }) | null }>((a, b) => sb.from("goal_tasks").select(`task_id, tasks(${TASK_ROW})`).eq("goal_id", id).order("task_id").range(a, b)),
    ]);
    return { projects: (must(projects) as unknown as Inside[]).flatMap((x) => (x.projects ? [x.projects] : [])), tasks: tasks.flatMap((x) => (x.tasks && !x.tasks.trashed_at ? [x.tasks] : [])) };
  }, `goal-inside:${id}`, `scr:goal-inside:${id}`);
  const names = useLoad(async () => must(await sb.from("projects").select("id, name").eq("workspace_id", ws.id).is("archived_at", null).order("name").limit(1000)) as { id: string; name: string }[], `${ws.id}:project-names-all`);
  const each = useLoad(() => loadProgress(sb, ws), `${ws.id}:progress`, `scr:${ws.id}:progress`);
  const health = useHealth();
  const progress = useAboveProgress();
  const g = goal.data;
  const back = { label: "Goals", onClick: () => router.push("/projects/goals") };
  if (goal.data === null && !goal.error) return <Page icon={<Target size={14} />} title="Goal" back={back}><Empty figure="padlock" title="This goal isn't available" action={<Button onClick={back.onClick}>Open goals</Button>} /></Page>;
  if (!g) return <Page icon={<Target size={14} />} title="Goal" back={back}>{goal.error ? <ErrorNote message={goal.error} /> : <Loading shape="record" />}</Page>;
  const edits = mine(g);
  const refresh = () => { inside.reload(); progress.reload(); each.reload(); };
  const put = async (patch: Partial<Goal>) => { try { await setRow(sb, "goals", id, patch); } catch (e) { notify(plainError(e, "Couldn't save")); return false; } goal.reload(); return true; };
  const run = async (what: () => PromiseLike<{ error: { message: string } | null }>) => { const { error } = await withRetry(what); if (error && !/duplicate key/.test(error.message)) notify(/row-level security/.test(error.message) ? "Only the goal's lead or the project's lead can do this" : plainError(error.message, "Couldn't save")); refresh(); };
  // One that isn't theirs to take out isn't an error, only nothing that was deleted.
  const cut = async (from: "goal_projects" | "goal_tasks", key: "project_id" | "task_id", x: string) => { const { data, error } = await withRetry(() => sb.from(from).delete().eq("goal_id", id).eq(key, x).select("goal_id")); if (error) notify(plainError(error.message, "Couldn't save")); else if (!data?.length) notify("Only the goal's lead or the project's lead can do this"); refresh(); };
  const p = progress.of(id), state = goalStateOf(g.state);
  const doing = goalClosed(g.state) ? null : worstHealth((inside.data?.projects ?? []).filter(going).map((x) => health.data?.get(x.id)));
  const left = progress.left(id);
  const open = inside.data?.projects ?? [];
  async function remove() {
    if (!(await askConfirm(`Delete “${g!.name}”?`, { body: "Its projects and tasks stay.", ok: "Delete", danger: true }))) return;
    router.push("/projects/goals");
    deleteLater(`Deleted ${g!.name}`, [id], () => dropRows(sb, "goals", [id]));
  }
  return (
    <Page
      back={back} icon={<Target size={14} />} title={g.name} flush
      onRename={edits ? (name) => void put({ name }) : undefined}
      badge={<><Badge tone={state.tone}>{state.label}</Badge>{doing ? <HealthTag value={doing} /> : null}</>}
      actions={<Menu label="More actions" icon={<MoreHorizontal size={16} />} items={[{ label: "Copy link", icon: <LinkIcon size={14} />, onClick: () => void copyLink(`${window.location.origin}/projects/goals/${id}`) }, ...(edits ? [{ label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() }] : [])]} />}
    >
      <div className="lg:grid lg:min-h-full lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className={PLAN_PAGE}>
          <Text icon={<AlignLeft />} title="Description" doc={g.doc} people={team} team={team} edits={edits} empty="What does reaching this look like, and why does it matter?" onSave={(doc) => put({ doc })} />
          <Part icon={<Folder />} title="Projects" count={open.length || undefined} action={<span ref={pick}><Button variant="ghost" aria-haspopup="dialog" aria-expanded={picking} onClick={() => setPicking(true)}><Plus size={13} /> Add project</Button></span>}>
            {inside.error ? <ErrorNote message={inside.error} /> : !inside.data ? <Loading /> : !open.length ? <p className="py-3 text-[13px] text-muted">All tasks of a project count toward the goal.</p> : (
              <ul>
                {open.map((x) => (
                  <li key={x.id} className={ROW}>
                    <button type="button" onClick={() => router.push(`/projects/${x.id}`)} className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-left"><ProjectIcon project={x} /><span className="font-medium wrap-anywhere hover:underline">{x.name}</span></button>
                    {x.archived_at ? <Badge>Archived</Badge> : <StageTag p={x} stages={stages} />}
                    {going(x) && health.data?.get(x.id) ? <HealthTag value={health.data.get(x.id)!} /> : null}
                    <span className="w-40 text-[12px]"><ProgressBar p={each.data?.get(x.id)} /></span>
                    <span className={ROW_END}><IconButton label={`Take out ${x.name}`} align="end" className="size-8" onClick={() => void cut("goal_projects", "project_id", x.id)}><X size={14} /></IconButton></span>
                  </li>
                ))}
              </ul>
            )}
          </Part>
          <TaskRows rows={inside.data?.tasks ?? null} error={inside.error} team={team} empty="Add single tasks from any project or client." note={left} onOpen={setOpenId}
            onAdd={(task) => void run(() => sb.from("goal_tasks").insert({ goal_id: id, workspace_id: ws.id, task_id: task }))}
            onRemove={(t) => void cut("goal_tasks", "task_id", t.id)} />
        </div>
        <aside className="border-line-light max-lg:border-t lg:border-l lg:pt-2">
          <FieldGroup id="goal:progress" title="Progress">
            <div className="flex items-start gap-2.5 px-2 py-1 text-[13px]"><Gauge size={14} className="mt-0.5 shrink-0 text-faint" />{p?.total ? <span><ProgressBar p={p} /><span className="mt-1 block text-[12px] text-muted">{share(p.done, p.total)}% done{p.late ? <span className="text-danger">, {p.late} overdue</span> : null}</span></span> : <span className="text-muted">No tasks yet</span>}</div>
          </FieldGroup>
          <FieldGroup id="goal:details" title="Details">
            <EditableField wrap required label="Status" fieldKey="status" type="select" readOnly={!edits} options={GOAL_STATES.map((s) => s.label)} value={state.label} onSave={(x) => put({ state: GOAL_STATES.find((s) => s.label === x)?.value as GoalState })} />
            <EditableField wrap label="Lead" fieldKey="owner_id" type="user" readOnly={!edits} people={team} value={g.lead_id} onSave={(x) => put({ lead_id: x ? String(x) : null })} />
            <EditableField wrap label="Start date" fieldKey="start_on" type="date" readOnly={!edits} value={g.start_on} onSave={(x) => put({ start_on: x ? String(x) : null })} />
            <EditableField wrap label="Due date" fieldKey="due_on" type="date" readOnly={!edits} value={g.due_on} onSave={(x) => put({ due_on: x ? String(x) : null })} />
            <p className="px-2 pt-1 text-[12px] text-muted">{g.closed_at ? `${state.label} on ${day(g.closed_at)}. ` : g.due_on && g.due_on < today ? "The due date has passed. " : ""}Added {g.created_by ? `by ${nameIn(team, g.created_by)} ` : ""}on {day(g.created_at)}</p>
          </FieldGroup>
        </aside>
      </div>
      {picking ? <ChoiceMenu anchor={pick} label="Project to add" placeholder="Find a project" choices={(names.data ?? []).filter((x) => !open.some((o) => o.id === x.id)).map((x) => ({ value: x.id, label: x.name, look: <span className="min-w-0 wrap-anywhere">{x.name}</span> }))} picked={[]} onPick={(x) => { setPicking(false); void run(() => sb.from("goal_projects").insert({ goal_id: id, workspace_id: ws.id, project_id: x })); }} onClose={() => setPicking(false)} onTab={() => setPicking(false)} /> : null}
      {openId ? <TaskSheet key={openId} id={openId} onOpen={setOpenId} onClose={() => setOpenId(null)} onChanged={refresh} /> : null}
    </Page>
  );
}
