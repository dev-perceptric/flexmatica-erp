"use client";

import { timeText } from "@/lib/time";
import { useRef, useState } from "react";
import { useMail } from "../Db";
import { Floating } from "../Floating";
import { Eye, EyeOff, LinkIcon, Pencil, Reply, Smile, Trash, Workflow } from "../Icons";
import { RichEditor, RichView } from "../rich";
import { Avatar, Badge, Button, ErrorNote, IconButton, Loading, must, Switch, timeAgo, useApp, useLoad } from "../ui";
import { deleteLater, notify } from "../Undo";
import { EMOJI, mentionParts, priorityOf, type Mate } from "@/lib/projects";
import { estimateText, type Unit } from "@/lib/planning";
import { plainError, withRetry } from "@/lib/retry";
import { isBlank, plainDoc, type Doc } from "@/lib/rich";
import { hasClient } from "./projectBits";
import { copyLink } from "./quoteBits";
import { day } from "./shared";
import { nameIn } from "./taskBits";
import type { Open } from "./TaskSheet";
import { savePictureOf } from "./TaskText";

// What people say about a task: comments and their answers, reactions, and the history.

export type Comment = { id: string; body: string; doc: Doc | null; parent_id: string | null; author_id: string | null; mentions: string[]; created_at: string; edited_at: string | null; /** The client sees it. */ shared: boolean; /** Who wrote it, when they aren't on the team. */ by_name: string | null; /** Where a client hears about an answer. */ by_email: string | null; /** The automation that wrote it. */ by_rule: string | null; /** Only owners and admins still see it. */ hidden_at: string | null };
export type Reaction = { id: string; comment_id: string | null; user_id: string; emoji: string };
export type Event = { id: number; field: string; was: unknown; now: unknown; actor_id: string | null; by_rule: string | null; created_at: string };

// Comments being written, kept while the panel is closed or shows another task.
const drafts = new Map<string, Doc | null>();

/** Emoji on a task (`comment` null) or on one of its comments. */
export function Reactions({ t, comment, all, team, onChanged }: { t: Open; comment: string | null; all: Reaction[]; team: Mate[]; onChanged: () => void }) {
  const { sb, ws, session } = useApp();
  const at = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const mine = all.filter((r) => r.comment_id === comment);
  const shown = EMOJI.map((e) => ({ e, who: mine.filter((r) => r.emoji === e) })).filter((x) => x.who.length);
  const locked = !!t.archived_at;
  async function toggle(emoji: string) {
    setOpen(false);
    const had = mine.find((r) => r.emoji === emoji && r.user_id === session.user.id);
    const { error } = await (had ? sb.from("task_reactions").delete().eq("id", had.id) : sb.from("task_reactions").insert({ workspace_id: ws.id, task_id: t.id, comment_id: comment, emoji }));
    if (error) notify(plainError(error.message, "Couldn't save"));
    onChanged();
  }
  if (locked && !shown.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 pt-1">
      {shown.map(({ e, who }) => {
        const on = who.some((r) => r.user_id === session.user.id);
        const names = who.map((r) => nameIn(team, r.user_id)).join(", ");
        return <button key={e} type="button" disabled={locked} aria-pressed={on} aria-label={`${e} ${who.length}: ${names}`} title={names} onClick={() => void toggle(e)} className={`flex h-6 items-center gap-1 rounded-round border px-2 text-[12px] tabular-nums ${on ? "border-signal bg-signal-pale" : "border-line hover:bg-hover"}`}><span>{e}</span>{who.length}</button>;
      })}
      {locked ? null : <span ref={at}><IconButton label="Add a reaction" className="size-6" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Smile size={14} /></IconButton></span>}
      {open ? (
        <Floating anchor={at} onClose={() => setOpen(false)} role="menu" aria-label="Reactions" className="flex gap-0.5 rounded-lg bg-panel p-1 shadow-pop">
          {EMOJI.map((e) => <button key={e} type="button" role="menuitem" aria-label={e} onClick={() => void toggle(e)} className="flex size-8 items-center justify-center rounded-md text-[16px] hover:bg-hover focus-visible:bg-hover">{e}</button>)}
        </Floating>
      ) : null}
    </div>
  );
}

const linkedComment = () => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("comment"));

export function Comments({ t, comments, reactions, team, people, onChanged }: { t: Open; comments: Comment[]; reactions: Reaction[]; team: Mate[]; people: Mate[]; onChanged: () => void }) {
  const { sb, ws, session } = useApp();
  const [editing, setEditing] = useState<string | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  // The one a link points at is brought into view once.
  const [linked] = useState(linkedComment);
  const seen = useRef(false);
  const show = (id: string) => (el: HTMLElement | null) => { if (el && id === linked && !seen.current) { seen.current = true; requestAnimationFrame(() => el.scrollIntoView({ block: "center" })); } };
  const me = session.user.id;
  const locked = !!t.archived_at;
  // Only where the client can see the task is there something to show them.
  const open = t.shared && hasClient(t.projects), mailed = useMail();
  const told = mailed ? [...new Set(comments.flatMap((c) => (c.by_email && !c.hidden_at ? [c.by_email] : [])))] : [];
  const nameOf = (c: Comment) => c.by_name ?? c.by_rule ?? (c.author_id === me ? "You" : nameIn(team, c.author_id));
  async function show_(c: Comment) {
    const { error } = await withRetry(() => sb.from("task_comments").update({ shared: !c.shared }).eq("id", c.id));
    if (error) notify(plainError(error.message, "Couldn't save the comment"));
    onChanged();
  }
  async function add(doc: Doc, parent: string | null, shared = false) {
    // Not tried again after a lost answer: the comment could be there twice.
    const { error } = await sb.from("task_comments").insert({ workspace_id: ws.id, task_id: t.id, doc, parent_id: parent, shared });
    if (error) { notify(plainError(error.message, "Couldn't save the comment")); return false; }
    setAnswering(null);
    onChanged();
    return true;
  }
  async function change(c: Comment, doc: Doc) {
    const { error } = await withRetry(() => sb.from("task_comments").update({ doc }).eq("id", c.id));
    if (error) { notify(plainError(error.message, "Couldn't save the comment")); return false; }
    setEditing(null);
    onChanged();
    return true;
  }
  async function hide(c: Comment) {
    const { error } = await withRetry(() => sb.rpc("comment_hide", { p_id: c.id, p_on: !c.hidden_at }));
    notify(error ? plainError(error.message, "Couldn't save the comment") : c.hidden_at ? "Everyone sees this comment again" : "Only owners and admins see this comment now");
    onChanged();
  }
  const remove = (c: Comment) => deleteLater("Deleted comment", [c.id], async () => { const { error } = await sb.from("task_comments").delete().eq("id", c.id); if (error) throw new Error(error.message); }, onChanged);
  const picture = (f: File) => savePictureOf(sb, ws.id, t.id, f);
  const ids = new Set(comments.map((c) => c.id));
  const top = comments.filter((c) => !c.parent_id || !ids.has(c.parent_id));
  const one = (c: Comment, answers: Comment[] | null) => (
    <article key={c.id} ref={show(c.id)} className={`flex gap-2.5 rounded-lg ${c.id === linked ? "-mx-2 bg-signal-pale px-2 py-2" : ""}`}>
      {c.by_rule ? <span className="flex size-[22px] shrink-0 items-center justify-center text-faint"><Workflow size={15} /></span> : <Avatar label={c.by_name ?? nameIn(team, c.author_id)} size={22} />}
      <div className="min-w-0 flex-1">
        <div className="flex min-h-6 flex-wrap items-center gap-x-2 text-[12px]">
          <span className="font-medium wrap-anywhere">{nameOf(c)}</span>{c.by_rule ? <Badge>Automation</Badge> : c.by_name ? <Badge tone="sky">Client</Badge> : c.shared ? <Badge tone="sky">Visible to client</Badge> : null}{c.hidden_at ? <Badge tone="amber">Hidden</Badge> : null}
          <span className="text-faint">{timeAgo(c.created_at)}{c.edited_at ? ", edited" : ""}</span>
          <span className="ml-auto flex">
            {locked ? null : <IconButton label="Reply" className="size-6" onClick={() => setAnswering(c.parent_id && ids.has(c.parent_id) ? c.parent_id : c.id)}><Reply size={12} /></IconButton>}
            <IconButton label="Copy link to comment" className="size-6" onClick={() => void copyLink(`${window.location.origin}/tasks/${t.id}?comment=${c.id}`)}><LinkIcon size={12} /></IconButton>
            {c.author_id === me && !locked && !c.hidden_at && (open || c.shared) ? <IconButton label={c.shared ? "Hide from the client" : "Show to the client"} className="size-6" onClick={() => void show_(c)}><Eye size={12} className={c.shared ? "text-signal" : ""} /></IconButton> : null}
            {c.author_id === me && !locked ? <IconButton label="Edit comment" className="size-6" onClick={() => setEditing(c.id)}><Pencil size={12} /></IconButton> : null}
            {ws.role !== "member" && (!c.hidden_at || !comments.some((x) => x.id === c.parent_id && x.hidden_at)) ? <IconButton label={c.hidden_at ? "Show to everyone again" : "Hide comment"} className="size-6" onClick={() => void hide(c)}><EyeOff size={12} className={c.hidden_at ? "text-signal" : ""} /></IconButton> : null}
            {(c.author_id === me || ws.role !== "member") && !locked ? <IconButton label="Delete comment" align="end" className="size-6 hover:!text-danger" onClick={() => remove(c)}><Trash size={12} /></IconButton> : null}
          </span>
        </div>
        {editing === c.id ? (
          <Composer keep={`edit:${c.id}`} initial={c.doc ?? plainDoc(c.body)} people={people} ok="Save" onPicture={picture} onCancel={() => setEditing(null)} onSend={(d) => change(c, d)} />
        ) : c.doc ? <RichView doc={c.doc} team={team} /> : (
          // Written before comments had formatting.
          <p className="text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere">
            {mentionParts(c.body, team).map((p, i) => (p.who && c.mentions.includes(p.who) ? <span key={i} className="font-medium text-signal-ink">{p.text}</span> : <span key={i}>{p.text}</span>))}
          </p>
        )}
        <Reactions t={t} comment={c.id} all={reactions} team={team} onChanged={onChanged} />
        {answers?.length ? <div className="mt-3 space-y-3 border-l border-line pl-3">{answers.map((a) => one(a, null))}</div> : null}
        {answering === c.id ? <div className="mt-3"><Composer keep={`answer:${c.id}`} people={people} ok="Reply" onPicture={picture} client={open} emails={told} onCancel={() => setAnswering(null)} onSend={(d, s) => add(d, c.id, s)} /></div> : null}
      </div>
    </article>
  );
  return (
    <div className="space-y-4 pt-3">
      {top.map((c) => one(c, comments.filter((a) => a.parent_id === c.id)))}
      {locked ? null : <Composer key={t.id} keep={`${me}:${t.id}`} people={people} ok="Comment" client={open} emails={told} onPicture={picture} onSend={(d, s) => add(d, null, s)} />}
    </div>
  );
}

/** A comment being written. @ and a name picks a teammate, who hears about it. */
export function Composer({ keep, initial = null, people, ok, client = false, emails = [], onPicture, onSend, onCancel }: { /** What the draft is kept under. */ keep: string; initial?: Doc | null; people: Mate[]; ok: string; onPicture?: (f: File) => Promise<string>; /** The client can see this task, so the comment can be for them. */ client?: boolean; /** Who gets an answer that's visible to them by email. */ emails?: string[]; onSend: (doc: Doc, shared: boolean) => Promise<boolean>; onCancel?: () => void }) {
  const [start, setStart] = useState(() => ({ doc: drafts.has(keep) ? drafts.get(keep)! : initial, at: 0 }));
  const [doc, setDoc] = useState(start.doc);
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const empty = isBlank(doc);
  async function send() {
    if (empty || busy) return;
    setBusy(true);
    if (await onSend(doc!, client && shared)) { drafts.delete(keep); if (!onCancel) { setShared(false); setDoc(null); setStart({ doc: null, at: start.at + 1 }); } }
    setBusy(false);
  }
  return (
    <div>
      <div className="rounded-md bg-panel shadow-input focus-within:shadow-focus">
        <RichEditor
          doc={start.doc}
          at={start.at}
          label="Comment"
          placeholder="Write a comment. Type @ to mention a teammate."
          people={people}
          autoFocus={!!onCancel}
          readOnly={busy}
          className="min-h-14 px-2.5 py-2"
          onChange={(d) => { setDoc(d); drafts.set(keep, d); }}
          onSubmit={() => void send()}
          onPicture={onPicture}
        />
      </div>
      {!empty || onCancel ? (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          {client ? <label className="mr-auto flex items-center gap-2 text-[12px]"><Switch label="Visible to client" on={shared} onChange={setShared} /> <span className="min-w-0 wrap-anywhere">Visible to client{shared && emails.length ? `, and emailed to ${emails.length > 2 ? `${emails.length} people who commented` : emails.join(" and ")}` : ""}</span></label> : null}
          {onCancel ? <Button variant="ghost" onClick={() => { drafts.delete(keep); onCancel(); }}>Cancel</Button> : null}
          <Button busy={busy} disabled={empty} onClick={() => void send()}>{ok}</Button>
        </div>
      ) : null}
    </div>
  );
}

const SAID: Record<string, string> = {
  created: "created this task", title: "renamed this task", description: "changed the description", priority: "changed the priority", assignees: "changed the assignees", labels: "changed the labels", start_on: "changed the start date", due_at: "changed the due date", estimate: "changed the estimate", modules: "changed the modules",
  type: "changed the type", state: "changed the status", project: "moved this task", parent: "changed the parent task", relation: "changed the related tasks", archived: "archived this task", unarchived: "restored this task from the archive", restored: "restored this task from the trash",
};
/** What one line of the history says. */
export function said(e: Pick<Event, "field" | "was" | "now">): string {
  if (e.field === "project") return `moved this task to ${String(e.now)}`;
  if (e.field === "cycle" || e.field === "milestone") return e.now ? `moved this task to ${e.field === "milestone" ? "the milestone " : ""}${String(e.now)}` : `took this task out of ${String(e.was ?? `its ${e.field}`)}`;
  if (e.field === "release" || e.field === "goal") return e.now ? `added this task to the ${e.field} ${String(e.now)}` : `took this task out of the ${e.field} ${String(e.was ?? "")}`.trimEnd();
  if (e.field === "parent") return e.now ? "put this task under another one" : "took this task out from under its parent";
  if (e.field === "file" || e.field === "link") return `${e.now ? "added" : "deleted"} the ${e.field} ${String(e.now ?? e.was)}`;
  if (e.field === "time") return e.was == null ? `logged ${timeText(Number(e.now))}` : e.now == null ? `deleted ${timeText(Number(e.was))} of time` : e.was === e.now ? "changed the day of logged time" : `changed ${timeText(Number(e.was))} of time to ${timeText(Number(e.now))}`;
  if (e.field === "decision") return `${e.now ? "approved" : "declined"} this task in ${String(e.was)}`;
  if (e.field === "field") return `changed ${(e.now as { name: string } | null)?.name ?? (e.was as { name: string } | null)?.name ?? "a field"}`;
  if (e.field === "shared") return e.now ? "made this task visible to the client" : "hid this task from the client";
  if (e.field === "private") return e.now ? "made this task visible to some people only" : "made this task visible to the whole project";
  return SAID[e.field] ?? "changed this task";
}
const FROM_TO = ["title", "type", "priority", "assignees", "labels", "start_on", "due_at", "estimate", "state", "modules"];

export function Changes({ id, stamp, team, unit }: { id: string; stamp: string; team: Mate[]; unit?: Unit }) {
  const { sb, session } = useApp();
  const list = useLoad(async () => must(await sb.from("task_events").select("id, field, was, now, actor_id, by_rule, created_at").eq("task_id", id).order("id", { ascending: false }).limit(200)) as Event[], `task-events:${id}:${stamp}`);
  const say = (f: string, v: unknown): string => {
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "none";
    if (f === "assignees") return (v as string[]).map((a) => nameIn(team, a)).join(", ");
    if (f === "priority") return priorityOf(String(v)).label;
    if (f === "start_on" || f === "due_at") return day(String(v)) ?? "none";
    if (f === "estimate") return estimateText(Number(v), unit);
    return Array.isArray(v) ? v.join(", ") : String(v);
  };
  /** A field's value as it was kept with its name and kind, so it reads the same after the field is gone. */
  const own = (v: unknown): string => {
    const f = v as { kind: string; value: unknown } | null;
    if (f?.value == null) return "none";
    return f.kind === "people" ? (f.value as string[]).map((a) => nameIn(team, a)).join(", ") : f.kind === "date" ? (day(String(f.value)) ?? "none") : f.kind === "yes" ? "yes" : Array.isArray(f.value) ? f.value.join(", ") : String(f.value);
  };
  if (list.error) return <div className="pt-3"><ErrorNote message={list.error} /></div>;
  if (!list.data) return <div className="pt-3"><Loading /></div>;
  return (
    <ul className="space-y-3 pt-3 text-[13px]">
      {list.data.map((e) => (
        <li key={e.id}>
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="min-w-0 wrap-anywhere">{e.actor_id ? <><span className="font-medium">{e.actor_id === session.user.id ? "You" : nameIn(team, e.actor_id)}</span> <span className="text-muted">{said(e)}</span></> : e.by_rule ? <><span className="font-medium">{e.by_rule}</span> <span className="text-muted">{said(e)}</span></> : <span className="text-muted">{said(e).replace(/^./, (c) => c.toUpperCase())}</span>}</span>
            <span className="ml-auto text-[12px] text-faint">{timeAgo(e.created_at)}</span>
          </span>
          {e.field === "field" ? <span className="block text-[12px] text-muted wrap-anywhere">From {own(e.was)} to {own(e.now)}</span> : null}
          {FROM_TO.includes(e.field) ? <span className="block text-[12px] text-muted wrap-anywhere">From {say(e.field, e.was)} to {say(e.field, e.now)}</span> : null}
        </li>
      ))}
    </ul>
  );
}
