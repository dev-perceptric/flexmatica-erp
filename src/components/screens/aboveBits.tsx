"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CheckSquare, Pencil, Plus, X } from "../Icons";
import { RichEditor, RichView } from "../rich";
import type { Moved, TimelineTools } from "../TimelineView";
import { Badge, Button, ErrorNote, IconButton, Loading, must, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { hiddenNote, stageLook, type GoalState, type ReleaseState, type Stage } from "@/lib/above";
import type { Mate, Tone } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import type { Doc } from "@/lib/rich";
import { Part, ROW, ROW_END } from "./Cycles";
import { useToday } from "./planBits";
import { ProjectIcon } from "./projectBits";
import { Due, Faces, TaskPicker } from "./taskBits";

// What goals, releases, teams and the list of projects share.


/** The agency's own project stages. Empty while it uses the four there are without any. */
export function useStages() {
  const { sb, ws } = useApp();
  const list = useLoad(async () => must(await sb.from("project_stages").select("id, name, kind, position").eq("workspace_id", ws.id).order("position")) as Stage[], `${ws.id}:stages`, `scr:${ws.id}:stages`);
  return { stages: list.data ?? [], ready: !!list.data, reload: list.reload };
}
export type ProjectLabel = { id: string; name: string; color: Tone };
export function useProjectLabels() {
  const { sb, ws } = useApp();
  const list = useLoad(async () => must(await sb.from("project_labels").select("id, name, color").eq("workspace_id", ws.id).order("position").order("name")) as ProjectLabel[], `${ws.id}:project-labels`, `scr:${ws.id}:project-labels`);
  const rows = list.data ?? [];
  return { rows, reload: list.reload, tone: (name: string): Tone => rows.find((l) => l.name === name)?.color ?? "gray" };
}
export function StageTag({ p, stages }: { p: { status: string; stage_id: string | null }; stages: Stage[] }) {
  const s = stageLook(p, stages);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

type Count = { total: number; done: number; late: number };
/** How far each goal and release is, of what this person can open, and what's left out. */
export function useAboveProgress(stamp: string | number = "") {
  const { sb, ws } = useApp();
  const list = useLoad(async () => {
    const [progress, hidden] = await Promise.all([sb.rpc("above_progress", { p_ws: ws.id }), sb.rpc("above_hidden", { p_ws: ws.id })]);
    return { progress: must(progress) as (Count & { id: string })[], hidden: must(hidden) as { id: string; projects: number; tasks: number }[] };
  }, `${ws.id}:above-progress:${stamp}`, `scr:${ws.id}:above-progress`);
  return { of: (id: string): Count | undefined => list.data?.progress.find((x) => x.id === id), left: (id: string) => hiddenNote(list.data?.hidden.find((x) => x.id === id)), shut: (id: string) => list.data?.hidden.find((x) => x.id === id)?.tasks ?? 0, ready: !!list.data, reload: list.reload };
}

export type Goal = { id: string; name: string; doc: Doc | null; state: GoalState; lead_id: string | null; start_on: string | null; due_on: string | null; closed_at: string | null; created_by: string | null; created_at: string };
export const GOAL = "id, name, doc, state, lead_id, start_on, due_on, closed_at, created_by, created_at";
export type Release = { id: string; name: string; about: string; notes: Doc | null; state: ReleaseState; lead_id: string | null; due_on: string | null; out_at: string | null; created_by: string | null; created_at: string };
export const RELEASE = "id, name, about, notes, state, lead_id, due_on, out_at, created_by, created_at";
export type Team = { id: string; name: string; about: string; color: Tone; lead_id: string | null };
export const TEAM = "id, name, about, color, lead_id";

/** Its maker, its lead, owners and admins change a goal or a release. */
export function useMine() {
  const { ws, session } = useApp();
  return (x: { created_by: string | null; lead_id: string | null }) => ws.role !== "member" || [x.created_by, x.lead_id].includes(session.user.id);
}
/** Saves one row. A row someone may only read comes back empty, so that's said. */
export async function setRow(sb: SupabaseClient, table: "goals" | "releases" | "teams" | "projects", id: string, patch: object) {
  const { data, error } = await withRetry(() => sb.from(table).update(patch).eq("id", id).select("id"));
  if (error) throw new Error(plainError(error.message, "Couldn't save"));
  if (!data?.length) throw new Error(table === "projects" ? "Only its lead, owners and admins can change this project" : table === "teams" ? "Only its lead, owners and admins can change this team" : `Only its maker, its lead, owners and admins can change this ${table === "goals" ? "goal" : "release"}`);
}
/** The same for a list: it shows at once, and goes back when it couldn't be saved. */
export function rowSaver<T extends { id: string }>(sb: SupabaseClient, table: Parameters<typeof setRow>[1], list: { set: (fn: (rows: T[] | null) => T[] | null) => void; reload: () => void }) {
  return async (row: T, patch: Partial<T>) => {
    list.set((rows) => rows?.map((x) => (x.id === row.id ? { ...x, ...patch } : x)) ?? rows);
    try { await setRow(sb, table, row.id, patch); } catch (e) { list.reload(); throw e; }
  };
}
/** Deletes what can be, and says so when some of it wasn't. */
export async function dropRows(sb: SupabaseClient, table: "goals" | "releases" | "teams", ids: string[]) {
  const { data, error } = await withRetry(() => sb.from(table).delete().in("id", ids).select("id"));
  if (error) throw new Error(error.message);
  // Gone already is fine. Still there means it wasn't theirs to delete.
  if ((data?.length ?? 0) < ids.length && must(await sb.from(table).select("id").in("id", ids)).length) throw new Error(table === "teams" ? "Only owners and admins can delete a team" : "Only the maker, the lead, owners and admins can delete this");
}

type Dated = { id: string; start_on: string | null; due_on: string | null };
/** A timeline of projects or goals. There are no links between them, so only dates move. */
export function useDates<T extends Dated>(table: "projects" | "goals", { list, all, done, tone }: { list: { set: (fn: (rows: T[] | null) => T[] | null) => void; reload: () => void }; all: T[]; done: (t: T) => boolean; tone: (t: T) => Tone }): TimelineTools<T> {
  const { sb } = useApp();
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  async function put(items: Moved[]): Promise<boolean> {
    const to = new Map(items.map((x) => [x.id, x]));
    list.set((rows) => rows?.map((r) => { const x = to.get(r.id); return x ? { ...r, start_on: x.start_on, due_on: x.due_at } : r; }) ?? rows);
    // One after another, so an undo right after a move comes last.
    const mine = turn.current.then(async () => { for (const x of items) await setRow(sb, table, x.id, { start_on: x.start_on, due_on: x.due_at }); });
    turn.current = mine.catch(() => {});
    try { await mine; return true; } catch (e) { list.reload(); notify(plainError(e, "Couldn't save the dates")); return false; }
  }
  return {
    all, done, tone, dates: (r) => ({ start: r.start_on, end: r.due_on }),
    onMove: async (items) => { if (await put(items)) notify("Dates changed", { label: "Undo", run: () => void put(items.map((x) => ({ id: x.id, ...x.from, from: { start_on: x.start_on, due_at: x.due_at } }))) }); },
  };
}

/** Formatted text that's read until someone edits it. `more` is what else can be done with it. */
export function Text({ icon, title, doc, people, team, edits, empty, more, start, onSave }: { icon: React.ReactNode; title: string; doc: Doc | null; people: Mate[]; team: Mate[]; edits: boolean; empty: string; more?: React.ReactNode; /** Opens the editor with this in it. */ start?: Doc | null; onSave: (doc: Doc | null) => Promise<boolean> }) {
  const [draft, setDraft] = useState<{ doc: Doc | null; from: Doc | null } | null>(null);
  const [seen, setSeen] = useState(start);
  const [busy, setBusy] = useState(false);
  if (start !== seen) { setSeen(start); if (start) setDraft({ doc: start, from: start }); }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    const ok = await onSave(draft.doc);
    setBusy(false);
    if (ok) setDraft(null);
  }
  return (
    <Part icon={icon} title={title} action={edits && !draft ? <>{more}<Button variant="ghost" onClick={() => setDraft({ doc, from: doc })}><Pencil size={13} /> Edit</Button></> : null}>
      {draft ? (
        <div className="space-y-3 py-3">
          <div className="rounded-md bg-panel shadow-input focus-within:shadow-focus"><RichEditor doc={draft.from} label={title} placeholder={empty} people={people} autoFocus className="min-h-32 px-2.5 py-2" onChange={(d) => setDraft((was) => was && { ...was, doc: d })} onSubmit={() => void save()} /></div>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save</Button></div>
        </div>
      ) : doc ? <div className="py-3"><RichView doc={doc} team={team} /></div> : <p className="py-3 text-[13px] text-muted">{edits ? empty : `No ${title.toLowerCase()} yet.`}</p>}
    </Part>
  );
}

export type TaskRow = { id: string; title: string; number: number | null; project_id: string | null; assignees: string[]; due_at: string | null; done_at: string | null; projects: { id: string; name: string; key: string; private: boolean; color: Tone } | null; companies: { id: string; name: string } | null; project_states: { name: string; kind: string } | null };
export const TASK_ROW = "id, title, number, project_id, assignees, due_at, done_at, trashed_at, projects(id, name, key, private, color), companies(id, name), project_states!tasks_state_fkey(name, kind)";
export const closedRow = (t: TaskRow) => !!t.done_at || t.project_states?.kind === "cancelled";
const FIRST = 50;

/** The tasks of a goal or a release, open ones first. */
export function TaskRows({ rows, error, team, empty, note, onOpen, onAdd, onRemove }: { rows: TaskRow[] | null; error: string | null; team: Mate[]; empty: string; note?: string | null; onOpen: (id: string) => void; onAdd: (id: string) => void; onRemove: (t: TaskRow) => void }) {
  const router = useRouter();
  const today = useToday();
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const add = useRef<HTMLSpanElement>(null);
  const list = rows && [...rows].sort((a, b) => Number(closedRow(a)) - Number(closedRow(b)) || (a.due_at ?? "9").localeCompare(b.due_at ?? "9") || a.title.localeCompare(b.title));
  return (
    <Part icon={<CheckSquare />} title="Tasks" count={rows?.length || undefined} action={<span ref={add}><Button variant="ghost" aria-haspopup="dialog" aria-expanded={adding} onClick={() => setAdding(true)}><Plus size={13} /> Add task</Button></span>}>
      {error ? <ErrorNote message={error} /> : !list ? <Loading /> : !list.length ? <p className="py-3 text-[13px] text-muted">{empty}</p> : (
        <ul>
          {list.slice(0, all ? undefined : FIRST).map((t) => (
            <li key={t.id} className={ROW}>
              <button type="button" onClick={() => onOpen(t.id)} className="flex min-w-0 flex-1 basis-48 gap-2 text-left">
                {t.projects && t.number ? <span className="shrink-0 text-muted tabular-nums">{t.projects.key}-{t.number}</span> : null}
                <span className={`min-w-0 wrap-anywhere hover:underline ${closedRow(t) ? "text-muted" : "font-medium"}`}>{t.title}</span>
              </button>
              {t.projects ? <button type="button" onClick={() => router.push(`/projects/${t.projects!.id}`)} className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted hover:underline"><ProjectIcon project={t.projects} size={12} /><span className="wrap-anywhere">{t.projects.name}</span></button> : <span className="text-[12px] text-muted">{t.companies?.name}</span>}
              <Badge tone={t.project_states?.kind === "cancelled" ? "gray" : t.done_at ? "green" : "sky"}>{t.project_states?.name ?? (t.done_at ? "Done" : "To do")}</Badge>
              {t.assignees.length ? <Faces who={t.assignees} team={team} /> : null}
              {t.due_at ? <span className="text-[12px]"><Due due={t.due_at} closed={closedRow(t)} today={today} /></span> : null}
              <span className={ROW_END}><IconButton label={`Take out ${t.title}`} align="end" className="size-8" onClick={() => onRemove(t)}><X size={14} /></IconButton></span>
            </li>
          ))}
        </ul>
      )}
      {list && list.length > FIRST ? <Button variant="ghost" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</Button> : null}
      {note ? <p className="py-2 text-[12px] text-muted">{note}</p> : null}
      {adding ? <TaskPicker anchor={add} label="Find a task to add" onPick={(t) => onAdd(t.id)} onClose={() => setAdding(false)} /> : null}
    </Part>
  );
}
