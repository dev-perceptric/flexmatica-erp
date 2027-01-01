"use client";

import { useRef, useState } from "react";
import { askConfirm } from "../Dialogs";
import { FieldGroup, Menu } from "../RecordBits";
import { Download, ExternalLink, FileIcon, LinkIcon, MoreHorizontal, Paperclip, Plus, PullRequest, Trash, X } from "../Icons";
import { Badge, Button, Checkbox, IconButton, Input, quiet, useApp } from "../ui";
import { deleteLater, notify } from "../Undo";
import { PULL, type PullState } from "@/lib/github";
import { codeOf, fileSize, RELATIONS, type Mate, type Relation } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { linkTo } from "@/lib/rich";
import { todayIn } from "@/lib/quotes";
import { download, FILE_MAX, toBase64 } from "./fileBits";
import { day, saveError } from "./shared";
import { Due, Faces, nameIn, newTask, TaskPicker, type Task } from "./taskBits";
import { needsMore, NewTaskIn } from "./NewTask";
import { Hidden, type Around, type Open } from "./TaskSheet";

// The parts of an open task under its description: subtasks, related tasks, links and files.

export type Attached = { id: string; name: string; size: number; author_id: string | null; created_at: string };
export type TaskLink = { id: string; url: string; title: string; author_id: string | null; created_at: string };

type Sub = Task & { projects: { id: string; name: string; key: string } | null };
export function Subtasks({ t, subs, hidden, team, onOpen, onChanged }: { t: Open; subs: Sub[]; /** How many more there are in projects that aren't open to whoever looks. */ hidden: number; team: Mate[]; onOpen: (id: string) => void; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [full, setFull] = useState(false);
  const at = useRef<HTMLDivElement>(null);
  const locked = !!t.archived_at;
  if (!t.project_id || (locked && !subs.length && !hidden)) return null;
  const today = todayIn(ws.timezone);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await newTask(sb, ws.id, { project_id: t.project_id, parent_id: t.id, title: title.trim(), assignees: t.projects?.default_assignee ? [t.projects.default_assignee] : [] });
      setTitle("");
      onChanged();
    } catch (err) {
      if (needsMore(err)) setFull(true);
      else notify(saveError(err));
    }
    setBusy(false);
  }
  async function put(id: string, key: string, value: string | null) {
    const { error } = await withRetry(() => sb.rpc("update_record", { p_type: "task", p_id: id, p_key: key, p_value: value }));
    if (error) notify(plainError(error.message, "Couldn't save"));
    onChanged();
  }
  return (
    <FieldGroup id="task:subtasks" title={subs.length ? `Subtasks, ${subs.filter((s) => s.done_at).length} of ${subs.length} done` : "Subtasks"}>
      <ul className="px-2">
        {subs.map((s) => (
          <li key={s.id} className="group/sub flex min-h-9 items-center gap-2.5 border-b border-line-light py-1 text-[13px]">
            <Checkbox label={`Done: ${s.title}`} checked={!!s.done_at} disabled={!!s.archived_at} onChange={() => void put(s.id, "done_at", s.done_at ? null : new Date().toISOString())} />
            <button type="button" onClick={() => onOpen(s.id)} className={`min-w-0 flex-1 text-left wrap-anywhere hover:underline ${s.done_at ? "text-muted line-through" : ""}`}>{s.title}</button>
            {s.project_id !== t.project_id && s.projects ? <span className="text-[12px] text-faint tabular-nums" title={s.projects.name}>{codeOf(s)}</span> : null}
            {s.due_at ? <span className="text-[12px]"><Due due={s.due_at} closed={!!s.done_at} today={today} /></span> : null}
            {s.assignees.length ? <Faces who={s.assignees} team={team} /> : null}
            {locked || s.archived_at ? null : <IconButton label={`Take ${s.title} out`} align="end" className="size-7" onClick={() => void put(s.id, "parent_id", null)}><X size={13} /></IconButton>}
          </li>
        ))}
        {hidden ? <li className="flex min-h-9 items-center border-b border-line-light text-[13px] text-faint">{hidden === 1 ? "1 more in a private project" : `${hidden} more in private projects`}</li> : null}
      </ul>
      {locked ? null : (
        <div ref={at} className="flex items-center gap-2 px-2 pt-1">
          <form onSubmit={add} className="flex min-w-0 flex-1 items-center gap-2">
            <input value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="New subtask" aria-label="New subtask" className={`${quiet} text-[13px]`} />
            {title.trim() ? <Button type="submit" busy={busy} variant="ghost"><Plus size={13} /> Add</Button> : null}
          </form>
          {title.trim() ? null : <Button variant="ghost" aria-haspopup="dialog" aria-expanded={picking} onClick={() => setPicking(true)}>Add existing</Button>}
          {picking ? <TaskPicker anchor={at} label="Find a task to put under this one" not={t.id} onPick={(p) => void put(p.id, "parent_id", t.id)} onClose={() => setPicking(false)} /> : null}
          {full ? <NewTaskIn project={t.project_id} initial={{ title: title.trim(), parent: { id: t.id, title: t.title } }} onClose={() => setFull(false)} onMade={(id) => { if (id) setFull(false); setTitle(""); onChanged(); }} /> : null}
        </div>
      )}
    </FieldGroup>
  );
}

export function Relations({ t, list, onOpen, onChanged }: { t: Open; list: Around["relations"]; onOpen: (id: string) => void; onChanged: () => void }) {
  const { sb } = useApp();
  const [kind, setKind] = useState<Relation | null>(null);
  const at = useRef<HTMLDivElement>(null);
  const locked = !!t.archived_at;
  if (locked && !list.length) return null;
  async function put(run: () => PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await withRetry(run);
    if (error) notify(plainError(error.message, "Couldn't save"));
    onChanged();
  }
  /** Two tasks have one link. A new one asks before it takes the place of the old one. */
  async function relate(other: string, as: Relation) {
    const send = (replace: boolean) => withRetry(() => sb.rpc("task_relate", { p_task: t.id, p_other: other, p_kind: as, p_replace: replace }));
    const { error } = await send(false);
    if (error?.hint !== "linked") return put(() => Promise.resolve({ error }));
    const label = RELATIONS.find((r) => r.value === as)!.label;
    if (await askConfirm(`Change this link to "${label}"?`, { body: `${error.message}. Two tasks can have one link, so this one takes its place.`, ok: "Change it" })) await put(() => send(true));
  }
  return (
    <FieldGroup id="task:relations" title="Related tasks" count={list.length || undefined}>
      <div className="px-2">
        {RELATIONS.filter((r) => list.some((x) => x.kind === r.value)).map((r) => (
          <section key={r.value} aria-label={r.label} className="pb-1">
            <h4 className="pt-1 text-[12px] font-normal text-muted">{r.label}</h4>
            <ul>
              {list.filter((x) => x.kind === r.value).map((x) => (
                <li key={x.id} className="flex min-h-9 items-center gap-2 border-b border-line-light py-1 text-[13px]">
                  {x.task ? (
                    <button type="button" onClick={() => onOpen(x.task!.id)} className={`min-w-0 flex-1 text-left wrap-anywhere hover:underline ${x.task.closed ? "text-muted line-through" : ""}`}>
                      {x.task.code ? <span className="mr-2 inline-block text-faint tabular-nums">{x.task.code}</span> : null}{x.task.title}
                    </button>
                  ) : <span className="flex-1"><Hidden /></span>}
                  {locked ? null : <IconButton label={`Remove ${x.task?.title ?? "a private task"}`} align="end" className="size-7" onClick={() => void put(() => sb.rpc("task_unrelate", { p_task: t.id, p_id: x.id }))}><X size={13} /></IconButton>}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {locked ? null : (
          <div ref={at} className="flex flex-wrap gap-1 pt-1">
            {RELATIONS.slice(0, 4).map((r) => <Button key={r.value} variant="ghost" aria-haspopup="dialog" aria-expanded={kind === r.value} onClick={() => setKind(r.value)}>{r.label}</Button>)}
            <Menu label="More links" icon={<MoreHorizontal size={15} />} items={RELATIONS.slice(5).map((r) => ({ label: r.label, onClick: () => setKind(r.value) }))} />
            {kind ? <TaskPicker key={kind} anchor={at} label={`${RELATIONS.find((r) => r.value === kind)!.label}: find a task`} not={t.id} onPick={(p) => void relate(p.id, kind)} onClose={() => setKind(null)} /> : null}
          </div>
        )}
      </div>
    </FieldGroup>
  );
}

export type PullRow = { id: string; repo: string; number: number; title: string; url: string; state: PullState; author: string; updated_at: string };
/** The pull requests that name this task. GitHub sends them, so there's nothing to add here. */
export function Pulls({ list }: { list: PullRow[] }) {
  if (!list.length) return null;
  return (
    <FieldGroup id="task:pulls" title="Pull requests" count={list.length}>
      <ul className="px-2">
        {list.map((p) => (
          <li key={p.id} className="flex min-h-9 items-center gap-2 border-b border-line-light py-1 text-[13px]">
            <PullRequest size={14} className="shrink-0 text-faint" />
            <a href={/^https:/.test(p.url) ? p.url : undefined} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 wrap-anywhere hover:underline">{p.title}<span className="ml-2 text-[12px] text-faint">{p.repo} {p.number}{p.author ? `, ${p.author}` : ""}</span></a>
            <Badge tone={PULL[p.state].tone}>{PULL[p.state].label}</Badge>
          </li>
        ))}
      </ul>
    </FieldGroup>
  );
}

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
/** Whose links and files these are. */
type At = { on: "task" | "project"; id: string; locked: boolean };
export const onTask = (t: Open): At => ({ on: "task", id: t.id, locked: !!t.archived_at });

export function Links({ at, links, onChanged }: { at: At; links: TaskLink[]; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const [v, setV] = useState<{ url: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = at.locked;
  if (locked && !links.length) return null;
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !v) return;
    const url = linkTo(v.url);
    if (!url || !/^https?:/i.test(url)) return setError("Enter a web address, like example.com/brief");
    setBusy(true);
    // Not tried again after a lost answer: the link could be there twice.
    const { error: e2 } = await sb.from(`${at.on}_links`).insert({ workspace_id: ws.id, [`${at.on}_id`]: at.id, url, title: v.title.trim() });
    setBusy(false);
    if (e2) return setError(plainError(e2.message, "Couldn't add the link"));
    setV(null);
    setError("");
    onChanged();
  }
  const remove = (l: TaskLink) => deleteLater("Deleted link", [l.id], async () => { const { error: e } = await sb.from(`${at.on}_links`).delete().eq("id", l.id); if (e) throw new Error(e.message); }, onChanged);
  return (
    <FieldGroup id={`${at.on}:links`} title="Links" count={links.length || undefined}>
      <div className="px-2">
        <ul>
          {links.map((l) => (
            <li key={l.id} className="flex min-h-9 items-center gap-2 border-b border-line-light py-1 text-[13px]">
              <LinkIcon size={14} className="shrink-0 text-faint" />
              <a href={linkTo(l.url) ?? undefined} target="_blank" rel="noopener noreferrer nofollow" title={l.url} className="flex min-w-0 flex-1 items-center gap-1.5 hover:underline"><span className="wrap-anywhere">{l.title || l.url}</span><ExternalLink size={11} className="shrink-0 text-faint" /></a>
              {l.title ? <span className="shrink-0 text-[12px] text-faint">{hostOf(l.url)}</span> : null}
              {locked ? null : <IconButton label={`Delete ${l.title || l.url}`} align="end" className="size-7 hover:!text-danger" onClick={() => remove(l)}><Trash size={13} /></IconButton>}
            </li>
          ))}
        </ul>
        {locked ? null : v ? (
          <form onSubmit={add} className="space-y-2 pt-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <Input autoFocus aria-label="Address" placeholder="Address" maxLength={2000} value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} />
              <Input aria-label="Name (optional)" placeholder="Name (optional)" maxLength={200} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
            </div>
            {error ? <p role="alert" className="text-[12px] text-danger">{error}</p> : null}
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => { setV(null); setError(""); }}>Cancel</Button><Button type="submit" busy={busy} disabled={!v.url.trim()}>Add link</Button></div>
          </form>
        ) : <div className="pt-1"><Button variant="ghost" onClick={() => setV({ url: "", title: "" })}><Plus size={13} /> Add link</Button></div>}
      </div>
    </FieldGroup>
  );
}

export function Files({ at, files, team, onChanged }: { at: At; files: Attached[]; team: Mate[]; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const locked = at.locked;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  async function add(list: FileList | null) {
    if (!list?.length || busy || locked) return;
    setBusy(true);
    for (const f of list) {
      const wrong = f.size > FILE_MAX ? "is over 10 MB" : !f.size ? "is empty" : null;
      if (wrong) { notify(`${f.name} ${wrong}`); continue; }
      try {
        // Not tried again after a lost answer: the file could be there twice.
        const { error } = await sb.from(`${at.on}_files`).insert({ workspace_id: ws.id, [`${at.on}_id`]: at.id, name: f.name.slice(-200), data: await toBase64(f) });
        if (error) notify(plainError(error.message, `Couldn't add ${f.name}`));
      } catch (e) {
        notify(plainError(e, `Couldn't add ${f.name}`));
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    onChanged();
  }
  const remove = (f: Attached) => deleteLater(`Deleted ${f.name}`, [f.id], async () => { const { error } = await sb.from(`${at.on}_files`).delete().eq("id", f.id); if (error) throw new Error(error.message); }, onChanged);
  if (locked && !files.length) return null;
  return (
    <FieldGroup id={`${at.on}:files`} title="Files" count={files.length || undefined}>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); }} className={`rounded-md px-2 pb-1 ${over ? "bg-signal-pale" : ""}`}>
        <ul>
          {files.map((f) => (
            <li key={f.id} className="flex min-h-9 items-center gap-2 border-b border-line-light py-1 text-[13px]">
              <FileIcon size={14} className="shrink-0 text-faint" />
              <button type="button" onClick={() => void download(sb, `${at.on}_files`, f)} className="min-w-0 flex-1 text-left wrap-anywhere hover:underline">{f.name}</button>
              <span className="shrink-0 text-[12px] text-muted" title={`${nameIn(team, f.author_id)}, ${day(f.created_at)}`}>{fileSize(f.size)}</span>
              <IconButton label={`Download ${f.name}`} className="size-7" onClick={() => void download(sb, `${at.on}_files`, f)}><Download size={13} /></IconButton>
              {locked ? null : <IconButton label={`Delete ${f.name}`} align="end" className="size-7 hover:!text-danger" onClick={() => remove(f)}><Trash size={13} /></IconButton>}
            </li>
          ))}
        </ul>
        <input ref={input} type="file" multiple hidden aria-label="Files" onChange={(e) => void add(e.target.files)} />
        {locked ? null : (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button variant="ghost" busy={busy} onClick={() => input.current?.click()}><Paperclip size={13} /> Add files</Button>
            <span className="text-[12px] text-faint">Up to 10 MB each</span>
          </div>
        )}
      </div>
    </FieldGroup>
  );
}
