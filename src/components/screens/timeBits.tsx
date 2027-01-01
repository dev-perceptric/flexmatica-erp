"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allRows } from "../Records";
import { AlignLeft, Calendar, Clock, MoreHorizontal, Pause, Pencil, Play, Plus, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { Avatar, Button, ErrorNote, Field, IconButton, Input, Loading, must, Switch, TextArea, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { fmtDay } from "@/lib/format";
import { nameFromEmail } from "@/lib/names";
import type { Mate } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { clock, ENTRY, readTime, timeProblem, timeText, typed, type Entry, type Timer } from "@/lib/time";
import { useToday } from "./planBits";
import { saveError } from "./shared";

// Logged time and the timer: the parts shown in the sidebar, on a task and in the lists.

/** Time was logged or the timer changed here, so everything that shows it looks again. */
export const timeChanged = () => window.dispatchEvent(new Event("app:time"));
export function useTimeChanges(reload: () => void) {
  useEffect(() => {
    window.addEventListener("app:time", reload);
    return () => window.removeEventListener("app:time", reload);
  }, [reload]);
}

type Shown = Timer & { /** When this page heard of it. */ at: number };
/** The timer of whoever is signed in. Another tab or computer may have changed it, so coming back looks again. */
export function useTimer() {
  const { sb, ws } = useApp();
  const now = useLoad(async (): Promise<Shown | null> => { const t = must(await sb.rpc("timer_now", { p_ws: ws.id })) as Timer | null; return t ? { ...t, at: Date.now() } : null; }, `timer:${ws.id}`, `scr:timer:${ws.id}`);
  const { reload } = now;
  useTimeChanges(reload);
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") reload(); };
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [reload]);
  // A timer that ran on for 8 hours or more is looked at first. Then the next one starts.
  const [check, setCheck] = useState<{ t: Shown; next: string } | null>(null);
  const tell = (message: string) => notify(plainError(message, "Couldn't change the timer"));
  async function start(task: string) {
    const was = now.data;
    const { data, error } = await withRetry(() => sb.rpc("timer_start", { p_task: task }));
    const t = error?.hint === "check_timer" ? ((await withRetry(() => sb.rpc("timer_now", { p_ws: ws.id }))).data as Timer | null) : null;
    if (t) setCheck({ t: { ...t, at: Date.now() }, next: task });
    else if (error) tell(error.message);
    timeChanged();
    if (data) notify(`${timeText(data as number)} logged on ${was?.title ?? "the last task"}`);
  }
  return {
    timer: now.data,
    start,
    pause: async (task: string) => { const { error } = await withRetry(() => sb.rpc("timer_pause", { p_ws: ws.id, p_task: task })); if (error) tell(error.message); timeChanged(); },
    /** Shown by whatever can start a timer. */
    window: check ? <StopTimer t={check.t} next onClose={(stopped) => { setCheck(null); if (stopped) void start(check.next); }} /> : null,
  };
}
const seconds = (t: Shown, now: number) => t.seconds + (t.running ? Math.max(0, (now - t.at) / 1000) : 0);
function Ticking({ t }: { t: Shown }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!t.running) return;
    const every = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(every);
  }, [t.running, t.at]);
  return <span className="tabular-nums">{clock(seconds(t, Math.max(now, t.at)))}</span>;
}

/** The running timer, on every page. */
export function TimerPill({ narrow = false }: { narrow?: boolean }) {
  const { timer: t, start, pause, window: check } = useTimer();
  const [stopping, setStopping] = useState<Shown | null>(null);
  const dialog = stopping ? <StopTimer t={stopping} onClose={() => setStopping(null)} /> : check;
  if (!t) return dialog;
  return (
    <>
      <div role="group" aria-label="Timer" className={`flex min-w-0 items-center gap-1 rounded-md bg-panel shadow-chip ${narrow ? "pl-2" : "mt-2 px-2 py-1"}`}>
        {narrow ? null : (
          <Link href={`/tasks/${t.task_id}`} className="min-w-0 flex-1 text-[12px] hover:underline" title={t.title}>
            <span className="block truncate font-medium">{t.title}</span>
            <span className={t.running ? "text-signal" : "text-muted"}><Ticking t={t} />{t.running ? "" : " paused"}</span>
          </Link>
        )}
        {narrow ? <Link href={`/tasks/${t.task_id}`} aria-label={`Timer on ${t.title}`} className={`text-[12px] ${t.running ? "text-signal" : "text-muted"}`}><Ticking t={t} /></Link> : null}
        <IconButton label={t.running ? "Pause timer" : "Resume timer"} align="end" className="size-7" onClick={() => void (t.running ? pause(t.task_id) : start(t.task_id))}>{t.running ? <Pause size={14} /> : <Play size={14} />}</IconButton>
        <IconButton label="Stop timer" align="end" className="size-7" onClick={() => setStopping(t)}><span aria-hidden className="size-2.5 rounded-[2px] bg-danger" /></IconButton>
      </div>
      {dialog}
    </>
  );
}

/** Asks how long it was, with the counted time filled in, then logs it. The timer goes on until then. `t` is the timer as it was when Stop was pressed. */
export function StopTimer({ t, next = false, onClose }: { t: Shown; /** Another task's timer starts after this. */ next?: boolean; onClose: (stopped: boolean) => void }) {
  const { sb, ws } = useApp();
  const [first] = useState(() => Math.floor(seconds(t, Date.now()) / 60));
  const [v, setV] = useState({ time: typed(Math.min(Math.max(first, 1), 1440)), note: "", billable: t.billable ?? true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const days = t.days?.length ? t.days : [t.day];
  async function discard() {
    if (busy) return;
    setBusy(true);
    const { error: e } = await withRetry(() => sb.rpc("timer_discard", { p_ws: ws.id, p_task: t.task_id }));
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't change the timer"));
    timeChanged();
    onClose(true);
  }
  async function save() {
    if (busy) return;
    const n = readTime(v.time), why = timeProblem(n, days.length);
    if (why) return setError(why);
    setBusy(true);
    const { data, error: e } = await withRetry(() => sb.rpc("timer_log", { p_ws: ws.id, p_minutes: n, p_note: v.note, p_billable: v.billable, p_task: t.task_id }));
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't log the time"));
    timeChanged();
    // Stopped from another tab or computer, which logged it there. What was typed stays here to copy.
    if (!data) return setError("This timer was already stopped. Check the time on the task.");
    notify(`${timeText(data as number)} logged on ${t.title}`);
    onClose(true);
  }
  return (
    <Modal title={next ? "Log the last timer first" : "Log time"} submit onClose={() => onClose(false)} footer={<><Button variant="ghost" onClick={() => void discard()}>Discard</Button><span className="flex-1" /><Button variant="ghost" onClick={() => onClose(false)}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Log time</Button></>}>
      <div className="space-y-4">
        <p className="text-[13px] font-medium wrap-anywhere">{t.title}</p>
        {first >= 480 ? <p className="text-[13px] text-warning">The timer counted {timeText(first)}. Change the time below if it ran on by itself.</p> : null}
        <EntryFields v={v} set={(p) => setV({ ...v, ...p })} />
        <p className="text-[12px] text-muted">{days.length > 1 ? `Counted on ${days.length} days, ${fmtDay(days[0]!)} to ${fmtDay(days.at(-1)!)}, and each gets its own part. If you log less, the first days are filled first.` : `Logged on ${fmtDay(days[0]!)}.`}{next ? " Your next timer starts after this." : ""}</p>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

type Typed = { time: string; note: string; billable: boolean };
function EntryFields({ v, set, children }: { v: Typed; set: (p: Partial<Typed>) => void; children?: React.ReactNode }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field icon={<Clock />} label="Time"><Input aria-label="Time" autoFocus placeholder="1:30 or 1h 30m" value={v.time} onChange={(e) => set({ time: e.target.value })} onFocus={(e) => e.target.select()} /></Field>
        {children}
      </div>
      <Field icon={<AlignLeft />} label="Note (optional)"><TextArea aria-label="Note" rows={2} maxLength={2000} value={v.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      <label className="flex items-center gap-2 text-[13px]"><Switch label="Billable" on={v.billable} onChange={(billable) => set({ billable })} /> Billable</label>
    </>
  );
}

/** Logs time on a task by hand, or changes an entry. */
export function EntryForm({ task, was, billable = true, onClose }: { task: string | null; was: Entry | null; billable?: boolean; onClose: () => void }) {
  const { sb, ws } = useApp();
  const today = useToday();
  const drop = useDropEntry();
  const [v, setV] = useState<Typed & { day: string }>({ time: was ? typed(was.minutes) : "", note: was?.note ?? "", billable: was?.billable ?? billable, day: was?.day ?? today });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    const minutes = readTime(v.time), why = timeProblem(minutes);
    if (why) return setError(why);
    if (!v.day) return setError("Pick a day");
    setBusy(true);
    const row = { minutes, day: v.day, note: v.note, billable: v.billable };
    // Not tried again after a lost answer: it could be there twice.
    const { data, error: e } = await (was ? sb.from("time_entries").update(row).eq("id", was.id).select("id") : sb.from("time_entries").insert({ workspace_id: ws.id, task_id: task, ...row }).select("id"));
    setBusy(false);
    if (e) return setError(saveError(e.message));
    if (!data.length) { timeChanged(); return setError("This time was deleted, or you can't change it any more."); }
    timeChanged();
    onClose();
  }
  return (
    <Modal title={was ? "Edit time" : "Log time"} submit onClose={onClose} footer={<>{was ? <><Button variant="ghost" onClick={() => { drop(was); onClose(); }}>Delete</Button><span className="flex-1" /></> : null}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>{was ? "Save" : "Log time"}</Button></>}>
      <div className="space-y-4">
        {was ? <p className="text-[13px] font-medium wrap-anywhere">{was.title}</p> : null}
        <EntryFields v={v} set={(p) => setV({ ...v, ...p })}><Field icon={<Calendar />} label="Day"><Input aria-label="Day" type="date" max={today} value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })} /></Field></EntryFields>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

export const loadLogged = async (sb: SupabaseClient, ws: string, project: string | null) =>
  new Map((await allRows<{ task_id: string; minutes: number }>((a, b) => sb.rpc("time_by_task", { p_ws: ws, p_project: project }).order("task_id").range(a, b))).map((r) => [r.task_id, r.minutes]));
/** Minutes on each task of a project, or of all of them. Nothing where time is off. */
export function useLogged(project: string | null, on: boolean) {
  const { sb, ws } = useApp();
  const got = useLoad(async () => (on ? await loadLogged(sb, ws.id, project) : null), `logged:${ws.id}:${project}:${on}`);
  useTimeChanges(got.reload);
  return on ? (got.data ?? undefined) : undefined;
}

/** Who logged it. Someone who left is known by the email they had. */
export const whoLogged = (team: Mate[], e: { user_id: string | null; person: string }) => team.find((m) => m.value === e.user_id)?.label ?? (e.person ? nameFromEmail(e.person) : "Former member");
export function useDropEntry() {
  const { sb } = useApp();
  return (e: Entry) => deleteLater(`Deleted ${timeText(e.minutes)}`, [e.id], async () => { const { error } = await sb.from("time_entries").delete().eq("id", e.id); if (error) throw new Error(error.message); }, timeChanged);
}

/** A task's time: the timer, what's logged and by whom. */
export function TaskTime({ task, estimate, billable, locked, team }: { task: string; /** Minutes planned. */ estimate: number | null; billable: boolean; locked: boolean; team: Mate[] }) {
  const { sb, ws, session } = useApp();
  const hidden = useHidden();
  const { timer, start, pause, window: check } = useTimer();
  const list = useLoad(() => allRows<Entry>((a, b) => sb.from("time_entries").select(ENTRY).eq("task_id", task).order("day", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b)), `time:${task}`);
  useTimeChanges(list.reload);
  const [form, setForm] = useState<Entry | "new" | null>(null);
  const [stopping, setStopping] = useState<Shown | null>(null);
  const [all, setAll] = useState(false);
  const drop = useDropEntry();
  const rows = list.data?.filter((e) => !hidden.has(e.id)) ?? [];
  const total = rows.reduce((n, e) => n + e.minutes, 0);
  const mine = timer?.task_id === task ? timer : null;
  return (
    <FieldGroup id="task:time" title="Time">
      <div className="space-y-2 px-2 pt-1 text-[13px]" data-key="time">
        {list.error ? <ErrorNote message={list.error} /> : !list.data ? <Loading /> : (
          <p><span className="font-medium tabular-nums">{timeText(total)}</span> <span className="text-muted">logged{estimate ? ` of ${timeText(estimate)} planned` : ""}</span>{estimate && total > estimate ? <span className="text-warning">, {timeText(total - estimate)} over</span> : null}</p>
        )}
        {locked && !mine ? null : (
          <div className="flex flex-wrap items-center gap-2">
            {mine ? (
              <>
                <span className={`min-w-14 font-medium ${mine.running ? "text-signal" : "text-muted"}`}><Ticking t={mine} /></span>
                <Button variant="ghost" onClick={() => void (mine.running ? pause(task) : start(task))}>{mine.running ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Resume</>}</Button>
                <Button onClick={() => setStopping(mine)}>Stop</Button>
              </>
            ) : <Button variant="ghost" onClick={() => void start(task)}><Play size={13} /> Start timer</Button>}
            {locked ? null : <Button variant="ghost" onClick={() => setForm("new")}><Plus size={13} /> Log time</Button>}
          </div>
        )}
        {rows.length ? (
          <ul className="divide-y divide-line-light">
            {rows.slice(0, all ? undefined : 5).map((e) => (
              <li key={e.id} className="flex min-h-9 items-start gap-2 py-1.5">
                <Avatar label={whoLogged(team, e)} size={18} />
                <span className="min-w-0 flex-1"><span className="block"><span className="font-medium tabular-nums">{timeText(e.minutes)}</span> <span className="text-muted">{whoLogged(team, e)}, {fmtDay(e.day, { year: e.day.slice(0, 4) !== new Date().toISOString().slice(0, 4) })}{e.billable ? "" : ", not billable"}</span></span>{e.note ? <span className="block text-muted whitespace-pre-wrap wrap-anywhere">{e.note}</span> : null}</span>
                {!locked && (e.user_id === session.user.id || ws.role !== "member") ? <Menu label={`Actions for ${timeText(e.minutes)}`} icon={<MoreHorizontal size={15} />} items={[{ label: "Edit", icon: <Pencil size={14} />, onClick: () => setForm(e) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => drop(e) }]} /> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {rows.length > 5 ? <Button variant="ghost" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</Button> : null}
      </div>
      {form ? <EntryForm task={task} was={form === "new" ? null : form} billable={billable} onClose={() => setForm(null)} /> : null}
      {stopping ? <StopTimer t={stopping} onClose={() => setStopping(null)} /> : check}
    </FieldGroup>
  );
}

/** Starts the timer on a task, or stops it when it's this one: for the T key. */
export function useTimerKey(task: string) {
  const { timer, start, window: check } = useTimer();
  const [stopping, setStopping] = useState<Shown | null>(null);
  const own = timer?.task_id === task ? timer : null;
  const latest = useRef({ own, start });
  useEffect(() => { latest.current = { own, start }; });
  return { own: !!own, label: own ? "Stop timer" : "Start timer", press: () => (latest.current.own ? setStopping(latest.current.own) : void latest.current.start(task)), window: stopping ? <StopTimer t={stopping} onClose={() => setStopping(null)} /> : check };
}
