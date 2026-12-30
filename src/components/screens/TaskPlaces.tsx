"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { Archive, CheckSquare, FileIcon, ListIcon, Trash, Undo } from "../Icons";
import { countOf } from "../ListTools";
import { Button, Checkbox, Empty, ErrorNote, IconButton, Loading, must, Notice, Page, TabNav, timeAgo, useApp, useLoad } from "../ui";
import { useTeamChoices } from "../FieldColumns";
import { notify } from "../Undo";
import { codeOf, type Place } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { NewTaskIn, type Draft } from "./NewTask";
import { nameIn } from "./taskBits";
import { TaskSheet } from "./TaskSheet";

// Beside My tasks: drafts, what was archived and what was deleted, each a plain list with what can be done there.

export function TaskTabs({ value }: { value: "mine" | Place }) {
  const router = useRouter();
  return <TabNav look="line" label="Tasks" value={value} onChange={(v) => router.push(v === "mine" ? "/tasks" : `/tasks/${v}`)} tabs={[{ value: "mine", label: "My tasks", icon: <CheckSquare /> }, { value: "all", label: "All tasks", icon: <ListIcon /> }, { value: "drafts", label: "Drafts", icon: <FileIcon /> }, { value: "archived", label: "Archived", icon: <Archive /> }, { value: "trash", label: "Trash", icon: <Trash /> }]} />;
}

type Row = { id: string; title: string; sub: string; project?: string; data?: Partial<Draft> };
const STEP = 200;

export function TaskPlace({ place }: { place: Exclude<Place, "all"> }) {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const [ticked, setTicked] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [most, setMost] = useState(STEP);
  const list = useLoad(async (): Promise<Row[]> => {
    if (place === "drafts") {
      const { data, error } = await sb.from("task_drafts").select("id, data, updated_at, project_id, projects(name)").eq("workspace_id", ws.id).order("updated_at", { ascending: false }).limit(most + 1);
      if (error) throw new Error(error.message);
      return (data as unknown as { id: string; data: Partial<Draft>; updated_at: string; project_id: string; projects: { name: string } | null }[]).map((d) => ({ id: d.id, title: d.data.title || "No title", sub: `${d.projects?.name ?? "Project"}, ${timeAgo(d.updated_at)}`, project: d.project_id, data: d.data }));
    }
    if (place === "archived") {
      const rows = must(await sb.from("tasks").select("id, title, number, archived_at, projects(name, key), companies(name)").eq("workspace_id", ws.id).not("archived_at", "is", null).order("archived_at", { ascending: false }).order("id").limit(most + 1)) as unknown as { id: string; title: string; number: number | null; archived_at: string; projects: { name: string; key: string } | null; companies: { name: string } | null }[];
      return rows.map((t) => ({ id: t.id, title: [codeOf(t), t.title].filter(Boolean).join(" "), sub: `${t.projects?.name ?? t.companies?.name ?? "No project"}, archived ${timeAgo(t.archived_at)}` }));
    }
    const rows = must(await sb.rpc("task_trash_list", { p_ws: ws.id })) as { id: string; title: string; code: string | null; place: string | null; trashed_at: string; trashed_by: string | null; more: number }[];
    return rows.map((t) => ({ id: t.id, title: [t.code, t.title].filter(Boolean).join(" "), sub: `${t.place ?? "No project"}, deleted ${timeAgo(t.trashed_at)} by ${nameIn(team, t.trashed_by)}${t.more ? `, with ${countOf(t.more, "subtasks")}` : ""}` }));
  }, `place:${place}:${ws.id}:${most}:${place === "trash" ? team.length : 0}`);
  const rows = list.data?.slice(0, place === "trash" ? undefined : most) ?? null;
  const picked = ticked.filter((id) => rows?.some((r) => r.id === id));
  const done = (error: { message: string } | null, text: string) => { notify(error ? plainError(error.message, "Couldn't save") : text); setTicked([]); list.reload(); };
  async function back(ids: string[]) {
    setBusy(true);
    const { data, error } = await withRetry(() => (place === "trash" ? sb.rpc("task_restore", { p_ids: ids }) : sb.rpc("task_archive", { p_ids: ids, p_on: false })));
    setBusy(false);
    done(error, `Restored ${countOf(Number(data ?? ids.length), "tasks")}`);
  }
  async function remove(ids: string[]) {
    const what = place === "drafts" ? "drafts" : "tasks";
    if (!(await askConfirm(`Delete ${countOf(ids.length, what)} for good?`, { body: place === "trash" ? "Their subtasks in the trash, files and comments go too. This can't be undone." : "This can't be undone.", ok: "Delete for good", danger: true }))) return;
    setBusy(true);
    const { error } = await withRetry(() => (place === "trash" ? sb.rpc("task_purge", { p_ids: ids }) : sb.from("task_drafts").delete().in("id", ids)));
    setBusy(false);
    done(error, `Deleted ${countOf(ids.length, what)}`);
  }
  const open = (r: Row) => (place === "archived" ? setOpenId(r.id) : place === "drafts" ? setDraft(r) : undefined);
  return (
    <Page icon={<CheckSquare size={14} />} title={place === "drafts" ? "Drafts" : place === "archived" ? "Archived tasks" : "Trash"} flush tabs={<TaskTabs value={place} />}
      toolbar={rows?.length ? (
        <span className="flex min-h-8 flex-wrap items-center gap-2 px-2 text-[13px]">
          <Checkbox label="Select all" checked={picked.length === rows.length} onChange={() => setTicked(picked.length === rows.length ? [] : rows.map((r) => r.id))} />
          <span className="text-muted">{picked.length ? `${picked.length} selected` : countOf(rows.length, place === "drafts" ? "drafts" : "tasks")}</span>
          {picked.length && place !== "drafts" ? <Button variant="ghost" busy={busy} onClick={() => void back(picked)}><Undo size={14} /> Restore</Button> : null}
          {picked.length && place !== "archived" ? <Button variant="ghost" busy={busy} onClick={() => void remove(picked)}><Trash size={14} /> Delete for good</Button> : null}
        </span>
      ) : undefined}
    >
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!rows ? (list.error ? null : <Loading shape="table" />) : !rows.length ? (
        <Empty figure="format" title={place === "drafts" ? "No drafts" : place === "archived" ? "Nothing archived" : "The trash is empty"}>{place === "drafts" ? "Close the new task window with something in it, and it waits for you here." : place === "archived" ? "Archive a finished task to take it off the board and keep it." : "Deleted tasks stay here for 60 days, so you can bring them back."}</Empty>
      ) : (
        <>
          {place === "trash" ? <div className="px-(--gutter) pt-3"><Notice message="Tasks are deleted for good after 60 days in the trash." /></div> : null}
          <ul className="divide-y divide-line-light">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-(--gutter) py-2 hover:bg-hover">
                <Checkbox label={`Select ${r.title}`} checked={ticked.includes(r.id)} onChange={() => setTicked(ticked.includes(r.id) ? ticked.filter((x) => x !== r.id) : [...ticked, r.id])} />
                {place === "trash" ? <span className="min-w-0 flex-1 text-[13px]"><span className="block wrap-anywhere">{r.title}</span><span className="block text-[12px] text-muted wrap-anywhere">{r.sub}</span></span> : <button type="button" onClick={() => open(r)} className="min-w-0 flex-1 text-left text-[13px]"><span className="block font-medium wrap-anywhere">{r.title}</span><span className="block text-[12px] text-muted wrap-anywhere">{r.sub}</span></button>}
                {place === "drafts" ? null : <IconButton label={`Restore ${r.title}`} className="size-7" disabled={busy} onClick={() => void back([r.id])}><Undo size={14} /></IconButton>}
                {place === "archived" ? null : <IconButton label={`Delete ${r.title} for good`} align="end" className="size-7 hover:!text-danger" disabled={busy} onClick={() => void remove([r.id])}><Trash size={14} /></IconButton>}
              </li>
            ))}
          </ul>
          {place !== "trash" && list.data!.length > most ? <div className="flex justify-center p-4"><Button variant="ghost" onClick={() => setMost(most + STEP)}>Show older</Button></div> : null}
        </>
      )}
      {openId ? <TaskSheet key={openId} id={openId} onOpen={setOpenId} onClose={() => setOpenId(null)} onChanged={list.reload} /> : null}
      {draft ? <NewTaskIn key={draft.id} project={draft.project!} initial={draft.data} draft={draft.id} onClose={() => { setDraft(null); list.reload(); }} onMade={(id) => { list.reload(); if (id) { setDraft(null); setOpenId(null); notify("Task added", { label: "Open", run: () => setOpenId(id) }); } }} /> : null}
    </Page>
  );
}
