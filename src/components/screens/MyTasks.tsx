"use client";

import Link from "next/link";
import { useState } from "react";
import { listSaver, useTeamChoices } from "../FieldColumns";
import { Bell, Check, CheckSquare, CircleDashed, Folder } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Modal } from "../Overlay";
import { allRows, deleteRecords } from "../Records";
import { Badge, Button, Empty, ErrorNote, Loading, Page, Switch, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { KINDS, type StateKind } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { blank } from "./shared";
import { TASK, TaskCard, useTaskColumns, type Task } from "./taskBits";
import { TaskSheet } from "./TaskSheet";

type Mine = Task & { projects: { id: string; name: string; key: string; archived_at: string | null } | null; project_states: { name: string; kind: StateKind } | null; companies: { id: string; name: string } | null };

/** Everything open that's assigned to whoever is signed in, across projects and clients. `task` opens one on top: every link to a task comes here, so it works after the task moves. */
export function MyTasksScreen({ task }: { task?: string }) {
  const { sb, ws, session } = useApp();
  const me = session.user.id;
  const hidden = useHidden();
  const [openId, setOpenId] = useState<string | null>(task ?? null);
  const [mail, setMail] = useState(false);
  const team = useTeamChoices(sb, ws.id);
  const list = useLoad(
    () => allRows<Mine>((a, b) => sb.from("tasks").select(`${TASK}, projects(id, name, key, archived_at), project_states(name, kind), companies(id, name)`).eq("workspace_id", ws.id).contains("assignees", [me]).is("done_at", null).order("due_at", { nullsFirst: false }).order("id").range(a, b)),
    `${ws.id}:my-tasks`,
    `scr:${ws.id}:my-tasks`,
  );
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
  const labels = [...new Set((all ?? []).flatMap((t) => t.labels))].sort((a, b) => a.localeCompare(b));
  const columns = useTaskColumns(save, { team, people: team, labels, closed: (t) => !!t.done_at, code, state: place });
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
      actions={<Button variant="ghost" onClick={() => setMail(true)}><Bell size={14} /> Task emails</Button>}
      toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="tasks" />}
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
          card={{ covers: ["title", "labels", "priority", "due", "assignees"], draw: (t) => <TaskCard task={t} code={code(t)} team={team} closed={false} /> }}
          actions={[{ label: "Mark done", icon: <Check size={14} />, run: (ids) => finish(ids) }]}
          onDelete={(ids) => deleteLater(`Deleted ${countOf(ids.length, "tasks")}`, ids, () => deleteRecords(sb, "task", ids), list.reload)}
        />
      )}
      {openId ? (
        <TaskSheet
          key={openId}
          id={openId}
          labels={labels}
          onOpen={setOpenId}
          onClose={() => {
            setOpenId(null);
            // A reload doesn't open a task that was closed.
            if (task) window.history.replaceState(null, "", "/tasks");
          }}
          onChanged={list.reload}
        />
      ) : null}
      {mail ? <TaskMail onClose={() => setMail(false)} /> : null}
    </Page>
  );
}

/** Which task emails go to whoever is signed in. */
function TaskMail({ onClose }: { onClose: () => void }) {
  const { sb, ws, session } = useApp();
  const rec = useLoad(async () => {
    const { data, error } = await sb.from("task_mail").select("assigned, mentioned").eq("workspace_id", ws.id).eq("user_id", session.user.id).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as { assigned: boolean; mentioned: boolean } | null) ?? { assigned: true, mentioned: true };
  }, `task-mail:${ws.id}`);
  async function put(next: { assigned: boolean; mentioned: boolean }) {
    rec.set(next);
    const { error } = await withRetry(() => sb.from("task_mail").upsert({ workspace_id: ws.id, user_id: session.user.id, ...next }, { onConflict: "workspace_id,user_id" }));
    if (error) { notify(plainError(error.message, "Couldn't save")); rec.reload(); }
  }
  const line = (key: "assigned" | "mentioned", label: string, sub: string) => (
    <div className="flex items-start gap-3">
      <Switch label={label} on={rec.data![key]} onChange={(on) => void put({ ...rec.data!, [key]: on })} />
      <span className="min-w-0 text-[13px]"><span className="block font-medium">{label}</span><span className="block text-[12px] text-muted">{sub}</span></span>
    </div>
  );
  return (
    <Modal title="Task emails" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      {rec.error ? <ErrorNote message={rec.error} /> : !rec.data ? <Loading /> : (
        <div className="space-y-4">
          {line("assigned", "Tasks assigned to you", "Several within five minutes arrive as one email")}
          {line("mentioned", "Comments that mention you", "Sent when a teammate writes @ and your name")}
        </div>
      )}
    </Modal>
  );
}
