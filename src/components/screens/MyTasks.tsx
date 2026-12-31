"use client";

import Link from "next/link";
import { useState } from "react";
import { listSaver, useTeamChoices } from "../FieldColumns";
import { Bell, Check, CheckSquare, CircleDashed, Folder } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, deleteRecords } from "../Records";
import { Badge, Button, Empty, ErrorNote, Loading, Page, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { KINDS, type StateKind } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import type { Unit } from "@/lib/planning";
import { useNewTask, useProjectNames } from "./AllTasks";
import { blank } from "./shared";
import { TaskNews } from "./inboxBits";
import { TaskTabs } from "./TaskPlaces";
import { useTimeline } from "./timelineBits";
import { DayTask, loadCounts, ON_CARD, TASK, TaskCard, useTaskColumns, useTaskLabels, type Task } from "./taskBits";
import { TaskSheet } from "./TaskSheet";

type Mine = Task & { projects: { id: string; name: string; key: string; archived_at: string | null; estimate_in: Unit } | null; project_states: { name: string; kind: StateKind } | null; companies: { id: string; name: string } | null };

/** Everything open that's assigned to whoever is signed in, across projects and clients. `task` opens one on top: every link to a task comes here, so it works after the task moves. */
export function MyTasksScreen({ task }: { task?: string }) {
  const { sb, ws, session } = useApp();
  const me = session.user.id;
  const hidden = useHidden();
  const [openId, setOpenId] = useState<string | null>(task ?? null);
  const [mail, setMail] = useState(false);
  const team = useTeamChoices(sb, ws.id);
  const list = useLoad(
    () => allRows<Mine>((a, b) => sb.from("tasks").select(`${TASK}, projects(id, name, key, archived_at, estimate_in), project_states(name, kind), companies(id, name)`).eq("workspace_id", ws.id).contains("assignees", [me]).is("done_at", null).order("due_at", { nullsFirst: false }).order("id").range(a, b)),
    `${ws.id}:my-tasks`,
    `scr:${ws.id}:my-tasks`,
  );
  const projects = useProjectNames();
  const fresh = useNewTask(projects.data ?? [], list.reload, { assignees: [me] });
  const save = listSaver<Mine>(sb, "task", list);
  const v = useViews(sb, ws.id, "my_task", { presets: [{ id: "where", name: "By project", config: { group: "where" } }, { id: "calendar", name: "Calendar", config: { layout: "calendar", date: "due" } }] });
  const where = (t: Mine) => t.projects?.name ?? t.companies?.name ?? null;
  const code = (t: Mine) => (t.projects && t.number ? `${t.projects.key}-${t.number}` : null);
  const place: Column<Mine>[] = [
    {
      key: "where",
      label: "Project or client",
      type: "text",
      icon: <Folder size={13} />,
      get: where,
      render: (t) => (t.projects ? <Link href={`/projects/${t.projects.id}`} onClick={(e) => e.stopPropagation()} className="wrap-anywhere hover:underline">{t.projects.name}</Link> : t.companies ? <Link href={`/clients/${t.companies.id}/tasks`} onClick={(e) => e.stopPropagation()} className="wrap-anywhere hover:underline">{t.companies.name}</Link> : blank),
    },
    { key: "state", label: "Status", type: "select", icon: <CircleDashed size={13} />, get: (t) => t.project_states?.name ?? null, render: (t) => (t.project_states ? <Badge tone={KINDS.find((k) => k.value === t.project_states!.kind)!.tone}>{t.project_states.name}</Badge> : blank) },
  ];
  const all = list.data?.filter((t) => !hidden.has(t.id) && !t.projects?.archived_at) ?? null;
  const labels = useTaskLabels(null, true);
  const counts = useLoad(() => loadCounts(sb, ws.id, null), `${ws.id}:my-counts:${list.data?.length}`);
  const columns = useTaskColumns(save, { unitOf: (t) => t.projects?.estimate_in, team, people: team, labels: [...new Set(labels.rows.map((l) => l.name))], tone: labels.tone, count: (t) => counts.data?.get(t.id), closed: (t) => !!t.done_at, code, state: place, cards: v.config.layout === "kanban" });
  const timeline = useTimeline({ project: null, on: v.config.layout === "timeline", list, all: all ?? [], done: (t) => !!t.done_at, tone: (t) => KINDS.find((k) => k.value === t.project_states?.kind)?.tone ?? "sky" });
  const rows = all ? applyView(all, columns, v.config) : null;
  const put = (ids: string[], key: string, value: string | null) => withRetry(() => sb.rpc("bulk_update", { p_type: "task", p_ids: ids, p_key: key, p_value: value }));
  async function finish(ids: string[]) {
    // Undo puts each task back in the column it came from. A client's task has none.
    const were = (all ?? []).filter((t) => ids.includes(t.id));
    const { error } = await put(ids, "done_at", new Date().toISOString());
    list.reload();
    if (error) return notify(plainError(error.message, "Couldn't save"));
    const undo = async () => {
      const back = await Promise.all([...new Set(were.map((t) => t.state_id))].map((state) => put(were.filter((t) => t.state_id === state).map((t) => t.id), state ? "state_id" : "done_at", state)));
      list.reload();
      const failed = back.find((r) => r.error)?.error;
      if (failed) notify(plainError(failed.message, "Couldn't save"));
    };
    notify(`Completed ${countOf(ids.length, "tasks")}`, { label: "Undo", run: () => void undo() });
  }
  return (
    <Page
      icon={<CheckSquare size={14} />}
      title="My tasks"
      flush
      actions={<><Button variant="ghost" onClick={() => setMail(true)}><Bell size={14} /> Notifications</Button>{projects.data?.length ? fresh.button : null}</>}
      tabs={<TaskTabs value="mine" />}
      toolbar={<ViewBar columns={columns} v={v} timeline base={all ?? undefined} count={rows?.length} noun="tasks" />}
    >
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows ? (
        list.error ? null : <Loading shape="table" />
      ) : !all.length ? (
        <Empty figure="format" title="No open tasks">Tasks assigned to you in projects and on clients appear here.</Empty>
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="tasks"
          openId={openId}
          onOpen={(t) => setOpenId(t.id)}
          onRename={(t, title) => save(t, "title", title, "row")}
          fills
          timeline={timeline}
          look={(t) => <DayTask task={t} closed={!!t.done_at} />}
          card={{ covers: ON_CARD, draw: (t, shown) => <TaskCard shown={shown} task={t} code={code(t)} team={team} closed={false} tone={labels.tone} count={counts.data?.get(t.id)} /> }}
          actions={[{ label: "Mark done", icon: <Check size={14} />, run: (ids) => finish(ids) }]}
          onDelete={(ids) => deleteLater(`Deleted ${countOf(ids.length, "tasks")}`, ids, () => deleteRecords(sb, "task", ids), list.reload)}
        />
      )}
      {openId ? (
        <TaskSheet
          key={openId}
          id={openId}
          onOpen={setOpenId}
          onClose={() => {
            setOpenId(null);
            // A reload doesn't open a task that was closed.
            if (task) window.history.replaceState(null, "", "/tasks");
          }}
          onChanged={list.reload}
        />
      ) : null}
      {fresh.dialogs}
      {mail ? <TaskNews onClose={() => setMail(false)} /> : null}
    </Page>
  );
}
