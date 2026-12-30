"use client";

import { useEffect, useRef, useState } from "react";
import { placeCard } from "@/lib/boardOrder";
import type { Tone } from "@/lib/projects";
import type { Doc } from "@/lib/rich";
import { plainError, withRetry } from "@/lib/retry";
import { Grip, Plus, SearchIcon, StickyNote, Trash, X } from "./Icons";
import { Sheet } from "./Overlay";
import { onOpenNotes } from "./Reach";
import { RichEditor, RichView } from "./rich";
import { Button, Empty, ErrorNote, hue, IconButton, Loading, must, useApp, useLoad } from "./ui";
import { deleteLater, notify, useHidden } from "./Undo";
import { useMoves } from "./useMoves";

// Quick notes over any page. They're private: nobody else sees them, owners and admins included.

type Note = { id: string; doc: Doc | null; body: string; color: Tone; position: number; updated_at: string };
const COLORS: Tone[] = ["yellow", "amber", "red", "pink", "violet", "sky", "turquoise", "green", "gray"];
const NOBODY: never[] = [];

export function Notes() {
  const [open, setOpen] = useState(false);
  useEffect(() => onOpenNotes(() => setOpen(true)), []);
  return (
    <Sheet open={open} over onClose={() => setOpen(false)} label="Notes">
      <Panel onClose={() => setOpen(false)} />
    </Sheet>
  );
}

function Panel({ onClose }: { onClose: () => void }) {
  const { sb, ws } = useApp();
  const hidden = useHidden();
  const key = `${ws.id}:stickies`;
  const list = useLoad(async () => must(await sb.from("stickies").select("id, doc, body, color, position, updated_at").eq("workspace_id", ws.id).order("position").order("id")) as Note[], key, `scr:${key}`);
  const [q, setQ] = useState("");
  const [writing, setWriting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lines = useRef(new Map<string, { busy: boolean; next: Partial<Pick<Note, "doc" | "color" | "position">> }>());
  const all = list.data?.filter((n) => !hidden.has(n.id)) ?? null;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = all?.filter((n) => words.every((w) => n.body.toLowerCase().includes(w))) ?? [];
  const patch = (id: string, more: Partial<Note>) => list.set((r) => r?.map((n) => (n.id === id ? { ...n, ...more } : n)) ?? r);
  async function save(id: string, more: Partial<Pick<Note, "doc" | "color" | "position">>) {
    patch(id, more);
    // One save at a time for each note, always with the newest of everything, so an older text never lands last.
    const line = lines.current.get(id) ?? { busy: false, next: {} };
    lines.current.set(id, line);
    line.next = { ...line.next, ...more };
    if (line.busy) return;
    line.busy = true;
    while (Object.keys(line.next).length) {
      const now = line.next;
      line.next = {};
      const { data, error } = await withRetry(() => sb.from("stickies").update(now).eq("id", id).select("body").maybeSingle());
      if (error) {
        line.next = { ...now, ...line.next };
        line.busy = false;
        return notify(plainError(error.message, "Couldn't save the note"), { label: "Retry", run: () => void save(id, {}) });
      }
      if (data) patch(id, { body: (data as { body: string }).body });
    }
    line.busy = false;
  }
  async function add() {
    if (busy) return;
    setBusy(true);
    setQ("");
    const { data, error } = await sb.from("stickies").insert({ workspace_id: ws.id, color: all?.[0]?.color ?? "yellow", position: (all?.[0]?.position ?? 0) - 1024 }).select("id, doc, body, color, position, updated_at").single();
    setBusy(false);
    if (error) return notify(plainError(error.message, "Couldn't add a note"));
    list.set((r) => [data as Note, ...(r ?? [])]);
    setWriting((data as Note).id);
  }
  const moves = useMoves<Note>({
    cells: [rows], cols: 1, within: !words.length, across: () => false, nameOf: (n) => n.body.slice(0, 40) || "Empty note", cellName: () => "Notes", onOpen: () => {},
    onDrop: (n, _from, to, others) => {
      const saves = placeCard(others, n.id, to.index);
      const at = new Map(saves.map((s) => [s.id, s.position]));
      list.set((r) => r?.map((x) => ({ ...x, position: at.get(x.id) ?? x.position })).sort((a, b) => a.position - b.position) ?? r);
      for (const s of saves) void save(s.id, { position: s.position });
    },
  });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
        <StickyNote size={15} className="mx-1 shrink-0 text-muted" />
        <h2 className="min-w-0 flex-1 text-[13px] font-medium">Notes</h2>
        <Button busy={busy} onClick={() => void add()}><Plus size={14} /> New note</Button>
        <IconButton label="Close" align="end" onClick={onClose}><X size={15} /></IconButton>
      </div>
      {all && all.length > 3 ? (
        <label className="flex h-10 shrink-0 items-center gap-2 border-b border-line-light px-4 text-muted">
          <SearchIcon size={14} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search notes" className="h-9 min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint" />
        </label>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {list.error ? <ErrorNote message={list.error} /> : !all ? <Loading /> : !all.length ? (
          <Empty figure="format" title="No notes yet">Jot down anything you don&apos;t want to forget. Only you can see your notes.</Empty>
        ) : !rows.length ? <p className="py-10 text-center text-[13px] text-muted">No matches</p> : (
          <ul ref={moves.cell(0)} className="space-y-2.5">
            {moves.items(0).map((it) => {
              if ("gap" in it) return <li key="gap" aria-hidden className="h-16 rounded-lg bg-signal-pale shadow-picked" />;
              const { ref, ...grip } = moves.card(it.row, it.key, it.at, it.lifted);
              return (
                <li key={it.row.id} ref={ref as React.Ref<HTMLLIElement>} className={it.lifted ? "shadow-pop" : ""}>
                  <OneNote n={it.row} grip={words.length ? null : grip} writing={writing === it.row.id} onWrite={(on) => setWriting(on ? it.row.id : null)} onSave={(more) => save(it.row.id, more)} onDelete={() => deleteLater("Deleted note", [it.row.id], async () => { const { error } = await sb.from("stickies").delete().eq("id", it.row.id); if (error) throw new Error(error.message); }, list.reload)} />
                </li>
              );
            })}
          </ul>
        )}
        {moves.ghost((n) => <p className="w-64 rounded-lg p-3 text-[13px] wrap-anywhere" style={{ backgroundColor: `var(--${hue(n.color)}-3)` }}>{n.body.slice(0, 120) || "Empty note"}</p>)}
        {moves.say}
      </div>
    </div>
  );
}

function OneNote({ n, grip, writing, onWrite, onSave, onDelete }: { n: Note; grip: React.ButtonHTMLAttributes<HTMLButtonElement> | null; writing: boolean; onWrite: (on: boolean) => void; onSave: (more: Partial<Pick<Note, "doc" | "color">>) => Promise<void>; onDelete: () => void }) {
  const [colors, setColors] = useState(false);
  // The editor keeps its own text while it's written in. What was saved comes back in only when it opens again.
  const [first, setFirst] = useState(n.doc);
  const wait = useRef<{ timer?: ReturnType<typeof setTimeout>; doc: Doc | null; dirty: boolean }>({ doc: null, dirty: false });
  const put = () => { const w = wait.current; clearTimeout(w.timer); if (w.dirty) { w.dirty = false; void onSave({ doc: w.doc }); } };
  const last = useRef(put);
  useEffect(() => { last.current = put; });
  // Closing the panel saves what was typed a moment ago.
  useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") last.current(); };
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); last.current(); };
  }, []);
  const c = hue(n.color);
  return (
    <div className="group/note rounded-lg border" style={{ backgroundColor: `var(--${c}-3)`, borderColor: `color-mix(in oklab, var(--${c}-9) 30%, transparent)` }}>
      <div className="flex min-h-8 items-center gap-1 px-1.5 pt-1">
        {grip ? <button {...grip} type="button" aria-label="Move note" className="flex size-6 cursor-grab touch-none items-center justify-center rounded text-muted outline-none hover:bg-hover focus-visible:shadow-focus"><Grip size={13} /></button> : null}
        <button type="button" aria-label="Color" aria-expanded={colors} onClick={() => setColors(!colors)} className="flex size-6 items-center justify-center rounded outline-none hover:bg-hover focus-visible:shadow-focus"><span className="size-3 rounded-full" style={{ backgroundColor: `var(--${c}-9)` }} /></button>
        {colors ? COLORS.filter((x) => x !== n.color).map((x) => <button key={x} type="button" aria-label={x === "amber" ? "orange" : x === "sky" ? "blue" : x === "violet" ? "purple" : x} onClick={() => { setColors(false); void onSave({ color: x }); }} className="flex size-6 items-center justify-center rounded outline-none hover:bg-hover focus-visible:shadow-focus"><span className="size-3 rounded-full" style={{ backgroundColor: `var(--${hue(x)}-9)` }} /></button>) : null}
        <span className="flex-1" />
        <IconButton label="Delete note" align="end" className="size-6" onClick={onDelete}><Trash size={13} /></IconButton>
      </div>
      {writing ? (
        <div onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) put(); }}>
          <RichEditor doc={first} label="Note" placeholder="Write something" people={NOBODY} autoFocus className="min-h-16 px-3 pb-3 text-[13px]" onChange={(doc) => { const w = wait.current; w.doc = doc; w.dirty = true; clearTimeout(w.timer); w.timer = setTimeout(() => last.current(), 1000); }} onBlur={put} onSubmit={() => { put(); onWrite(false); }} />
        </div>
      ) : (
        <button type="button" onClick={() => { setFirst(n.doc); onWrite(true); }} aria-label={`Edit note: ${n.body.slice(0, 60) || "empty"}`} className="block min-h-10 w-full rounded-b-lg px-3 pb-3 text-left text-[13px] outline-none focus-visible:shadow-focus">
          {n.body.trim() ? <RichView doc={n.doc} team={NOBODY} /> : <span className="text-muted">Write something</span>}
        </button>
      )}
    </div>
  );
}
