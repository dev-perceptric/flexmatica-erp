"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChoiceMenu, type Choice } from "../CellPicker";
import { askConfirm } from "../Dialogs";
import { EditableField } from "../EditableField";
import { Building, Check, CheckSquare, Copy, Download, FileIcon, History, ListTree, Lock, MessageCircle, MoreHorizontal, Paperclip, Pencil, Plus, Tag, Trash, Undo, X } from "../Icons";
import { Modal, Sheet } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { deleteRecords } from "../Records";
import { Select } from "../Select";
import { rememberWorkspace } from "../Shell";
import { areaClass, Avatar, Badge, Button, Checkbox, Empty, ErrorNote, Field, IconButton, Input, Loading, must, quiet, TabNav, timeAgo, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { fileSize, isClosed, mentioned, mentionParts, PRIORITIES, priorityOf, typingName, type Mate, type State } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import type { FieldValue } from "@/lib/fieldTypes";
import { loadStates, type Project } from "./projectBits";
import { copyLink } from "./quoteBits";
import { LinkField } from "./RecordSheet";
import { day, saveError, useSaveField } from "./shared";
import { Due, Faces, nameIn, newTask, TASK, useProjectPeople, type Task } from "./taskBits";
import { todayIn } from "@/lib/quotes";

type Home = { id: string; name: string; key: string; private: boolean; lead_id: string | null };
type Open = Task & { workspace_id: string; description: string; owner_id: string | null; company_id: string | null; projects: Home | null; companies: { id: string; name: string } | null };
type Comment = { id: string; body: string; author_id: string | null; mentions: string[]; created_at: string; edited_at: string | null };
type Attached = { id: string; name: string; size: number; author_id: string | null; created_at: string };
type Event = { id: number; field: string; was: unknown; now: unknown; actor_id: string | null; created_at: string };

const FILE_MAX = 10_000_000;

// Comments being written, kept while the panel is closed or shows another task.
const drafts = new Map<string, string>();

/** One task, open beside the list it was picked from. */
export function TaskSheet({ id, labels = [], onOpen, onClose, onChanged }: { id: string; labels?: string[]; /** Opens another task in the same place, like a subtask. */ onOpen: (id: string) => void; onClose: () => void; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const hidden = useHidden();
  const [tab, setTab] = useState<"comments" | "history">("comments");
  const rec = useLoad(async () => {
    const res = await sb.from("tasks").select(`${TASK}, workspace_id, description, owner_id, company_id, projects(id, name, key, private, lead_id), companies(id, name)`).eq("id", id).maybeSingle();
    if (res.error) throw new Error(res.error.message);
    const task = res.data as unknown as Open | null;
    if (!task) throw new Error("Task not found. It may have been deleted, or its project may be private.");
    // A link from an email can lead to another of someone's agencies.
    if (task.workspace_id !== ws.id) {
      const { data } = await sb.from("workspaces").select("name").eq("id", task.workspace_id).maybeSingle();
      return { elsewhere: { id: task.workspace_id, name: (data?.name as string | undefined) ?? "another workspace" }, task: null };
    }
    const [states, subs, parent, files, comments] = await Promise.all([
      task.project_id ? loadStates(sb, task.project_id) : [],
      sb.from("tasks").select(TASK).eq("parent_id", id).order("number"),
      task.parent_id ? sb.from("tasks").select("id, title").eq("id", task.parent_id).maybeSingle() : null,
      sb.from("task_files").select("id, name, size, author_id, created_at").eq("task_id", id).order("created_at"),
      sb.from("task_comments").select("id, body, author_id, mentions, created_at, edited_at").eq("task_id", id).order("created_at"),
    ]);
    return { elsewhere: null, task, states, subs: must(subs) as unknown as Task[], parent: (parent?.data ?? null) as { id: string; title: string } | null, files: must(files) as Attached[], comments: must(comments) as Comment[] };
  }, `task:${id}`);
  const t = rec.data?.task;
  const { team, people } = useProjectPeople(t?.projects);
  const saved = () => { rec.reload(); onChanged(); };
  const save = useSaveField("task", id, saved);
  const states = rec.data?.states ?? [];
  const closed = !!t?.done_at;
  const code = t?.projects && t.number ? `${t.projects.key}-${t.number}` : null;
  async function remove() {
    const n = rec.data!.subs!.length;
    if (!(await askConfirm(`Delete “${t!.title}”?`, { body: n ? "Its subtasks, files and comments will also be deleted." : undefined, ok: "Delete", danger: true }))) return;
    onClose();
    deleteLater("Deleted task", [id], () => deleteRecords(sb, "task", [id]), onChanged);
  }
  return (
    <Sheet open over peek wide onClose={onClose} label={t?.title ?? "Task"}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex min-h-12 shrink-0 items-center gap-1 border-b border-line px-3 py-1.5">
          <CheckSquare size={14} className="mx-1 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 text-[13px] text-muted wrap-anywhere">
            {t?.projects ? <Link href={`/projects/${t.projects.id}`} className="hover:text-ink hover:underline">{t.projects.name}</Link> : "Tasks"}
            {code ? <span className="ml-2 text-faint tabular-nums">{code}</span> : null}
          </span>
          {t ? <Button variant="ghost" onClick={() => void save("done_at", closed ? null : new Date().toISOString())}>{closed ? <><Undo size={14} /> Reopen</> : <><Check size={14} /> Mark done</>}</Button> : null}
          {t ? <Menu label="More actions" icon={<MoreHorizontal size={16} />} items={[{ label: "Copy link", icon: <Copy size={14} />, onClick: () => void copyLink(`${window.location.origin}/tasks/${id}`) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() }]} /> : null}
          <IconButton label="Close" align="end" onClick={onClose}><X size={15} /></IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {rec.error ? <div className="p-4"><ErrorNote message={rec.error} /></div> : null}
          {rec.data?.elsewhere ? (
            <Empty figure="query" title={`This task is in ${rec.data.elsewhere.name}`} action={<Button onClick={() => { rememberWorkspace(rec.data!.elsewhere!.id); window.history.replaceState(null, "", `/tasks/${id}`); window.location.reload(); }}>Switch to it</Button>} />
          ) : !t || !rec.data?.task ? (
            rec.error ? null : <div className="p-4"><Loading shape="record" /></div>
          ) : (
            <>
              <div className="px-4 pt-4 pb-2">
                {rec.data.parent ? <button type="button" onClick={() => onOpen(rec.data!.parent!.id)} className="mb-1 flex items-center gap-1.5 px-2 text-left text-[12px] text-muted hover:text-ink hover:underline"><ListTree size={12} className="shrink-0" /><span className="wrap-anywhere">{rec.data.parent.title}</span></button> : null}
                <Words key={`t${id}`} label="Title" value={t.title} required max={300} oneLine className="text-[18px] leading-snug font-medium" onSave={(v) => save("title", v)} />
                <Words key={`d${id}`} label="Description" placeholder="Add a description" value={t.description} max={20000} className="mt-1 text-[13px] leading-relaxed" onSave={(v) => save("description", v)} />
              </div>
              <Fields t={t} states={states} team={team} people={people} labels={labels} save={save} onMoved={saved} />
              <Subtasks t={t} subs={rec.data.subs.filter((s) => !hidden.has(s.id))} team={team} onOpen={onOpen} onChanged={saved} />
              <Files t={t} files={rec.data.files.filter((f) => !hidden.has(f.id))} team={team} onChanged={rec.reload} />
              <div className="border-t border-line px-4 pt-2 pb-6">
                {t.project_id ? <TabNav look="line" label="Activity" value={tab} onChange={setTab} tabs={[{ value: "comments", label: "Comments", icon: <MessageCircle />, count: rec.data.comments.length || undefined }, { value: "history", label: "History", icon: <History /> }]} /> : <h3 className="py-2 text-[13px] font-medium">Comments</h3>}
                {tab === "history" && t.project_id ? <Changes id={id} stamp={JSON.stringify(t)} team={team} /> : <Comments t={t} comments={rec.data.comments.filter((c) => !hidden.has(c.id))} team={team} people={people} onChanged={rec.reload} />}
              </div>
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}

type Save = (key: string, value: FieldValue) => Promise<boolean>;

/** Text edited where it stands. It saves when it's left, also by closing the panel. */
function Words({ label, value, placeholder, required = false, oneLine = false, max, className, onSave }: { label: string; value: string; placeholder?: string; required?: boolean; oneLine?: boolean; max: number; className: string; onSave: (v: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const text = draft ?? value;
  const latest = useRef({ draft, value, onSave });
  useEffect(() => {
    latest.current = { draft, value, onSave };
    const el = box.current;
    if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; }
  });
  const put = async () => {
    const { draft: d, value: was, onSave: go } = latest.current;
    if (d === null) return;
    const next = d.trim();
    if (next === was || (required && !next)) return setDraft(null);
    // What was typed stays until it's saved.
    if (await go(next)) setDraft((now) => (now === d ? null : now));
  };
  useEffect(() => () => {
    const { draft: d, value: was, onSave: go } = latest.current;
    if (d !== null && d.trim() !== was && (d.trim() || !required)) void go(d.trim());
  }, [required]);
  return (
    <textarea
      ref={box}
      rows={1}
      value={text}
      maxLength={max}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => setDraft(oneLine ? e.target.value.replace(/\n+/g, " ") : e.target.value)}
      onBlur={() => void put()}
      onKeyDown={(e) => { if (e.key === "Enter" && (oneLine || e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.blur(); } }}
      className={`${quiet} block resize-none overflow-hidden ${className}`}
    />
  );
}

function Fields({ t, states, team, people, labels, save, onMoved }: { t: Open; states: State[]; team: Mate[]; people: Mate[]; labels: string[]; save: Save; onMoved: () => void }) {
  const { sb, ws } = useApp();
  const projects = useLoad(async () => must(await sb.from("projects").select("id, name, key").eq("workspace_id", ws.id).is("archived_at", null).order("name")) as Pick<Project, "id" | "name" | "key">[], `${ws.id}:project-names`, `scr:${ws.id}:project-names`);
  const places = [...(t.projects && !projects.data?.some((p) => p.id === t.projects!.id) ? [t.projects] : []), ...(projects.data ?? [])];
  const known = [...new Set([...labels, ...t.labels])];
  async function move(to: string) {
    if (to === (t.project_id ?? "")) return;
    const { data, error } = await sb.rpc("update_record", { p_type: "task", p_id: t.id, p_key: "project_id", p_value: to || null });
    void data;
    if (error) return notify(plainError(error.message, "Couldn't move the task"));
    notify(to ? `Moved to ${places.find((p) => p.id === to)?.name ?? "the project"}` : "Taken out of the project");
    onMoved();
  }
  return (
    <FieldGroup id="task:general" title="Details">
      {states.length ? <EditableField wrap required label="Status" fieldKey="status" type="select" options={states.map((s) => s.name)} value={states.find((s) => s.id === t.state_id)?.name ?? null} onSave={(v) => { const to = states.find((s) => s.name === v); return to ? save("state_id", to.id) : Promise.resolve(false); }} /> : null}
      <Several name="people" label="Assignees" empty="Nobody" placeholder="Find a teammate" picked={t.assignees} choices={[...people, ...t.assignees.filter((a) => !people.some((p) => p.value === a)).map((a) => ({ value: a, label: nameIn(team, a) }))].map((m) => ({ value: m.value, label: m.label, look: <span className="flex min-w-0 items-center gap-2"><Avatar label={m.label} size={18} /><span className="min-w-0 wrap-anywhere">{m.label}</span></span> }))} show={<Faces who={t.assignees} team={team} names />} onSave={(v) => save("assignees", v)} />
      <EditableField wrap label="Priority" fieldKey="priority" type="select" options={PRIORITIES.map((p) => p.label)} value={priorityOf(t.priority).label} onSave={(v) => save("priority", PRIORITIES.find((p) => p.label === v)?.value ?? "none")} />
      <EditableField wrap label="Due date" fieldKey="due_on" type="date" value={t.due_at} onSave={(v) => save("due_at", v)} />
      <EditableField wrap label="Start date" fieldKey="start_on" type="date" value={t.start_on} onSave={(v) => save("start_on", v)} />
      <EditableField wrap label="Estimate (hours)" fieldKey="estimate" type="number" value={t.estimate} onSave={(v) => save("estimate", v)} />
      <Several name="labels" label="Labels" empty="None" placeholder="Find or add a label" add picked={t.labels} choices={known.map((l) => ({ value: l, label: l, look: <Badge>{l}</Badge> }))} show={<span className="flex flex-wrap gap-1">{t.labels.map((l) => <Badge key={l}>{l}</Badge>)}</span>} onSave={(v) => save("labels", v)} />
      {t.parent_id ? null : (
        <LinkField name="project" label="Project">
          <Select key={t.project_id ?? "none"} className="!bg-transparent !shadow-none" ariaLabel="Project" value={t.project_id ?? ""} onChange={(v) => void move(v)} options={[{ value: "", label: "No project" }, ...places.map((p) => ({ value: p.id, label: p.name, hint: p.key }))]} />
        </LinkField>
      )}
      {t.companies ? (
        <LinkField name="company_id" label="Client">
          <Link href={`/clients/${t.companies.id}/tasks`} className="flex min-h-8 items-center gap-1.5 px-1 text-[13px] hover:underline"><Building size={13} className="shrink-0 text-faint" /><span className="wrap-anywhere">{t.companies.name}</span></Link>
        </LinkField>
      ) : null}
    </FieldGroup>
  );
}

/** Several values from a menu that stays open: each tick saves. */
function Several({ name, label, empty, placeholder, picked, choices, show, add = false, onSave }: { name: string; label: string; empty: string; placeholder: string; picked: string[]; choices: Choice[]; show: React.ReactNode; add?: boolean; onSave: (v: string[]) => Promise<boolean> }) {
  const at = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // What was ticked shows at once, before the task comes back with it.
  const [now, setNow] = useState<string[] | null>(null);
  const value = open && now ? now : picked;
  const put = async (next: string[]) => {
    setNow(next);
    if (!(await onSave(next))) setNow(null);
  };
  return (
    <LinkField name={name} label={label}>
      <button ref={at} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setNow(null); setOpen(true); }} className="min-h-8 w-full rounded-md py-1 text-left text-[13px] outline-none hover:bg-hover focus-visible:shadow-focus">
        {picked.length ? show : <span className="text-faint">{empty}</span>}
      </button>
      {open ? (
        <ChoiceMenu
          anchor={at}
          label={label}
          multi
          placeholder={placeholder}
          choices={[...choices, ...value.filter((v) => !choices.some((c) => c.value === v)).map((v) => ({ value: v, label: v, look: <Badge>{v}</Badge> }))]}
          picked={value}
          onPick={(v) => void put(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])}
          onAdd={add ? (text) => void put([...value, text.slice(0, 40)]) : undefined}
          onClear={() => void put([])}
          onClose={() => setOpen(false)}
          onTab={() => setOpen(false)}
        />
      ) : null}
    </LinkField>
  );
}

function Subtasks({ t, subs, team, onOpen, onChanged }: { t: Open; subs: Task[]; team: Mate[]; onOpen: (id: string) => void; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  if (!t.project_id || t.parent_id) return null;
  const today = todayIn(ws.timezone);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await newTask(sb, ws.id, { project_id: t.project_id, parent_id: t.id, title: title.trim() });
      setTitle("");
      onChanged();
    } catch (err) {
      notify(saveError(err));
    }
    setBusy(false);
  }
  async function tick(s: Task) {
    const { error } = await withRetry(() => sb.rpc("update_record", { p_type: "task", p_id: s.id, p_key: "done_at", p_value: s.done_at ? null : new Date().toISOString() }));
    if (error) notify(plainError(error.message, "Couldn't save"));
    onChanged();
  }
  return (
    <FieldGroup id="task:subtasks" title={subs.length ? `Subtasks, ${subs.filter((s) => s.done_at).length} of ${subs.length} done` : "Subtasks"}>
      <ul className="px-2">
        {subs.map((s) => (
          <li key={s.id} className="flex min-h-9 items-center gap-2.5 border-b border-line-light py-1 text-[13px]">
            <Checkbox label={`Done: ${s.title}`} checked={!!s.done_at} onChange={() => void tick(s)} />
            <button type="button" onClick={() => onOpen(s.id)} className={`min-w-0 flex-1 text-left wrap-anywhere hover:underline ${s.done_at ? "text-muted line-through" : ""}`}>{s.title}</button>
            {s.due_at ? <span className="text-[12px]"><Due due={s.due_at} closed={!!s.done_at} today={today} /></span> : null}
            {s.assignees.length ? <Faces who={s.assignees} team={team} /> : null}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex items-center gap-2 px-2 pt-1">
        <input value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="New subtask" aria-label="New subtask" className={`${quiet} text-[13px]`} />
        {title.trim() ? <Button type="submit" busy={busy} variant="ghost"><Plus size={13} /> Add</Button> : null}
      </form>
    </FieldGroup>
  );
}

const toBase64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error("Couldn't read the file")); r.readAsDataURL(f); });

function Files({ t, files, team, onChanged }: { t: Open; files: Attached[]; team: Mate[]; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  async function add(list: FileList | null) {
    if (!list?.length || busy) return;
    setBusy(true);
    for (const f of list) {
      const wrong = f.size > FILE_MAX ? "is over 10 MB" : !f.size ? "is empty" : null;
      if (wrong) { notify(`${f.name} ${wrong}`); continue; }
      try {
        // Not tried again after a lost answer: the file could be there twice.
        const { error } = await sb.from("task_files").insert({ workspace_id: ws.id, task_id: t.id, name: f.name.slice(-200), data: await toBase64(f) });
        if (error) notify(plainError(error.message, `Couldn't add ${f.name}`));
      } catch (e) {
        notify(plainError(e, `Couldn't add ${f.name}`));
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    onChanged();
  }
  async function download(f: Attached) {
    const { data, error } = await withRetry(() => sb.from("task_files").select("data").eq("id", f.id).single());
    if (error || !data) return notify(plainError(error?.message ?? "", "Couldn't download the file"));
    // Always saved, never opened here: a file from a teammate can be a web page.
    const bytes = Uint8Array.from(atob((data as { data: string }).data), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  const remove = (f: Attached) => deleteLater(`Deleted ${f.name}`, [f.id], async () => { const { error } = await sb.from("task_files").delete().eq("id", f.id); if (error) throw new Error(error.message); }, onChanged);
  return (
    <FieldGroup id="task:files" title="Files" count={files.length || undefined}>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); }} className={`rounded-md px-2 pb-1 ${over ? "bg-signal-pale" : ""}`}>
        <ul>
          {files.map((f) => (
            <li key={f.id} className="flex min-h-9 items-center gap-2 border-b border-line-light py-1 text-[13px]">
              <FileIcon size={14} className="shrink-0 text-faint" />
              <button type="button" onClick={() => void download(f)} className="min-w-0 flex-1 text-left wrap-anywhere hover:underline">{f.name}</button>
              <span className="shrink-0 text-[12px] text-muted" title={`${nameIn(team, f.author_id)}, ${day(f.created_at)}`}>{fileSize(f.size)}</span>
              <IconButton label={`Download ${f.name}`} className="size-7" onClick={() => void download(f)}><Download size={13} /></IconButton>
              <IconButton label={`Delete ${f.name}`} align="end" className="size-7 hover:!text-danger" onClick={() => remove(f)}><Trash size={13} /></IconButton>
            </li>
          ))}
        </ul>
        <input ref={input} type="file" multiple hidden aria-label="Files" onChange={(e) => void add(e.target.files)} />
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="ghost" busy={busy} onClick={() => input.current?.click()}><Paperclip size={13} /> Add files</Button>
          <span className="text-[12px] text-faint">Up to 10 MB each</span>
        </div>
      </div>
    </FieldGroup>
  );
}

function Comments({ t, comments, team, people, onChanged }: { t: Open; comments: Comment[]; team: Mate[]; people: Mate[]; onChanged: () => void }) {
  const { sb, ws, session } = useApp();
  const [editing, setEditing] = useState<string | null>(null);
  const me = session.user.id;
  async function add(body: string) {
    const { error } = await sb.from("task_comments").insert({ workspace_id: ws.id, task_id: t.id, body, mentions: mentioned(body, people) });
    if (error) { notify(plainError(error.message, "Couldn't save the comment")); return false; }
    onChanged();
    return true;
  }
  async function change(c: Comment, body: string) {
    const { error } = await withRetry(() => sb.from("task_comments").update({ body, mentions: mentioned(body, people) }).eq("id", c.id));
    if (error) { notify(plainError(error.message, "Couldn't save the comment")); return false; }
    setEditing(null);
    onChanged();
    return true;
  }
  const remove = (c: Comment) => deleteLater("Deleted comment", [c.id], async () => { const { error } = await sb.from("task_comments").delete().eq("id", c.id); if (error) throw new Error(error.message); }, onChanged);
  return (
    <div className="space-y-4 pt-3">
      {comments.map((c) => (
        <article key={c.id} className="flex gap-2.5">
          <Avatar label={nameIn(team, c.author_id)} size={22} />
          <div className="min-w-0 flex-1">
            <div className="flex min-h-6 flex-wrap items-center gap-x-2 text-[12px]">
              <span className="font-medium wrap-anywhere">{c.author_id === me ? "You" : nameIn(team, c.author_id)}</span>
              <span className="text-faint">{timeAgo(c.created_at)}{c.edited_at ? ", edited" : ""}</span>
              <span className="ml-auto flex">
                {c.author_id === me ? <IconButton label="Edit comment" className="size-6" onClick={() => setEditing(c.id)}><Pencil size={12} /></IconButton> : null}
                {c.author_id === me || ws.role !== "member" ? <IconButton label="Delete comment" align="end" className="size-6 hover:!text-danger" onClick={() => remove(c)}><Trash size={12} /></IconButton> : null}
              </span>
            </div>
            {editing === c.id ? (
              <Composer keep={`edit:${c.id}`} initial={c.body} people={people} ok="Save" onCancel={() => setEditing(null)} onSend={(b) => change(c, b)} />
            ) : (
              <p className="text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere">
                {mentionParts(c.body, team).map((p, i) => (p.who && c.mentions.includes(p.who) ? <span key={i} className="font-medium text-signal-ink">{p.text}</span> : <span key={i}>{p.text}</span>))}
              </p>
            )}
          </div>
        </article>
      ))}
      <Composer key={t.id} keep={`${me}:${t.id}`} people={people} ok="Comment" onSend={add} />
    </div>
  );
}

/** A comment being written. @ and a name picks a teammate, who gets an email. */
function Composer({ keep, initial = "", people, ok, onSend, onCancel }: { /** What the draft is kept under. */ keep: string; initial?: string; people: Mate[]; ok: string; onSend: (body: string) => Promise<boolean>; onCancel?: () => void }) {
  const [body, show] = useState(() => drafts.get(keep) ?? initial);
  const setBody = (text: string) => { show(text); if (text === initial) drafts.delete(keep); else drafts.set(keep, text); };
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState<{ from: number; q: string } | null>(null);
  const [hot, setHot] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const found = at ? people.filter((m) => m.label.toLowerCase().includes(at.q.toLowerCase())).slice(0, 6) : [];
  const look = (el: HTMLTextAreaElement) => { setAt(typingName(el.value, el.selectionStart)); setHot(0); };
  function pick(m: Mate) {
    const end = at!.from + 1 + at!.q.length;
    const next = `${body.slice(0, at!.from)}@${m.label} ${body.slice(end).replace(/^ /, "")}`;
    const cursor = at!.from + m.label.length + 2;
    setBody(next);
    setAt(null);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(cursor, cursor); });
  }
  async function send() {
    if (!body.trim() || busy) return;
    setBusy(true);
    if (await onSend(body.trim())) { drafts.delete(keep); if (!onCancel) show(""); }
    setBusy(false);
  }
  return (
    <div>
      <textarea
        ref={box}
        autoFocus={!!onCancel}
        value={body}
        rows={2}
        maxLength={10000}
        aria-label="Comment"
        aria-autocomplete="list"
        placeholder="Write a comment. Type @ to mention a teammate."
        onChange={(e) => { setBody(e.target.value); look(e.target); }}
        onClick={(e) => look(e.currentTarget)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (found.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return setHot((hot + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length); }
            if ((e.key === "Enter" && !e.metaKey && !e.ctrlKey) || e.key === "Tab") { e.preventDefault(); return pick(found[hot]!); }
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return setAt(null); }
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); }
        }}
        className={`${areaClass} [field-sizing:content]`}
      />
      {found.length ? (
        <ul role="listbox" aria-label="Teammates" className="mt-1 rounded-lg bg-panel p-1 shadow-pop">
          {found.map((m, i) => (
            <li key={m.value} role="option" aria-selected={i === hot} onMouseDown={(e) => { e.preventDefault(); pick(m); }} onMouseMove={() => i !== hot && setHot(i)} className={`flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] ${i === hot ? "bg-hover" : ""}`}>
              <Avatar label={m.label} size={18} /> <span className="wrap-anywhere">{m.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {body.trim() || onCancel ? (
        <div className="mt-2 flex justify-end gap-2">
          {onCancel ? <Button variant="ghost" onClick={() => { drafts.delete(keep); onCancel(); }}>Cancel</Button> : null}
          <Button busy={busy} disabled={!body.trim()} onClick={() => void send()}>{ok}</Button>
        </div>
      ) : null}
    </div>
  );
}

const SAID: Record<string, string> = { created: "created this task", title: "renamed this task", description: "changed the description", priority: "changed the priority", assignees: "changed the assignees", labels: "changed the labels", start_on: "changed the start date", due_at: "changed the due date", estimate: "changed the estimate", state: "changed the status", project: "moved this task" };

function Changes({ id, stamp, team }: { id: string; stamp: string; team: Mate[] }) {
  const { sb, session } = useApp();
  const list = useLoad(async () => must(await sb.from("task_events").select("id, field, was, now, actor_id, created_at").eq("task_id", id).order("id", { ascending: false }).limit(200)) as Event[], `task-events:${id}:${stamp}`);
  const say = (f: string, v: unknown): string => {
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "none";
    if (f === "assignees") return (v as string[]).map((a) => nameIn(team, a)).join(", ");
    if (f === "priority") return priorityOf(String(v)).label;
    if (f === "start_on" || f === "due_at") return day(String(v)) ?? "none";
    if (f === "estimate") return `${String(v)} h`;
    return Array.isArray(v) ? v.join(", ") : String(v);
  };
  if (list.error) return <div className="pt-3"><ErrorNote message={list.error} /></div>;
  if (!list.data) return <div className="pt-3"><Loading /></div>;
  return (
    <ul className="space-y-3 pt-3 text-[13px]">
      {list.data.map((e) => (
        <li key={e.id}>
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="min-w-0 wrap-anywhere"><span className="font-medium">{e.actor_id === session.user.id ? "You" : nameIn(team, e.actor_id)}</span> <span className="text-muted">{SAID[e.field] ?? "changed this task"}{e.field === "project" ? ` to ${String(e.now)}` : ""}</span></span>
            <span className="ml-auto text-[12px] text-faint">{timeAgo(e.created_at)}</span>
          </span>
          {["created", "description", "project"].includes(e.field) ? null : <span className="block text-[12px] text-muted wrap-anywhere">From {say(e.field, e.was)} to {say(e.field, e.now)}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Adds a task to a project. */
export function NewTask({ project, states, people, onClose, onMade }: { project: { id: string; name: string; private: boolean }; states: State[]; people: Mate[]; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const first = states.find((s) => s.kind === "todo") ?? states.find((s) => !isClosed(s.kind)) ?? states[0];
  const [v, setV] = useState({ title: "", state: first?.id ?? "", who: "", priority: "none", due: "", description: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (busy) return;
    if (!v.title.trim()) return setError("Title required");
    setBusy(true);
    setError("");
    try {
      onMade(await newTask(sb, ws.id, { project_id: project.id, title: v.title.trim(), ...(v.state ? { state_id: v.state } : {}), assignees: v.who ? [v.who] : [], priority: v.priority, due_at: v.due || null, description: v.description.trim() }));
    } catch (e) {
      setError(saveError(e));
      setBusy(false);
    }
  }
  return (
    <Modal title="New task" onClose={onClose} submit footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void add()}>Add</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Title"><Input aria-label="Title" autoFocus maxLength={300} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Description"><textarea aria-label="Description" rows={3} maxLength={20000} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} className={areaClass} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Status"><Select ariaLabel="Status" value={v.state} onChange={(state) => setV({ ...v, state })} options={states.map((s) => ({ value: s.id, label: s.name }))} /></Field>
          <Field label="Assignee"><Select ariaLabel="Assignee" value={v.who} onChange={(who) => setV({ ...v, who })} options={[{ value: "", label: "Nobody" }, ...people]} /></Field>
          <Field label="Priority"><Select ariaLabel="Priority" value={v.priority} onChange={(priority) => setV({ ...v, priority })} options={PRIORITIES.toReversed().map((p) => ({ value: p.value as string, label: p.label }))} /></Field>
          <Field label="Due date"><Input aria-label="Due date" type="date" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} /></Field>
        </div>
        {project.private ? <p className="flex items-center gap-1.5 text-[12px] text-muted"><Lock size={12} /> Only this project&apos;s members can be assigned</p> : null}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
