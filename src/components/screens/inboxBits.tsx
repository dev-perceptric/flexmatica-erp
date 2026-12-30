"use client";

import { useEffect } from "react";
import { useDb } from "../Db";
import { Modal } from "../Overlay";
import { Select } from "../Select";
import { Button, ErrorNote, Loading, Switch, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { plainError, withRetry } from "@/lib/retry";

/** Something in the Inbox was read or put away here, so the count in the menu is counted again. */
export const inboxChanged = () => window.dispatchEvent(new Event("app:inbox"));

/** How much in the Inbox is new. Counted again every minute, and when someone comes back to the tab. */
export function useUnread(wsId: string | undefined, me: string | undefined): number {
  const sb = useDb();
  const n = useLoad(async () => {
    if (!wsId || !me) return 0;
    const now = new Date().toISOString();
    const { count, error } = await sb.from("notices").select("id, tasks!inner(id)", { count: "exact", head: true }).eq("workspace_id", wsId).eq("user_id", me).is("read_at", null).is("archived_at", null).or(`snoozed_until.is.null,snoozed_until.lte.${now}`);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }, `unread:${wsId}:${me}`);
  const { reload } = n;
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") reload(); };
    const every = setInterval(look, 60_000);
    window.addEventListener("app:inbox", look);
    window.addEventListener("focus", look);
    return () => { clearInterval(every); window.removeEventListener("app:inbox", look); window.removeEventListener("focus", look); };
  }, [reload]);
  return n.data ?? 0;
}

type Prefs = { assigned: boolean; mentioned: boolean; comments: boolean; states: boolean; changes: boolean; due: boolean; due_days: number };
const START: Prefs = { assigned: true, mentioned: true, comments: false, states: false, changes: false, due: true, due_days: 1 };
const LINES: { key: Exclude<keyof Prefs, "due_days">; label: string; sub: string }[] = [
  { key: "assigned", label: "Tasks assigned to you", sub: "Several within five minutes arrive as one email" },
  { key: "mentioned", label: "Mentions", sub: "When a teammate writes @ and your name" },
  { key: "due", label: "Due dates", sub: "One email in the morning, with everything that's coming up" },
  { key: "comments", label: "Comments", sub: "On tasks you follow" },
  { key: "states", label: "Status changes", sub: "On tasks you follow" },
  { key: "changes", label: "Other changes", sub: "Dates, priority, labels and more, on tasks you follow" },
];
/** What reaches whoever is signed in by email, and when they're reminded of a due date. */
export function TaskNews({ onClose }: { onClose: () => void }) {
  const { sb, ws, session } = useApp();
  const rec = useLoad(async () => {
    const { data, error } = await sb.from("task_mail").select("assigned, mentioned, comments, states, changes, due, due_days").eq("workspace_id", ws.id).eq("user_id", session.user.id).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as Prefs | null) ?? START;
  }, `task-mail:${ws.id}`);
  async function put(next: Prefs) {
    rec.set(next);
    const { error } = await withRetry(() => sb.from("task_mail").upsert({ workspace_id: ws.id, user_id: session.user.id, ...next }, { onConflict: "workspace_id,user_id" }));
    if (error) { notify(plainError(error.message, "Couldn't save")); rec.reload(); }
  }
  const p = rec.data;
  return (
    <Modal title="Task notifications" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      {rec.error ? <ErrorNote message={rec.error} /> : !p ? <Loading /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="font-medium">Remind you of a due date</span>
            <Select className="!w-44" ariaLabel="Remind you of a due date" value={String(p.due_days)} onChange={(v) => void put({ ...p, due_days: Number(v) })} options={[{ value: "-1", label: "Never" }, { value: "0", label: "That morning" }, { value: "1", label: "1 day before" }, { value: "2", label: "2 days before" }, { value: "3", label: "3 days before" }, { value: "7", label: "1 week before" }]} />
          </div>
          <p className="border-t border-line-light pt-3 text-[12px] text-muted">Everything reaches your Inbox. Choose what you also get by email.</p>
          {LINES.map((l) => (
            <div key={l.key} className="flex items-start gap-3">
              <Switch label={l.label} on={p[l.key]} disabled={l.key === "due" && p.due_days < 0} onChange={(on) => void put({ ...p, [l.key]: on })} />
              <span className="min-w-0 text-[13px]"><span className="block font-medium">{l.label}</span><span className="block text-[12px] text-muted">{l.sub}</span></span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
