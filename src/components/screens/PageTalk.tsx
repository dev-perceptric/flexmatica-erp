"use client";

import { useRef, useState } from "react";
import { Check, LinkIcon, MessageCircle, Pencil, Reply, Trash, Undo } from "../Icons";
import { RichView } from "../rich/View";
import { Avatar, Badge, Button, Empty, ErrorNote, IconButton, Loading, timeAgo, useApp } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import type { Mate } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { plainDoc, type Doc } from "@/lib/rich";
import { copyLink } from "./quoteBits";
import { nameIn } from "./taskBits";
import { Composer } from "./TaskTalk";

// What people say about a page: about the whole of it, or about some words in it.

export type PageComment = { id: string; parent_id: string | null; author_id: string | null; doc: Doc | null; body: string; quote: string; settled_at: string | null; settled_by: string | null; created_at: string; edited_at: string | null };
export type Draft = { id: string; quote: string };

export function PageTalk({ page, manages, comments, error, draft, linked, team, people, onSent, onDrop, onFind, onChanged }: {
  page: string; /** Whoever manages the page can delete any comment. */ manages: boolean; comments: PageComment[] | null; error: string;
  /** The words someone picked to write about. */
  draft: Draft | null; /** The one a link or a click points at. */ linked: string | null; team: Mate[]; people: Mate[];
  onSent: (d: Draft) => void; onDrop: () => void; onFind: (id: string) => void; onChanged: () => void;
}) {
  const { sb, ws, session } = useApp();
  const hidden = useHidden();
  const [editing, setEditing] = useState<string | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  const [old, setOld] = useState(false);
  const seen = useRef<string | null>(null);
  const me = session.user.id;
  const show = (id: string) => (el: HTMLElement | null) => { if (el && id === linked && seen.current !== id) { seen.current = id; requestAnimationFrame(() => el.scrollIntoView({ block: "center" })); } };
  const failed = (e: { message: string } | null, what = "Couldn't save the comment") => { if (e) notify(plainError(e.message, what)); return !e; };
  async function add(doc: Doc, parent: string | null, d: Draft | null) {
    // Under its own id, so a second try after a lost answer can't add it twice.
    const id = d?.id ?? crypto.randomUUID();
    const { error: e } = await withRetry(() => sb.from("page_comments").upsert({ id, workspace_id: ws.id, page_id: page, doc, parent_id: parent, quote: d?.quote ?? "" }, { onConflict: "id", ignoreDuplicates: true }));
    if (!failed(e)) return false;
    if (d) onSent(d);
    setAnswering(null);
    onChanged();
    return true;
  }
  async function change(c: PageComment, doc: Doc) {
    const { error: e } = await withRetry(() => sb.from("page_comments").update({ doc }).eq("id", c.id));
    if (!failed(e)) return false;
    setEditing(null);
    onChanged();
    return true;
  }
  const settle = async (c: PageComment, on: boolean) => { const { error: e } = await withRetry(() => sb.rpc("page_comment_settle", { p_id: c.id, p_on: on })); failed(e, "Couldn't save"); onChanged(); };
  const remove = (c: PageComment) => deleteLater("Deleted comment", [c.id], async () => { const { data, error: e } = await sb.from("page_comments").delete().eq("id", c.id).select("id"); if (e) throw new Error(e.message); if (!data?.length && (await sb.from("page_comments").select("id").eq("id", c.id)).data?.length) throw new Error("Only its author or the page's owner can delete this comment"); }, onChanged);
  const all = comments?.filter((c) => !hidden.has(c.id)) ?? [];
  const ids = new Set(all.map((c) => c.id));
  const top = all.filter((c) => !c.parent_id || !ids.has(c.parent_id));
  const asked = all.find((c) => c.id === linked), askedTop = asked?.parent_id ?? asked?.id;
  const shown = top.filter((c) => !c.settled_at || old || c.id === askedTop), settled = top.filter((c) => c.settled_at).length;
  const one = (c: PageComment, answers: PageComment[] | null) => (
    <article key={c.id} ref={show(c.id)} className={`rounded-lg ${c.id === linked ? "-mx-2 bg-signal-pale p-2" : ""}`}>
      <div className="flex min-h-6 flex-wrap items-center gap-x-2 text-[12px]">
        <Avatar label={nameIn(team, c.author_id)} size={20} />
        <span className="font-medium wrap-anywhere">{c.author_id === me ? "You" : nameIn(team, c.author_id)}</span>
        <span className="text-faint">{timeAgo(c.created_at)}{c.edited_at ? ", edited" : ""}</span>
        {c.settled_at ? <Badge tone="green">Resolved</Badge> : null}
        <span className="ml-auto flex">
          {answers ? <IconButton label={c.settled_at ? "Open again" : "Resolve"} className="size-6" onClick={() => void settle(c, !c.settled_at)}>{c.settled_at ? <Undo size={12} /> : <Check size={13} />}</IconButton> : null}
          {answers ? <IconButton label="Reply" className="size-6" onClick={() => setAnswering(c.id)}><Reply size={12} /></IconButton> : null}
          <IconButton label="Copy link to comment" className="size-6" onClick={() => void copyLink(`${window.location.origin}/wiki/${page}?comment=${c.id}`)}><LinkIcon size={12} /></IconButton>
          {c.author_id === me ? <IconButton label="Edit comment" className="size-6" onClick={() => setEditing(c.id)}><Pencil size={12} /></IconButton> : null}
          {c.author_id === me || manages ? <IconButton label="Delete comment" align="end" className="size-6 hover:!text-danger" onClick={() => remove(c)}><Trash size={12} /></IconButton> : null}
        </span>
      </div>
      <div className="mt-1 pl-7">
        {c.quote ? <button type="button" onClick={() => onFind(c.id)} title="Show in the page" className="mb-1.5 line-clamp-3 border-l-2 border-warning pl-2 text-left text-[12px] text-muted wrap-anywhere hover:text-ink">{c.quote}</button> : null}
        {editing === c.id ? <Composer keep={`edit:${c.id}`} initial={c.doc ?? plainDoc(c.body)} people={people} ok="Save" onCancel={() => setEditing(null)} onSend={(d) => change(c, d)} /> : <RichView doc={c.doc} text={c.body} team={team} />}
        {answers?.length ? <div className="mt-3 space-y-3 border-l border-line pl-3">{answers.map((a) => one(a, null))}</div> : null}
        {answering === c.id ? <div className="mt-3"><Composer keep={`answer:${c.id}`} people={people} ok="Reply" onCancel={() => setAnswering(null)} onSend={(d) => add(d, c.id, null)} /></div> : null}
      </div>
    </article>
  );
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
      {error ? <ErrorNote message={error} /> : null}
      {draft ? (
        <div>
          <p className="mb-2 line-clamp-3 border-l-2 border-warning pl-2 text-[12px] text-muted wrap-anywhere">{draft.quote}</p>
          <Composer key={draft.id} keep={`page:${draft.id}`} people={people} ok="Comment" onCancel={onDrop} onSend={(d) => add(d, null, draft)} />
        </div>
      ) : null}
      {!comments ? (error ? null : <Loading />) : !shown.length && !draft ? <Empty compact figure="format" title={settled ? "All comments are resolved" : "No comments yet"}>Pick some words in the page to write about them, or start here.</Empty> : shown.map((c) => one(c, all.filter((a) => a.parent_id === c.id)))}
      {settled ? <Button variant="ghost" onClick={() => setOld(!old)}><MessageCircle size={13} /> {old ? "Hide resolved" : `Show ${settled} resolved`}</Button> : null}
      {draft ? null : <Composer keep={`page:${page}`} people={people} ok="Comment" onSend={(d) => add(d, null, null)} />}
    </div>
  );
}
