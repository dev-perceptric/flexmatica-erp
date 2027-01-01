"use client";

import { useRef, useState } from "react";
import { Ban, Calendar, Check, CheckSquare, CircleDashed, Clock, Download, FileIcon, Flag, Folder, Merge, MoreHorizontal, Plus, Send, Tag, Trash, TrayIcon, Undo, UserIcon } from "../Icons";
import { Modal, Sheet as Panel } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { Select } from "../Select";
import { Sheet } from "../Sheet";
import { Badge, Button, Empty, ErrorNote, Field, HeaderAction, IconButton, Input, Loading, must, Segmented, Switch, TextArea, timeAgo, useApp, useLoad } from "../ui";
import { deleteLater, notify } from "../Undo";
import { useMail } from "../Db";
import { isOpen, quoteOver, REQUEST_STATES, SOURCES, type RequestState } from "@/lib/clients";
import { isClosed, PRIORITIES, type Mate, type State } from "@/lib/projects";
import { plainError } from "@/lib/retry";
import { ExtraWork } from "./ExtraWork";
import { useToday } from "./planBits";
import type { Project } from "./projectBits";
import { day } from "./shared";
import { Faces, mateChoices, nameIn, TaskPicker } from "./taskBits";
import { Several, TaskSheet } from "./TaskSheet";
import { download } from "./fileBits";
import { allRows } from "../Records";

// What clients ask for in a project. Each request waits here until someone answers it.

export type Request = {
  id: string; project_id: string; title: string; body: string; name: string; email: string | null; source: string; state: RequestState; later_on: string | null; reason: string; task_id: string | null; quote_id: string | null;
  created_at: string; answered_at: string | null; answered_by: string | null; projects: { id: string; name: string; key: string } | null; tasks: { id: string; title: string; number: number | null; trashed_at: string | null } | null; quotes: { id: string; number: number; status: string; expires_on: string } | null; request_files: { id: string; name: string; size: number }[];
};
export const REQUEST = "id, project_id, title, body, name, email, source, state, later_on, reason, task_id, quote_id, created_at, answered_at, answered_by, projects(id, name, key), tasks(id, title, number, trashed_at), quotes(id, number, status, expires_on), request_files(id, name, size)";
const stateOf = (r: Request, today: string) => (r.state === "waiting" && !isOpen(r, today) ? { label: `Until ${day(r.later_on)}`, tone: "gray" as const } : (quoteOver(r, today) ?? REQUEST_STATES.find((s) => s.value === r.state)!));
/** Accepted, but its task was deleted since, so it can be answered again. */
const undone = (r: Request) => r.state === "accepted" && (!r.tasks || !!r.tasks.trashed_at);
const whoAsked = (r: Request) => r.name || r.email || "The client";

/** Requests in a table, each one opening to be read. `project` says whose each one is, for a client with several. */
export function RequestTable({ rows, project = false, onOpen }: { rows: Request[]; project?: boolean; onOpen: (r: Request) => void }) {
  const today = useToday();
  return (
    <Sheet
      label="Requests"
      min={560}
      cols={[{ label: "Request", icon: <TrayIcon /> }, ...(project ? [{ label: "Project", icon: <Folder />, width: 170 }] : []), { label: "From", icon: <UserIcon />, width: 180 }, { label: "Received", icon: <Clock />, width: 130 }, { label: "Status", icon: <CircleDashed />, width: 130 }]}
      rows={rows.map((r) => {
        const s = stateOf(r, today);
        return { key: r.id, open: () => onOpen(r), cells: [<span key="t" className="font-medium wrap-anywhere">{r.title}</span>, ...(project ? [<span key="p" className="wrap-anywhere">{r.projects?.name}</span>] : []), <span key="f" className="block wrap-anywhere">{whoAsked(r)}<span className="block text-[12px] text-muted">{SOURCES[r.source]}</span></span>, <span key="d" className="text-muted">{timeAgo(r.created_at)}</span>, <Badge key="s" tone={s.tone}>{s.label}</Badge>] };
      })}
    />
  );
}

type Around = { project: Project; states: State[]; team: Mate[]; people: Mate[] };
export function Requests({ project, states, team, people, onChanged }: Around & { onChanged: () => void }) {
  const { sb } = useApp();
  const today = useToday();
  const [tab, setTab] = useState<"open" | "later" | "done">("open");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const list = useLoad(() => allRows<Request>((a, b) => sb.from("requests").select(REQUEST).eq("project_id", project.id).order("created_at", { ascending: false }).order("id").range(a, b)), `requests:${project.id}`);
  const all = list.data ?? [];
  const parts = { open: all.filter((r) => isOpen(r, today) || quoteOver(r, today)), later: all.filter((r) => r.state === "waiting" && !isOpen(r, today)), done: all.filter((r) => r.state !== "waiting" && !quoteOver(r, today)) };
  const rows = parts[tab];
  const one = all.find((r) => r.id === open);
  const reload = () => { list.reload(); onChanged(); };
  return (
    <div className="space-y-4 px-(--gutter) py-4">
      {project.archived_at ? null : <HeaderAction><Button onClick={() => setAdding(true)}><Plus size={14} /> Add request</Button></HeaderAction>}
      <div>
        <Segmented value={tab} onChange={setTab} options={[{ value: "open", label: "Waiting", count: parts.open.length }, { value: "later", label: "Later", count: parts.later.length }, { value: "done", label: "Answered", count: parts.done.length }]} />
      </div>
      {list.error ? <ErrorNote message={list.error} /> : !list.data ? <Loading shape="table" /> : rows.length ? <RequestTable rows={rows} onOpen={(r) => setOpen(r.id)} /> : (
        <Empty figure="format" title={tab === "open" ? (all.length ? "Nothing is waiting" : "No requests yet") : tab === "later" ? "Nothing put off" : "No answered requests"}>{tab === "open" && !all.length ? "Clients can send them from the client page, a form or an email. You can turn these on in the project's settings." : null}</Empty>
      )}
      {one ? <OneRequest r={one} project={project} states={states} team={team} people={people} onClose={() => setOpen(null)} onChanged={reload} /> : null}
      {adding ? <AddRequest project={project.id} onClose={() => setAdding(false)} onMade={() => { setAdding(false); setTab("open"); reload(); }} /> : null}
    </div>
  );
}

function AddRequest({ project, onClose, onMade }: { project: string; onClose: () => void; onMade: () => void }) {
  const { sb } = useApp();
  const [v, setV] = useState({ title: "", body: "", name: "" });
  const [once] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    if (!v.title.trim()) return setError("Title required");
    setBusy(true);
    const { error: e } = await sb.rpc("request_add", { p_project: project, d: { ...v, once } });
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't add the request"));
    onMade();
  }
  return (
    <Modal title="Add request" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Add</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Title"><Input aria-label="Title" autoFocus maxLength={300} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field icon={<UserIcon />} label="Who asked (optional)"><Input aria-label="Who asked" maxLength={120} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Details (optional)"><TextArea aria-label="Details" rows={4} maxLength={20000} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

function OneRequest({ r, project, states, team, people, onClose, onChanged }: Around & { r: Request; onClose: () => void; onChanged: () => void }) {
  const { sb } = useApp();
  const today = useToday();
  const mailed = useMail();
  const at = useRef<HTMLSpanElement>(null);
  const [doing, setDoing] = useState<"accept" | "quote" | "decline" | "later" | "same" | null>(null);
  const [task, setTask] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = !!project.archived_at;
  /** Says what went wrong, or nothing. */
  async function answer(state: RequestState, d: object, done: string): Promise<string | null> {
    setBusy(true);
    const { error } = await sb.rpc("request_answer", { p_id: r.id, p_state: state, d });
    setBusy(false);
    if (error) return plainError(error.message, "Couldn't save the answer");
    notify(done);
    setDoing(null);
    onChanged();
    return null;
  }
  const quick = async (state: RequestState, d: object, done: string) => { const e = await answer(state, d, done); if (e) notify(e); };
  const drop = () => { onClose(); deleteLater("Deleted request", [r.id], async () => must(await sb.from("requests").delete().eq("id", r.id).select("id")), onChanged); };
  const deletes = r.quote_id ? [] : [{ label: "Delete", icon: <Trash size={14} />, onClick: drop, danger: true }];
  const s = stateOf(r, today);
  const tells = mailed && r.email && r.source !== "team";
  return (
    <Panel open over label="Request" title="Request" onClose={onClose}>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <div className="space-y-3 px-4 pt-4 pb-3">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={s.tone}>{s.label}</Badge><span className="text-[12px] text-muted">{SOURCES[r.source]}, {timeAgo(r.created_at)}</span></div>
          <h2 className="text-[18px] leading-snug font-medium wrap-anywhere">{r.title}</h2>
          <p className="text-[13px] text-muted wrap-anywhere">{[r.name, r.email].filter(Boolean).join(", ") || "The client"}</p>
          {r.body ? <p className="text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere">{r.body}</p> : null}
          {r.reason ? <p className="text-[13px] whitespace-pre-wrap wrap-anywhere"><span className="text-muted">Reason: </span>{r.reason}</p> : null}
          {undone(r) ? <p className="text-[13px] text-warning">Its task was deleted. Reopen it to answer again.</p> : r.tasks ? <Button variant="ghost" onClick={() => setTask(r.tasks!.id)}><CheckSquare size={14} /> {r.tasks.number ? `${project.key}-${r.tasks.number} ` : ""}{r.tasks.title}</Button> : null}
          {r.quotes ? <a className="flex items-center gap-2 text-[13px] hover:underline" href={`/quotes/${r.quotes.id}`}><Send size={14} className="text-faint" /> Quote {r.quotes.number}{quoteOver(r, today) ? ". Reopen the request to answer it another way." : r.state === "quoted" ? ". Once it's paid, the task is added." : ""}</a> : null}
          {r.answered_by ? <p className="text-[12px] text-faint">Answered by {nameIn(team, r.answered_by)}, {timeAgo(r.answered_at!)}</p> : null}
          {locked || (r.state === "accepted" && !undone(r)) ? null : r.state === "waiting" ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button onClick={() => setDoing("accept")}><Check size={14} /> Accept</Button>
              <Button variant="ghost" onClick={() => setDoing("quote")}><Send size={14} /> Send quote</Button>
              <Button variant="ghost" onClick={() => setDoing("decline")}><Ban size={14} /> Decline</Button>
              <span ref={at}><Menu label="More answers" icon={<MoreHorizontal size={16} />} items={[{ label: "Same as a task", icon: <Merge size={14} />, onClick: () => setDoing("same") }, isOpen(r, today) ? { label: "Put off", icon: <Clock size={14} />, onClick: () => setDoing("later") } : { label: "Bring back now", icon: <Undo size={14} />, onClick: () => void quick("waiting", {}, "Back under Waiting") }, ...deletes]} /></span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button variant="ghost" busy={busy} onClick={() => void quick("waiting", {}, "Back under Waiting")}><Undo size={14} /> Reopen</Button>
              {deletes.length && r.state !== "quoted" && r.state !== "accepted" ? <Menu label="More answers" icon={<MoreHorizontal size={16} />} items={deletes} /> : null}
            </div>
          )}
        </div>
        {r.request_files.length ? (
          <FieldGroup id="request:files" title="Files" count={r.request_files.length}>
            <ul className="px-2">
              {r.request_files.map((f) => (
                <li key={f.id} className="flex min-h-9 items-center gap-2 border-b border-line-light py-1 text-[13px]"><FileIcon size={14} className="shrink-0 text-faint" /><span className="min-w-0 flex-1 wrap-anywhere">{f.name}</span><IconButton label={`Download ${f.name}`} align="end" className="size-7" onClick={() => void download(sb, "request_files", f)}><Download size={13} /></IconButton></li>
              ))}
            </ul>
          </FieldGroup>
        ) : null}
      </div>
      {doing === "accept" ? <Accept r={r} project={project} states={states} team={team} people={people} busy={busy} tells={!!tells} onClose={() => setDoing(null)} send={(d) => answer("accepted", d, "Task added")} /> : null}
      {doing === "decline" ? <Decline busy={busy} tells={!!tells} onClose={() => setDoing(null)} send={(reason) => answer("declined", { reason }, "Request declined")} /> : null}
      {doing === "later" ? <Later busy={busy} today={today} onClose={() => setDoing(null)} send={(later_on) => answer("waiting", { later_on }, `Put off until ${day(later_on)}`)} /> : null}
      {doing === "same" ? <TaskPicker anchor={at} label="Find the task" not={r.id} onPick={(t) => void quick("duplicate", { task: t.id }, "Marked as a duplicate")} onClose={() => setDoing(null)} /> : null}
      {doing === "quote" ? (project.company_id ? <ExtraWork client={project.company_id} request={r} onClose={() => { setDoing(null); }} onSent={onChanged} /> : (
        <Modal title="Client required" onClose={() => setDoing(null)} footer={<Button onClick={() => setDoing(null)}>Done</Button>}><p className="text-[13px]">Pick this project&apos;s client in its settings first, so the quote has someone to go to.</p></Modal>
      )) : null}
      {task ? <TaskSheet key={task} id={task} onOpen={setTask} onClose={() => setTask(null)} onChanged={onChanged} /> : null}
    </Panel>
  );
}

type Send<T> = { busy: boolean; onClose: () => void; send: (v: T) => Promise<string | null> };
const Tells = ({ on, what }: { on: boolean; what: string }) => (on ? <p className="text-[12px] text-muted">{what}</p> : null);

function Accept({ r, project, states, team, people, busy, tells, onClose, send }: Around & Send<object> & { r: Request; tells: boolean }) {
  const [v, setV] = useState({ title: r.title, state: (states.find((s) => s.kind === "todo") ?? states.find((s) => !isClosed(s.kind)) ?? states[0])?.id ?? "", priority: "none" as string, due_at: "", assignees: project.default_assignee ? [project.default_assignee] : ([] as string[]), shared: true });
  const [error, setError] = useState("");
  async function go() {
    if (busy) return;
    if (!v.title.trim()) return setError("Title required");
    setError((await send({ ...v, state: v.state || null })) ?? "");
  }
  return (
    <Modal title="Accept as a task" submit locked={busy} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void go()}>Add task</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Title"><Input aria-label="Title" autoFocus maxLength={300} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field icon={<CircleDashed />} label="Status"><Select ariaLabel="Status" value={v.state} onChange={(state) => setV({ ...v, state })} options={states.filter((s) => !isClosed(s.kind)).map((s) => ({ value: s.id, label: s.name }))} /></Field>
          <Field icon={<Flag />} label="Priority"><Select ariaLabel="Priority" value={v.priority} onChange={(priority) => setV({ ...v, priority })} options={PRIORITIES.toReversed().map((p) => ({ value: p.value as string, label: p.label }))} /></Field>
          <Field icon={<Calendar />} label="Due date"><Input aria-label="Due date" type="date" value={v.due_at} onChange={(e) => setV({ ...v, due_at: e.target.value })} /></Field>
        </div>
        <Several name="people" label="Assignees" empty="Nobody" placeholder="Find a teammate" picked={v.assignees} choices={mateChoices(people)} show={<Faces who={v.assignees} team={team} names />} onSave={async (assignees) => { setV((n) => ({ ...n, assignees })); return true; }} />
        <label className="flex items-center gap-2 text-[13px]"><Switch label="Visible to client" on={v.shared} onChange={(shared) => setV({ ...v, shared })} /> Visible to client</label>
        <Tells on={tells} what={`${whoAsked(r)} gets an email that it's accepted.`} />
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
function Decline({ busy, tells, onClose, send }: Send<string> & { tells: boolean }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  async function go() {
    if (busy) return;
    if (!reason.trim()) return setError("Reason required");
    setError((await send(reason)) ?? "");
  }
  return (
    <Modal title="Decline request" submit locked={busy} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" busy={busy} onClick={() => void go()}>Decline</Button></>}>
      <div className="space-y-3">
        <Field label="Reason for the client"><TextArea aria-label="Reason" autoFocus rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Tells on={tells} what="It goes to them by email." />
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
function Later({ busy, today, onClose, send }: Send<string> & { today: string }) {
  const [on, setOn] = useState("");
  const [error, setError] = useState("");
  const go = async () => { if (busy) return; if (!on || on <= today) return setError("Pick a day after today"); setError((await send(on)) ?? ""); };
  return (
    <Modal title="Put off request" submit locked={busy} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void go()}>Put off</Button></>}>
      <div className="space-y-3">
        <Field icon={<Calendar />} label="Until"><Input aria-label="Until" type="date" autoFocus min={today} value={on} onChange={(e) => setOn(e.target.value)} /></Field>
        <p className="text-[12px] text-muted">It comes back under Waiting on that day. The client doesn&apos;t hear about this.</p>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** What a client asked for, in all their projects. Answering happens in the project. */
export function ClientRequests({ client, onOpen }: { client: string; onOpen: (project: string) => void }) {
  const { sb } = useApp();
  const list = useLoad(async () => {
    const ids = (must(await sb.from("projects").select("id").eq("company_id", client).limit(1000)) as { id: string }[]).map((p) => p.id);
    return ids.length ? (must(await sb.from("requests").select(REQUEST).in("project_id", ids).order("created_at", { ascending: false }).limit(200)) as unknown as Request[]) : [];
  }, `client-requests:${client}`);
  if (list.error) return <ErrorNote message={list.error} />;
  if (!list.data?.length) return null;
  return (
    <section aria-label="Requests" className="space-y-2">
      <h3 className="flex items-center gap-2 text-[13px] font-medium"><TrayIcon size={14} className="text-muted" /> Requests</h3>
      <RequestTable project rows={list.data} onOpen={(r) => onOpen(r.project_id)} />
    </section>
  );
}
