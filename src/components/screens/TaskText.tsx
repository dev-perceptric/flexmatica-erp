"use client";

import { useEffect, useRef, useState } from "react";
import { keepPicture, RichEditor, RichView } from "../rich";
import { Modal } from "../Overlay";
import { Avatar, Button, Empty, ErrorNote, Loading, must, Notice, timeAgo, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import type { Mate } from "@/lib/projects";
import { smallJpeg } from "@/lib/picture";
import { plainError, withRetry } from "@/lib/retry";
import type { Doc } from "@/lib/rich";
import type { Open } from "./TaskSheet";
import { nameIn } from "./taskBits";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Saves a picture that goes in a task's text, and gives back its id. */
export async function savePictureOf(sb: SupabaseClient, wsId: string, task: string, f: File, made?: { id: string; data: string }): Promise<string> {
  const id = made?.id ?? crypto.randomUUID();
  const data = made?.data ?? (await smallJpeg(f));
  // The id is ours, so a second try after a lost answer can't add it twice.
  const { error } = await withRetry(() => sb.from("task_files").upsert({ id, workspace_id: wsId, task_id: task, name: f.name.slice(-200) || "Picture", data, inline: true }, { onConflict: "id", ignoreDuplicates: true }));
  if (error) throw new Error(plainError(error.message, "Couldn't add the picture"));
  keepPicture(id, data);
  return id;
}

/** What someone wrote and couldn't be saved because the text had changed, kept until they open the task again and choose. */
const unsaved = new Map<string, Doc | null>();

/**
 * The description, written where it's read. It saves a moment after the typing stops, when it's left and when the task closes.
 * It never saves over a newer one: then it asks which to keep.
 */
export function Description({ t, people, onSaved }: { t: Open; people: Mate[]; onSaved: () => void }) {
  const { sb, ws } = useApp();
  // What the editor starts from. `at` changes only when someone else's text comes in.
  const [left] = useState(() => (unsaved.has(t.id) ? { doc: unsaved.get(t.id)! } : null));
  const [shown, setShown] = useState({ doc: left ? left.doc : t.doc, text: left ? "" : t.description, at: t.doc_rev });
  const [rev, setRev] = useState(t.doc_rev);
  const [state, setState] = useState<"saved" | "typing" | "saving" | "failed" | "clash">(left ? "clash" : "saved");
  if (state === "saved" && t.doc_rev > rev) {
    setRev(t.doc_rev);
    setShown({ doc: t.doc, text: t.description, at: t.doc_rev });
  }
  const work = useRef<{ next: Doc | null; dirty: boolean; busy: boolean; rev: number; stop: boolean; timer?: ReturnType<typeof setTimeout> }>({ next: left?.doc ?? null, dirty: !!left, busy: false, rev: t.doc_rev, stop: !!left });
  const gone = useRef(false);
  useEffect(() => { if (!work.current.dirty && !work.current.busy) work.current.rev = rev; }, [rev]);
  const put = useRef(async () => {});
  const keep = useRef(() => {});
  useEffect(() => {
    keep.current = () => {
      unsaved.set(t.id, work.current.next);
      notify("Your description isn't saved yet. Open the task again to choose which one to keep");
    };
  });
  useEffect(() => {
    put.current = async () => {
      const w = work.current;
      clearTimeout(w.timer);
      if (!w.dirty || w.busy || w.stop) return;
      w.busy = true;
      w.dirty = false;
      setState("saving");
      const { data, error } = await sb.rpc("task_write", { p_task: t.id, p_rev: w.rev, p_doc: w.next });
      w.busy = false;
      if (error) {
        w.dirty = true;
        if (/Someone else changed/.test(error.message)) { w.stop = true; if (gone.current) keep.current(); return setState("clash"); }
        setState("failed");
        return notify(plainError(error.message, "Couldn't save the description"), { label: "Retry", run: () => void put.current() });
      }
      w.rev = data as number;
      setRev(w.rev);
      onSaved();
      if (w.dirty) void put.current();
      else setState("saved");
    };
  });
  useEffect(() => {
    const w = work.current;
    gone.current = false;
    const leave = (e: BeforeUnloadEvent) => { if (w.dirty || w.busy) { void put.current(); e.preventDefault(); } };
    window.addEventListener("beforeunload", leave);
    return () => { window.removeEventListener("beforeunload", leave); gone.current = true; if (w.stop && w.dirty) keep.current(); else void put.current(); };
  }, []);
  async function settle(mine: boolean) {
    const { data, error } = await withRetry(() => sb.from("tasks").select("doc, description, doc_rev").eq("id", t.id).single());
    if (error || !data) return notify(plainError(error?.message ?? "", "Couldn't load the other text"));
    const w = work.current;
    const now = data as { doc: Doc | null; description: string; doc_rev: number };
    w.rev = now.doc_rev;
    w.stop = false;
    unsaved.delete(t.id);
    if (mine) return void put.current();
    w.dirty = false;
    setRev(now.doc_rev);
    setShown({ doc: now.doc, text: now.description, at: now.doc_rev });
    setState("saved");
  }
  if (t.archived_at) return t.description || t.doc ? <div className="px-2 py-1"><RichView doc={t.doc} text={t.description} team={people} /></div> : null;
  return (
    <div>
      {state === "clash" ? (
        <div className="mb-2 rounded-lg border border-line bg-canvas p-3 text-[13px]">
          <p>Someone else changed this description while you were writing. Every version stays in the version history.</p>
          <div className="mt-2 flex flex-wrap gap-2"><Button onClick={() => void settle(true)}>Keep mine</Button><Button variant="ghost" onClick={() => void settle(false)}>Use theirs</Button></div>
        </div>
      ) : null}
      <RichEditor
        doc={shown.doc}
        text={shown.text}
        at={shown.at}
        label="Description"
        placeholder="Add a description. Type / for headings, lists and more."
        people={people}
        className="min-h-16 rounded-md px-2 py-1"
        onChange={(d) => { const w = work.current; w.next = d; w.dirty = true; if (state === "saved") setState("typing"); clearTimeout(w.timer); w.timer = setTimeout(() => void put.current(), 1500); }}
        onBlur={() => void put.current()}
        onSubmit={() => void put.current()}
        onPicture={(f) => savePictureOf(sb, ws.id, t.id, f)}
      />
      <p role="status" className="h-4 px-2 text-[11px] text-faint">{state === "typing" || state === "saving" ? "Saving…" : state === "failed" ? "Not saved" : ""}</p>
    </div>
  );
}

type Version = { id: number; author_id: string | null; doc: Doc | null; description: string; saved_at: string };
/** Earlier descriptions, the newest first. Any of them can come back. */
export function Versions({ t, team, onClose, onRestored }: { t: Open; team: Mate[]; onClose: () => void; onRestored: () => void }) {
  const { sb, session } = useApp();
  const list = useLoad(async () => must(await sb.from("task_versions").select("id, author_id, doc, description, saved_at").eq("task_id", t.id).order("id", { ascending: false })) as Version[], `versions:${t.id}:${t.doc_rev}`);
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const v = list.data?.find((x) => x.id === picked) ?? list.data?.[0];
  const now = v === list.data?.[0];
  async function restore() {
    setBusy(true);
    const { error } = await sb.rpc("task_write", { p_task: t.id, p_rev: t.doc_rev, p_doc: v!.doc, ...(v!.doc ? {} : { p_text: v!.description }) });
    setBusy(false);
    if (error) { onRestored(); return notify(plainError(error.message, "Couldn't restore it")); }
    notify("Description restored");
    onRestored();
    onClose();
  }
  return (
    <Modal title="Version history" wide onClose={onClose} footer={v && !now && !t.archived_at ? <Button busy={busy} onClick={() => void restore()}>Restore this version</Button> : undefined}>
      {list.error ? <ErrorNote message={list.error} /> : !list.data ? <Loading /> : !v ? <Empty figure="format" title="No versions yet">Each saved change to the description appears here.</Empty> : (
        <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <ul className="max-h-[50vh] space-y-px overflow-y-auto" aria-label="Versions">
            {list.data.map((x, i) => (
              <li key={x.id}>
                <button type="button" aria-pressed={x === v} onClick={() => setPicked(x.id)} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover ${x === v ? "bg-pressed" : ""}`}>
                  <Avatar label={nameIn(team, x.author_id)} size={18} />
                  <span className="min-w-0"><span className="block wrap-anywhere">{x.author_id === session.user.id ? "You" : nameIn(team, x.author_id)}</span><span className="block text-[12px] text-muted">{i ? timeAgo(x.saved_at) : "Current"}</span></span>
                </button>
              </li>
            ))}
          </ul>
          <div className="max-h-[50vh] min-h-32 overflow-y-auto rounded-lg border border-line-light p-3">{v.description || v.doc ? <RichView key={v.id} doc={v.doc} text={v.description} team={team} /> : <Notice message="The description was empty." />}</div>
        </div>
      )}
    </Modal>
  );
}
