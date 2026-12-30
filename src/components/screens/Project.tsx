"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { boardPlacer } from "../boardBits";
import { askConfirm } from "../Dialogs";
import { listSaver } from "../FieldColumns";
import { Archive, Building, Copy, MoreHorizontal, Plus, Settings, Trash } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar } from "../ListTools";
import { Menu } from "../RecordBits";
import { allRows, deleteRecords } from "../Records";
import { Badge, Button, Empty, ErrorNote, Loading, Notice, Page, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { projectStatusOf } from "@/lib/projects";
import { plainError } from "@/lib/retry";
import { loadStates, PROJECT, ProjectIcon, saveProject, type Project } from "./projectBits";
import { ProjectSettings } from "./ProjectSettings";
import { copyLink } from "./quoteBits";
import { addTasks, closedIn, newTask, stateColumn, TASK, TaskCard, useProjectPeople, useTaskColumns, type Task } from "./taskBits";
import { NewTask, TaskSheet } from "./TaskSheet";

export function ProjectScreen({ id }: { id: string }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const rec = useLoad(async () => {
    const [p, states] = await Promise.all([sb.from("projects").select(PROJECT).eq("id", id).eq("workspace_id", ws.id).maybeSingle(), loadStates(sb, id)]);
    if (p.error) throw new Error(p.error.message);
    return { project: p.data as unknown as Project | null, states };
  }, `project:${id}`, `scr:${ws.id}:project:${id}`);
  const list = useLoad(() => allRows<Task>((a, b) => sb.from("tasks").select(TASK).eq("project_id", id).order("number", { ascending: false }).range(a, b)), `project-tasks:${id}`, `scr:${ws.id}:project-tasks:${id}`);
  const p = rec.data?.project ?? null;
  const states = rec.data?.states ?? [];
  const { team, people, reload: reloadPeople } = useProjectPeople(p);
  const save = listSaver<Task>(sb, "task", list);
  const v = useViews(sb, ws.id, "task", { project: id, base: { calc: {} }, presets: [{ id: "board", name: "Board", config: { layout: "kanban", board: "state" } }, { id: "calendar", name: "Calendar", config: { layout: "calendar", date: "due" } }], start: "board" });
  const closed = closedIn(states);
  const live = list.data?.filter((t) => !hidden.has(t.id)) ?? null;
  const code = (t: Task) => (p && t.number ? `${p.key}-${t.number}` : null);
  const byId = new Map(live?.map((t) => [t.id, t]) ?? []);
  const subs = new Map<string, { done: number; total: number }>();
  for (const t of live ?? []) if (t.parent_id) { const s = subs.get(t.parent_id) ?? { done: 0, total: 0 }; subs.set(t.parent_id, { done: s.done + Number(closed(t)), total: s.total + 1 }); }
  const labels = [...new Set((live ?? []).flatMap((t) => t.labels))].sort((a, b) => a.localeCompare(b));
  const columns = useTaskColumns(save, { team, people, labels, closed, code, state: [stateColumn(states, save)], under: (t) => (t.parent_id ? (byId.get(t.parent_id)?.title ?? null) : null) });
  const back = { label: "Projects", onClick: () => router.push("/projects") };
  if (!p)
    return (
      <Page icon={null} title={rec.data ? "Not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <Empty figure="query" title="Project not found" action={<Button onClick={back.onClick}>All projects</Button>} /> : <Loading shape="table" />}
      </Page>
    );
  const manages = ws.role !== "member" || p.lead_id === session.user.id;
  // The board shows whole tasks, each with a count of its subtasks. The other layouts list everything.
  const board = (v.config.layout ?? "table") === "kanban";
  const all = live ? (board ? live.filter((t) => !t.parent_id || !byId.has(t.parent_id)) : live.toReversed()) : null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const reload = () => { rec.reload(); list.reload(); reloadPeople(); };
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
  const status = projectStatusOf(p.status);
  return (
    <Page
      back={back}
      icon={<ProjectIcon project={p} />}
      title={p.name}
      flush
      badge={
        <>
          {p.archived_at ? <Badge>Archived</Badge> : p.status === "active" ? null : <Badge tone={status.tone}>{status.label}</Badge>}
          {p.companies ? <Link href={`/clients/${p.companies.id}/projects`} className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted hover:text-ink hover:underline"><Building size={13} className="shrink-0 text-faint" /><span className="wrap-anywhere">{p.companies.name}</span></Link> : null}
        </>
      }
      actions={
        <>
          <Button onClick={() => setAdding(true)}><Plus size={14} /> New task</Button>
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              { label: manages ? "Project settings" : "Project details", icon: <Settings size={14} />, onClick: () => setSettings(true) },
              { label: "Copy link", icon: <Copy size={14} />, onClick: () => void copyLink(`${window.location.origin}/projects/${id}`) },
              ...(manages
                ? [
                    { label: p.archived_at ? "Restore" : "Archive", icon: <Archive size={14} />, onClick: () => void archive() },
                    { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() },
                  ]
                : []),
            ]}
          />
        </>
      }
      toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="tasks" />}
    >
      {p.archived_at ? <div className="p-4 pb-0"><Notice message="This project is archived and hidden from the Projects list." /></div> : null}
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows ? (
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
          onAdd={async (more) => { const out = await addTasks(sb, ws.id, more.map((r) => ({ project_id: id, ...r }))); list.reload(); return out; }}
          onRename={(t, title) => save(t, "title", title, "row")}
          card={{ covers: ["title", "labels", "priority", "due", "assignees"], draw: (t) => <TaskCard task={t} code={code(t)} team={team} closed={closed(t)} subs={subs.get(t.id)} /> }}
          board={boardPlacer<Task>(sb, ws.id, "task", list)}
          onQuickCreate={(title) => newTask(sb, ws.id, { project_id: id, title })}
          onDelete={(ids) => deleteLater(`Deleted ${countOf(ids.length, "tasks")}`, ids, () => deleteRecords(sb, "task", ids), list.reload)}
        />
      )}
      {adding ? <NewTask project={p} states={states} people={people} onClose={() => setAdding(false)} onMade={() => { setAdding(false); list.reload(); }} /> : null}
      {openId ? <TaskSheet key={openId} id={openId} labels={labels} onOpen={setOpenId} onClose={() => setOpenId(null)} onChanged={list.reload} /> : null}
      {settings ? <ProjectSettings project={p} states={states} tasks={live ?? []} manages={manages} team={team} onClose={() => setSettings(false)} onChanged={reload} /> : null}
    </Page>
  );
}
