"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { boardPlacer } from "../boardBits";
import { askConfirm } from "../Dialogs";
import { listSaver } from "../FieldColumns";
import { ChartColumn, Archive, Book, Building, CalendarSync, CheckSquare, Clock, Copy, LinkIcon, Milestone, Package, PageText, Templates, MoreHorizontal, Plus, Settings, Star, Trash, Bell, BellOff, TrayIcon, Users, Eye } from "../Icons";
import { applyView, countOf, listError, ListTable, useViews, ViewBar } from "../ListTools";
import { Menu } from "../RecordBits";
import { allRows, deleteRecords } from "../Records";
import { Badge, Button, Empty, ErrorNote, Loading, must, Notice, Page, TabNav, useAddressTab, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { PRIORITIES, sharedText, stateTones } from "@/lib/projects";
import { todayIn } from "@/lib/quotes";
import { plainError } from "@/lib/retry";
import { taskFromLink } from "@/lib/rich";
import { StageTag, useStages } from "./aboveBits";
import { Cycles } from "./Cycles";
import { Milestones, Modules } from "./Modules";
import { Overview } from "./Overview";
import { usePlan } from "./planBits";
import { SaveProjectTemplate } from "./ProjectPlaces";
import { loadStates, hasClient, NewProject, PROJECT, ProjectIcon, saveProject, type Project } from "./projectBits";
import { ProjectSettings } from "./ProjectSettings";
import { copyLink } from "./quoteBits";
import { Requests } from "./Requests";
import { useTimeline } from "./timelineBits";
import { useFavorites } from "../useFavorites";
import { useRecent } from "../openTask";
import { addTasks, closedIn, DayTask, loadCounts, newTask, ON_CARD, stateColumn, TASK, TaskCard, useProjectPeople, useTaskColumns, useTaskLabels, type Task } from "./taskBits";
import { BulkPeople, taskActions } from "./bulkTasks";
import { draftFrom, draftOf, needsMore, NewTask, type Draft } from "./NewTask";
import { TaskSheet } from "./TaskSheet";
import { ProjectTime } from "./Time";
import { useLogged } from "./timeBits";
import { ProjectPages } from "./Wiki";
import { shapeColumns, typeOf, TypeTag, useShape } from "./fieldBits";

const TABS = ["tasks", "overview", "cycles", "modules", "milestones", "time", "requests", "pages"] as const;
type Tab = (typeof TABS)[number];

export function ProjectScreen({ id, asked }: { id: string; asked?: string }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const [openId, setOpenId] = useState<string | null>(null);
  // A link can open the window with a task already filled in.
  const [linked] = useState(() => (typeof window === "undefined" ? null : taskFromLink(new URLSearchParams(window.location.search), session.user.id, PRIORITIES.map((x) => x.value))));
  const [adding, setAdding] = useState(!!linked);
  const [fresh, setFresh] = useState(!!linked);
  const [half, setHalf] = useState<Partial<Draft>>();
  const [bulk, setBulk] = useState<string[] | null>(null);
  // The Inbox links to a repeating task's trouble, which the settings show.
  const wanted = useSearchParams().has("settings");
  const [settings, setSettings] = useState(wanted), [heard, setHeard] = useState(wanted);
  if (wanted !== heard) { setHeard(wanted); if (wanted) setSettings(true); }
  const [keeping, setKeeping] = useState(false);
  const [copying, setCopying] = useState(false);
  const [at, setTab] = useAddressTab<Tab>(`/projects/${id}`, TABS, "tasks", asked);
  const rec = useLoad(async () => {
    const [p, states] = await Promise.all([sb.from("projects").select(PROJECT).eq("id", id).eq("workspace_id", ws.id).maybeSingle(), loadStates(sb, id)]);
    if (p.error) throw new Error(p.error.message);
    return { project: p.data as unknown as Project | null, states };
  }, `project:${id}`, `scr:${ws.id}:project:${id}`);
  const list = useLoad(() => allRows<Task>((a, b) => sb.from("tasks").select(TASK).eq("project_id", id).is("archived_at", null).order("number", { ascending: false }).range(a, b)), `project-tasks:${id}`, `scr:${ws.id}:project-tasks:${id}`);
  const counts = useLoad(() => loadCounts(sb, ws.id, id), `counts:${id}:${list.data?.length}`);
  const asks = !!rec.data?.project?.parts.includes("requests");
  const waiting = useLoad(async () => { if (!asks) return 0; const { count, error } = await sb.from("requests").select("id", { count: "exact", head: true }).eq("project_id", id).eq("state", "waiting").or(`later_on.is.null,later_on.lte.${todayIn(ws.timezone)}`); if (error) throw new Error(error.message); return count ?? 0; }, `waiting:${id}:${asks}`);
  const following = useLoad(async () => must(await sb.from("project_followers").select("project_id").eq("project_id", id).eq("user_id", session.user.id)).length > 0, `follows:${id}`);
  const p = rec.data?.project ?? null;
  const states = rec.data?.states ?? [];
  useRecent("project", p?.id);
  const { plan, ready: planned, error: planError, reload: reloadPlan } = usePlan(p, list.data ? tasksStamp(list.data) : "");
  const refresh = () => { list.reload(); counts.reload(); };
  const { team, people, ready, reload: reloadPeople } = useProjectPeople(p);
  const logged = useLogged(id, !!p?.parts.includes("time"));
  const put = listSaver<Task>(sb, "task", { ...list, reload: refresh });
  // An automation can change the task right after, so the list looks again.
  const save: typeof put = async (...a) => { await put(...a); if (p?.parts.includes("rules")) refresh(); };
  const v = useViews(sb, ws.id, "task", { project: id, base: { calc: {} }, presets: [{ id: "board", name: "Board", config: { layout: "kanban", board: "state" } }, { id: "calendar", name: "Calendar", config: { layout: "calendar", date: "due" } }, { id: "timeline", name: "Timeline", config: { layout: "timeline" } }], start: "board" });
  const closed = closedIn(states);
  const live = list.data?.filter((t) => !hidden.has(t.id)) ?? null;
  const code = (t: Task) => (p && t.number ? `${p.key}-${t.number}` : null);
  const byId = new Map(live?.map((t) => [t.id, t]) ?? []);
  const labels = useTaskLabels(id);
  const { shape, reload: reloadShape } = useShape(p);
  const basic = useTaskColumns(save, { logged, team, people, labels: labels.rows.map((l) => l.name), closed, code, tone: labels.tone, count: (t) => counts.data?.get(t.id), state: [stateColumn(states, save)], under: (t) => (t.parent_id ? (byId.get(t.parent_id)?.title ?? null) : null), cards: v.config.layout === "kanban", plan, unit: p?.estimate_in, client: hasClient(p) });
  const more = shapeColumns(shape, save, { states, team, people, today: todayIn(ws.timezone), zone: ws.timezone, cards: v.config.layout === "kanban" });
  const at_ = basic.findIndex((c) => c.key === "start");
  const columns = more.length ? [...basic.slice(0, at_), ...more, ...basic.slice(at_)] : basic;
  const tones = stateTones(states);
  const timeline = useTimeline({ project: id, on: v.config.layout === "timeline", list, all: live ?? [], done: closed, tone: (t) => tones[states.find((s) => s.id === t.state_id)?.name ?? ""] ?? "sky" });
  const fav = useFavorites();
  const starred = fav.has("project", id);
  const { stages } = useStages();
  const back = { label: "Projects", onClick: () => router.push("/projects") };
  if (!p)
    return (
      <Page icon={null} title={rec.data ? "Not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <Empty figure="query" title="Project not found" action={<Button onClick={back.onClick}>All projects</Button>} /> : <Loading shape="table" />}
      </Page>
    );
  const manages = ws.role !== "member" || p.lead_id === session.user.id;
  // The board shows whole tasks, each with a count of its subtasks. The other layouts list everything. A view can say otherwise.
  const board = (v.config.layout ?? "table") === "kanban";
  const subtasks = v.config.subtasks ?? !board;
  const some = live && !subtasks ? live.filter((t) => !t.parent_id || !byId.has(t.parent_id)) : live;
  const all = some && !board ? some.toReversed() : some;
  const rows = all ? applyView(all, columns, v.config) : null;
  const reload = () => { rec.reload(); refresh(); reloadPeople(); labels.reload(); reloadPlan(); reloadShape(); };
  // A part that was turned off leaves its address behind.
  const tab = at === "tasks" || at === "overview" || p.parts.includes(at) ? at : "tasks";
  const showTasks = (key: string) => (name: string) => { v.setConfig({ ...v.config, search: undefined, where: undefined, filters: [{ key, op: "in", values: [name] }] }); setTab("tasks"); };
  const whose = p.default_assignee ? [p.default_assignee] : [];
  // Once it's used, a reload doesn't fill it in again.
  const done = () => { if (fresh) { setFresh(false); window.history.replaceState(null, "", `/projects/${id}`); } };
  async function follow() {
    const on = !following.data;
    const { error } = await (on ? sb.from("project_followers").upsert({ workspace_id: ws.id, project_id: id }, { onConflict: "project_id,user_id", ignoreDuplicates: true }) : sb.from("project_followers").delete().eq("project_id", id).eq("user_id", session.user.id));
    notify(error ? plainError(error.message, "Couldn't save") : on ? "Everything in this project will reach your Inbox" : "You'll only hear about tasks you follow");
    following.reload();
  }
  async function archive() {
    const { error } = await saveProject(sb, id, "archived_at", p!.archived_at ? null : new Date().toISOString());
    if (error) return notify(plainError(error.message, "Couldn't save"));
    notify(p!.archived_at ? "Project restored" : "Project archived");
    reload();
  }
  async function remove() {
    if (!(await askConfirm(`Delete “${p!.name}”?`, { body: "Its tasks, files and comments will also be deleted.", ok: "Delete", danger: true }))) return;
    router.push("/projects");
    deleteLater(`Deleted ${p!.name}`, [id], () => deleteRecords(sb, "project", [id]));
  }
  return (
    <Page
      back={back}
      icon={<ProjectIcon project={p} />}
      title={p.name}
      flush
      badge={
        <>
          {p.archived_at ? <Badge>Archived</Badge> : p.status === "active" && !p.stage_id ? null : <StageTag p={p} stages={stages} />}
          {p.companies ? <Link href={`/clients/${p.companies.id}/projects`} className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted hover:text-ink hover:underline"><Building size={13} className="shrink-0 text-faint" /><span className="wrap-anywhere">{p.companies.name}</span></Link> : null}
        </>
      }
      actions={
        <>
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              { label: manages ? "Project settings" : "Project details", icon: <Settings size={14} />, onClick: () => setSettings(true) },
              { label: "Copy link", icon: <LinkIcon size={14} />, onClick: () => void copyLink(`${window.location.origin}/projects/${id}`) },
              { label: starred ? "Remove from favorites" : "Add to favorites", icon: <Star size={14} />, onClick: () => void fav.toggle("project", id).catch((e) => listError(String(e.message))) },
              { label: following.data ? "Stop following" : "Follow project", icon: following.data ? <BellOff size={14} /> : <Bell size={14} />, onClick: () => void follow() },
              { label: "Reports", icon: <ChartColumn size={14} />, onClick: () => router.push(`/reports/tasks?project=${id}`) },
              { label: "Archived tasks", icon: <Archive size={14} />, onClick: () => router.push("/tasks/archived") },
              { label: "Make a copy", icon: <Copy size={14} />, onClick: () => setCopying(true) },
              ...(manages
                ? [
                    { label: "Save as template", icon: <Templates size={14} />, onClick: () => setKeeping(true) },
                    { label: p.archived_at ? "Restore" : "Archive", icon: <Archive size={14} />, onClick: () => void archive() },
                    { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() },
                  ]
                : []),
            ]}
          />
          {/* The other tabs bring their own. */}
          {tab === "tasks" || tab === "overview" || tab === "time" ? <Button onClick={() => setAdding(true)}><Plus size={14} /> New task</Button> : null}
        </>
      }
      tabs={<TabNav look="line" label="Project" value={tab} onChange={setTab} tabs={[{ value: "tasks", label: "Tasks", icon: <CheckSquare /> }, { value: "overview", label: "Overview", icon: <PageText /> }, ...(p.parts.includes("cycles") ? [{ value: "cycles" as const, label: "Cycles", icon: <CalendarSync /> }] : []), ...(p.parts.includes("modules") ? [{ value: "modules" as const, label: "Modules", icon: <Package /> }] : []), ...(p.parts.includes("milestones") ? [{ value: "milestones" as const, label: "Milestones", icon: <Milestone /> }] : []), ...(p.parts.includes("time") ? [{ value: "time" as const, label: "Time", icon: <Clock /> }] : []), ...(p.parts.includes("pages") ? [{ value: "pages" as const, label: "Pages", icon: <Book /> }] : []), ...(asks ? [{ value: "requests" as const, label: "Requests", icon: <TrayIcon />, count: waiting.data || undefined }] : [])]} />}
      toolbar={tab !== "tasks" ? undefined : <ViewBar columns={columns} v={v} timeline switches={[{ label: "Subtasks", on: subtasks, set: (on) => v.setConfig({ ...v.config, subtasks: on === !board ? undefined : on }) }]} base={all ?? undefined} count={rows?.length} noun="tasks" />}
    >
      {p.archived_at ? <div className="p-4 pb-0"><Notice message="This project is archived and hidden from the Projects list." /></div> : null}
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {tab === "overview" ? (
        <Overview project={p} states={states} tasks={live} plan={plan} team={team} people={people} manages={manages} onTask={setOpenId} onChanged={reload} />
      ) : tab === "cycles" ? (
        <Cycles project={id} plan={plan} unit={p.estimate_in} ready={planned} error={planError} onTasks={showTasks("cycle")} onChanged={reload} />
      ) : tab === "modules" ? (
        <Modules project={id} plan={plan} team={team} people={people} ready={planned} error={planError} onTasks={showTasks("modules")} onChanged={reload} />
      ) : tab === "milestones" ? (
        <Milestones project={id} plan={plan} ready={planned} error={planError} onTasks={showTasks("milestone")} onChanged={reload} />
      ) : tab === "time" ? (
        <ProjectTime project={p} plan={plan} states={states} stamp={list.data ? tasksStamp(list.data) : ""} team={team} />
      ) : tab === "requests" ? (
        <Requests project={p} states={states} team={team} people={people} onChanged={() => { waiting.reload(); refresh(); }} />
      ) : tab === "pages" ? (
        <ProjectPages project={p} />
      ) : !all || !rows ? (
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
          onNew={() => setAdding(true)}
          onAdd={async (more) => { const out = await addTasks(sb, ws.id, more.map((r) => ({ project_id: id, ...r, assignees: r.assignees ?? whose }))); refresh(); return out; }}
          onRename={(t, title) => save(t, "title", title, "row")}
          fills
          timeline={timeline}
          look={(t) => <DayTask task={t} closed={closed(t)} />}
          card={{ covers: ON_CARD, draw: (t, shown) => <TaskCard shown={shown} task={t} code={code(t)} team={team} closed={closed(t)} tone={labels.tone} count={counts.data?.get(t.id)} kind={typeOf(shape.types, t.type_id)?.is_default ? null : typeOf(shape.types, t.type_id) ? <TypeTag type={typeOf(shape.types, t.type_id)} /> : null} /> }}
          board={boardPlacer<Task>(sb, ws.id, "task", list)}
          onQuickCreate={async (title, values) => {
            try { return await newTask(sb, ws.id, { project_id: id, title, assignees: whose, ...values }); }
            catch (e) { if (!needsMore(e)) throw e; setHalf(draftOf(title, values)); setAdding(true); }
          }}
          onDelete={(ids) => deleteLater(`Deleted ${countOf(ids.length, "tasks")}`, ids, () => deleteRecords(sb, "task", ids), refresh)}
          actions={[...taskActions(sb, refresh, (ids) => (list.data ?? []).filter((t) => ids.includes(t.id) && closed(t)).length), ...(hasClient(p) ? [{ label: "Show to client", icon: <Eye size={14} />, run: async (ids: string[]) => { const { data, error } = await sb.from("tasks").update({ shared: true }).in("id", ids).select("shared"); notify(error ? plainError(error.message, "Couldn't save") : sharedText(data.map((t) => t.shared as boolean))); refresh(); } }] : []), { label: "Add people or labels", icon: <Users size={14} />, run: (ids) => setBulk(ids) }]}
        />
      )}
      {adding && ready ? <NewTask project={p} states={states} team={team} people={people} labels={labels.rows} initial={fresh && linked ? draftFrom(linked) : half} onClose={() => { setAdding(false); setHalf(undefined); done(); }} onMade={(made) => { if (made) { setAdding(false); setHalf(undefined); done(); } refresh(); labels.reload(); }} /> : null}
      {bulk ? <BulkPeople ids={bulk} people={people} team={team} labels={labels.rows} onClose={() => setBulk(null)} onDone={() => { setBulk(null); refresh(); labels.reload(); }} /> : null}
      {openId ? <TaskSheet key={openId} id={openId} onOpen={setOpenId} onClose={() => setOpenId(null)} onChanged={() => { refresh(); labels.reload(); }} /> : null}
      {keeping ? <SaveProjectTemplate project={p} onClose={() => setKeeping(false)} /> : null}
      {copying ? <NewProject from={`copy:${id}`} onClose={() => setCopying(false)} onMade={(made) => { setCopying(false); router.push(`/projects/${made}`); }} /> : null}
      {settings ? <ProjectSettings project={p} states={states} tasks={live ?? []} manages={manages} team={team} people={people} onClose={() => setSettings(false)} onChanged={reload} /> : null}
    </Page>
  );
}

/** Changes when something the progress counts does. */
const tasksStamp = (all: Task[]) => { let n = 0; for (const t of all) for (const c of `${t.state_id}${t.cycle_id}${t.milestone_id}${t.modules}${t.estimate}${t.due_at}`) n = (n * 31 + c.charCodeAt(0)) | 0; return `${all.length}:${n}`; };
