"use client";

import { useState } from "react";
import { Activity, Gauge, Megaphone, Milestone as Flagged, Pencil, Plus, Trash } from "../Icons";
import { FieldGroup } from "../RecordBits";
import { RichEditor, RichView } from "../rich";
import { Avatar, Button, Checkbox, ErrorNote, hue, IconButton, Loading, must, Segmented, timeAgo, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { HEALTHS, type Health } from "@/lib/planning";
import { KINDS, share, type Mate, type State } from "@/lib/projects";
import { plainError } from "@/lib/retry";
import type { Doc } from "@/lib/rich";
import { Part, PLAN_PAGE } from "./Cycles";
import { reach } from "./Modules";
import { HealthTag, useToday, type Plan } from "./planBits";
import { ProgressBar, type Project } from "./projectBits";
import { ProjectDetails } from "./ProjectSettings";
import { closedIn, Due, nameIn, type Task } from "./taskBits";
import { Files, Links, type Attached, type TaskLink } from "./TaskParts";
import { said } from "./TaskTalk";

type Update = { id: string; author_id: string | null; health: Health; doc: Doc | null; progress: { total: number; done: number; late: number }; created_at: string; edited_at: string | null };
type Happened = { id: number; field: string; was: unknown; now: unknown; actor_id: string | null; created_at: string; task_id: string; title: string; number: number | null };

/** How a project is going: updates, progress, milestones and what happened last, with its details, links and files beside them. */
export function Overview({ project: p, states, tasks, plan, team, people, manages, onTask, onChanged }: { project: Project; states: State[]; tasks: Task[] | null; plan: Plan; team: Mate[]; people: Mate[]; manages: boolean; onTask: (id: string) => void; onChanged: () => void }) {
  const { sb, session } = useApp();
  const today = useToday();
  const hidden = useHidden();
  const rec = useLoad(async () => {
    const [updates, links, files] = await Promise.all([
      sb.from("project_updates").select("id, author_id, health, doc, progress, created_at, edited_at").eq("project_id", p.id).order("created_at", { ascending: false }).limit(50),
      sb.from("project_links").select("id, url, title, author_id, created_at").eq("project_id", p.id).order("created_at"),
      sb.from("project_files").select("id, name, size, author_id, created_at").eq("project_id", p.id).order("created_at"),
    ]);
    return { updates: must(updates) as Update[], links: must(links) as TaskLink[], files: must(files) as Attached[] };
  }, `overview:${p.id}`);
  const [writing, setWriting] = useState<string | "new" | null>(null);
  const [old, setOld] = useState(false);
  const updates = rec.data?.updates.filter((u) => !hidden.has(u.id)) ?? [];
  const done = () => { setWriting(null); rec.reload(); };
  const remove = (u: Update) => deleteLater("Deleted update", [u.id], async () => { const { error } = await sb.from("project_updates").delete().eq("id", u.id); if (error) throw new Error(error.message); }, rec.reload);
  const at = { on: "project" as const, id: p.id, locked: false };
  return (
    <div className="lg:grid lg:min-h-full lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className={PLAN_PAGE}>
        <Part icon={<Megaphone />} title="Updates" count={updates.length || undefined} action={writing === "new" ? null : <Button variant="ghost" onClick={() => setWriting("new")}><Plus size={13} /> New update</Button>}>
          {writing === "new" ? <UpdateForm project={p.id} was={null} last={updates[0]?.health} people={people} onClose={() => setWriting(null)} onDone={done} /> : null}
          {rec.error ? <ErrorNote message={rec.error} /> : !rec.data ? <Loading /> : !updates.length && writing !== "new" ? <p className="py-3 text-[13px] text-muted">An update says how the project is going. It reaches everyone who follows it.</p> : (
            <ul className="divide-y divide-line-light">
              {updates.slice(0, old ? 50 : 3).map((u) => (writing === u.id ? <li key={u.id}><UpdateForm project={p.id} was={u} people={people} onClose={() => setWriting(null)} onDone={done} /></li> : (
                <li key={u.id} className="py-3 text-[13px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <HealthTag value={u.health} />
                    <Avatar label={nameIn(team, u.author_id)} size={18} />
                    <span className="font-medium">{nameIn(team, u.author_id)}</span>
                    <span className="text-[12px] text-faint">{timeAgo(u.created_at)}{u.edited_at ? ", edited" : ""}</span>
                    <span className="ml-auto flex">
                      {u.author_id === session.user.id ? <IconButton label="Edit update" className="size-7" onClick={() => setWriting(u.id)}><Pencil size={13} /></IconButton> : null}
                      {u.author_id === session.user.id || manages ? <IconButton label="Delete update" align="end" className="size-7 hover:!text-danger" onClick={() => remove(u)}><Trash size={13} /></IconButton> : null}
                    </span>
                  </div>
                  {u.doc ? <div className="mt-1.5"><RichView doc={u.doc} team={team} /></div> : null}
                  <p className="mt-1.5 text-[12px] text-muted">{u.progress.done} of {u.progress.total} tasks done{u.progress.late ? `, ${u.progress.late} overdue` : ""}</p>
                </li>
              )))}
            </ul>
          )}
          {updates.length > 3 ? <Button variant="ghost" onClick={() => setOld(!old)}>{old ? "Show fewer" : "Show older"}</Button> : null}
        </Part>
        <Part icon={<Gauge />} title="Progress">{tasks ? <KindBar states={states} tasks={tasks} today={today} /> : <Loading />}</Part>
        {plan.parts.includes("milestones") && plan.milestones.length ? (
          <Part icon={<Flagged />} title="Milestones" count={plan.milestones.length}>
            <ul className="divide-y divide-line-light">
              {plan.milestones.map((m) => (
                <li key={m.id} className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-[13px]">
                  <Checkbox label={`Reached: ${m.name}`} checked={!!m.done_at} onChange={() => void reach(sb, m, onChanged)} />
                  <Flagged size={14} className="shrink-0 text-faint" />
                  <span className={`min-w-0 flex-1 basis-32 wrap-anywhere ${m.done_at ? "text-muted" : "font-medium"}`}>{m.name}</span>
                  {m.due_on ? <Due due={m.due_on} closed={!!m.done_at} today={today} /> : null}
                  <span className="w-40 text-[12px]"><ProgressBar p={plan.progress.get(m.id)} /></span>
                </li>
              ))}
            </ul>
          </Part>
        ) : null}
        <Happenings project={p} stamp={`${tasks?.length}`} team={team} onTask={onTask} />
      </div>
      <aside className="border-line-light max-lg:border-t lg:border-l lg:pt-2">
        <FieldGroup id="overview:details" title="Details"><ProjectDetails brief project={p} manages={manages} team={team} people={people} onChanged={onChanged} /></FieldGroup>
        {rec.data ? <Links at={at} links={rec.data.links.filter((l) => !hidden.has(l.id))} onChanged={rec.reload} /> : null}
        {rec.data ? <Files at={at} files={rec.data.files.filter((f) => !hidden.has(f.id))} team={team} onChanged={rec.reload} /> : null}
      </aside>
    </div>
  );
}

/** Tasks by the type of their column. Subtasks and cancelled ones don't count. */
function KindBar({ states, tasks, today }: { states: State[]; tasks: Task[]; today: string }) {
  const kindOf = new Map(states.map((s) => [s.id, s.kind]));
  const closed = closedIn(states);
  const top = tasks.filter((t) => !t.parent_id);
  const parts = KINDS.map((k) => ({ ...k, n: top.filter((t) => t.state_id && kindOf.get(t.state_id) === k.value).length }));
  const counted = parts.filter((k) => k.value !== "cancelled");
  const total = counted.reduce((n, k) => n + k.n, 0);
  if (!total) return <p className="py-3 text-[13px] text-muted">No tasks yet.</p>;
  const done = parts.find((k) => k.value === "done")!.n;
  const late = top.filter((t) => t.due_at && t.due_at < today && !closed(t)).length;
  return (
    <div className="space-y-3 py-3">
      <p className="text-[13px]"><span className="text-[16px] font-medium tabular-nums">{share(done, total)}%</span> done, {done} of {total} tasks{late ? <span className="text-danger">, {late} overdue</span> : null}</p>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-[4px]" role="img" aria-label={counted.map((k) => `${k.label}: ${k.n}`).join(", ")}>
        {counted.toReversed().map((k) => (k.n ? <span key={k.value} title={`${k.label}: ${k.n}`} style={{ width: `${(k.n / total) * 100}%`, background: `var(--${hue(k.tone)}-9)` }} className="min-w-1" /> : null))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted">
        {parts.toReversed().filter((k) => k.n).map((k) => <li key={k.value} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: `var(--${hue(k.tone)}-9)` }} />{k.label}<span className="font-medium text-ink tabular-nums">{k.n}</span></li>)}
      </ul>
    </div>
  );
}

function UpdateForm({ project, was, last, people, onClose, onDone }: { project: string; was: Update | null; last?: Health; people: Mate[]; onClose: () => void; onDone: () => void }) {
  const { sb, ws } = useApp();
  const [health, setHealth] = useState<Health>(was?.health ?? last ?? "on_track");
  const [doc, setDoc] = useState<Doc | null>(was?.doc ?? null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    // Not tried again after a lost answer: everyone would hear it twice.
    const { error } = await (was ? sb.from("project_updates").update({ health, doc }).eq("id", was.id) : sb.from("project_updates").insert({ workspace_id: ws.id, project_id: project, health, doc }));
    setBusy(false);
    if (error) return notify(plainError(error.message, "Couldn't save the update"));
    onDone();
  }
  return (
    <div className="space-y-3 py-3">
      <Segmented value={health} onChange={setHealth} options={HEALTHS.map((h) => ({ value: h.value, label: h.label }))} />
      <div className="rounded-md bg-panel shadow-input focus-within:shadow-focus"><RichEditor doc={was?.doc ?? null} label="Update" placeholder="What changed, and what comes next?" people={people} autoFocus className="min-h-20 px-2.5 py-2" onChange={setDoc} onSubmit={() => void save()} /></div>
      <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>{was ? "Save" : "Post update"}</Button></div>
    </div>
  );
}

function Happenings({ project: p, stamp, team, onTask }: { project: Project; stamp: string; team: Mate[]; onTask: (id: string) => void }) {
  const { sb, session } = useApp();
  // What came before the first page, as long as that page stays the same.
  const [older, setOlder] = useState<{ stamp: string; rows: Happened[]; end: boolean }>({ stamp, rows: [], end: false });
  const { rows: before, end } = older.stamp === stamp ? older : { rows: [], end: false };
  const [busy, setBusy] = useState(false);
  const list = useLoad(async () => must(await sb.rpc("project_activity", { p_project: p.id })) as Happened[], `activity:${p.id}:${stamp}`);
  const last = before.at(-1) ?? list.data?.at(-1);
  // A fresh first page can overlap with what was loaded under the old one.
  const rows = list.data ? [...list.data, ...before.filter((b) => b.id < (list.data!.at(-1)?.id ?? 0))] : [];
  async function more() {
    setBusy(true);
    const { data, error } = await sb.rpc("project_activity", { p_project: p.id, p_before: last!.id });
    setBusy(false);
    if (error) return notify(plainError(error.message, "Couldn't load more"));
    setOlder({ stamp, rows: [...before, ...(data as Happened[])], end: (data as Happened[]).length < 30 });
  }
  return (
    <Part icon={<Activity />} title="Activity">
      {list.error ? <ErrorNote message={list.error} /> : !list.data ? <Loading /> : !rows.length ? <p className="py-3 text-[13px] text-muted">Nothing happened yet.</p> : (
        <ul className="space-y-3 py-3 text-[13px]">
          {rows.map((e) => (
            <li key={e.id} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 wrap-anywhere">
                {e.actor_id ? <span className="font-medium">{e.actor_id === session.user.id ? "You" : nameIn(team, e.actor_id)} </span> : null}
                <span className="text-muted">{e.actor_id ? said(e) : said(e).replace(/^./, (c) => c.toUpperCase())}</span>
                <button type="button" onClick={() => onTask(e.task_id)} className="block text-left wrap-anywhere hover:underline">{e.number ? <span className="mr-2 text-faint tabular-nums">{p.key}-{e.number}</span> : null}{e.title}</button>
              </span>
              <span className="shrink-0 text-[12px] text-faint">{timeAgo(e.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
      {list.data?.length === 30 && !end ? <Button variant="ghost" busy={busy} onClick={() => void more()}>Show older</Button> : null}
    </Part>
  );
}
