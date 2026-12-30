"use client";

import { useState } from "react";
import { BurnDown } from "../Chart";
import { CalendarClock, CalendarSync, History, CheckSquare, MoreHorizontal, Pencil, Plus, Tag, Trash, Calendar, AlignLeft, Check, ChevronRight } from "../Icons";
import { countOf } from "../ListTools";
import { Modal } from "../Overlay";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Button, Empty, ErrorNote, Field, Input, Loading, must, Segmented, TextArea, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { fmtDay, fmtNum } from "@/lib/format";
import { addDays } from "@/lib/quotes";
import { burnDown, daysLeft, estimateText, phaseOf, type Cycle, type CycleDay, type Planned, type Unit } from "@/lib/planning";
import { plainError, withRetry } from "@/lib/retry";
import { openCycles, PhaseTag, useToday, type Plan } from "./planBits";
import { ProgressBar } from "./projectBits";
import { day, saveError } from "./shared";

/** Icon, name and count, then what's under it. */
export function Part({ icon, title, count, action, children }: { icon: React.ReactNode; title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex min-h-9 flex-wrap items-center gap-2 border-b border-line-light pb-1">
        <span aria-hidden className="text-muted [&>svg]:size-3.5">{icon}</span>
        <h2 className="text-[13px] font-medium">{title}</h2>
        {count != null ? <span className="text-[12px] text-faint tabular-nums">{count}</span> : null}
        <span className="ml-auto flex items-center gap-1">{action}</span>
      </div>
      {children}
    </section>
  );
}
export const PLAN_PAGE = "mx-auto w-full max-w-4xl space-y-8 px-(--gutter) py-5";
/** A row with its menu at the end, also where the rest wraps. */
export const ROW = "relative flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line-light py-1.5 pr-10 text-[13px]";
export const ROW_END = "absolute top-1.5 right-0";
const range = (a: string, b: string) => `${fmtDay(a)} to ${day(b)}`;

export function Cycles({ project, plan, unit, ready, error, onTasks, onChanged }: { project: string; plan: Plan; unit: Unit; ready: boolean; error: string | null; /** Shows a cycle's tasks in the list. */ onTasks: (name: string) => void; onChanged: () => void }) {
  const { sb } = useApp();
  const today = useToday();
  const hidden = useHidden();
  const [form, setForm] = useState<Cycle | "new" | null>(null);
  const [ending, setEnding] = useState<Cycle | null>(null);
  const [old, setOld] = useState(5);
  const all = plan.cycles.filter((c) => !hidden.has(c.id));
  const by = (p: ReturnType<typeof phaseOf>) => all.filter((c) => phaseOf(c, today) === p);
  const [running, upcoming, ended] = [by("running"), by("upcoming"), by("ended").toReversed()];
  const left = (c: Cycle) => { const p = plan.progress.get(c.id); return p ? p.total - p.done : 0; };
  const remove = (c: Cycle) => deleteLater(`Deleted ${c.name}`, [c.id], async () => { const { error: e } = await sb.from("cycles").delete().eq("id", c.id); if (e) throw new Error(e.message); }, onChanged);
  const menu = (c: Cycle) => (
    <Menu
      label={`Actions for ${c.name}`}
      icon={<MoreHorizontal size={16} />}
      items={[
        { label: "Show tasks", icon: <CheckSquare size={14} />, onClick: () => onTasks(c.name) },
        { label: "Edit", icon: <Pencil size={14} />, onClick: () => setForm(c) },
        ...(phaseOf(c, today) === "running" ? [{ label: "End cycle", icon: <Check size={14} />, onClick: () => setEnding(c) }] : []),
        ...(c.ended_at && left(c) ? [{ label: "Move unfinished tasks", icon: <ChevronRight size={14} />, onClick: () => setEnding(c) }] : []),
        { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => remove(c) },
      ]}
    />
  );
  const row = (c: Cycle) => (
    <li key={c.id} className={ROW}>
      <button type="button" onClick={() => onTasks(c.name)} className="min-w-0 flex-1 basis-40 text-left"><span className="font-medium wrap-anywhere hover:underline">{c.name}</span>{c.goal ? <span className="block text-[12px] text-muted wrap-anywhere">{c.goal}</span> : null}</button>
      <span className="text-muted">{range(c.start_on, c.end_on)}</span>
      <span className="w-40 text-[12px]">{c.result ? <ProgressBar p={c.result} /> : <ProgressBar p={plan.progress.get(c.id)} />}</span>
      {c.result?.moved ? <span className="text-[12px] text-muted">{countOf(c.result.moved, "tasks")} moved on</span> : null}
      <span className={ROW_END}>{menu(c)}</span>
    </li>
  );
  if (error) return <div className="p-4"><ErrorNote message={error} /></div>;
  if (!ready) return <Loading />;
  const add = <Button onClick={() => setForm("new")}><Plus size={14} /> New cycle</Button>;
  return (
    <>
      {!all.length ? (
        <Empty figure="format" title="No cycles yet" action={add}>A cycle is a short period of work with its own tasks and progress.</Empty>
      ) : (
        <div className={PLAN_PAGE}>
          {running.map((c) => (
            <section key={c.id} aria-label={c.name}>
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1">
                  <h2 className="flex flex-wrap items-center gap-2 text-[16px] font-medium"><span className="wrap-anywhere">{c.name}</span><PhaseTag c={c} today={today} /></h2>
                  <p className="text-[13px] text-muted">{range(c.start_on, c.end_on)}, {daysLeft(c.end_on, today).toLowerCase()}</p>
                  {c.goal ? <p className="mt-1 text-[13px] whitespace-pre-wrap wrap-anywhere">{c.goal}</p> : null}
                </div>
                <Button variant="ghost" onClick={() => onTasks(c.name)}><CheckSquare size={14} /> Show tasks</Button>
                {menu(c)}
              </div>
              <Running key={`${c.id}:${left(c)}`} c={c} now={plan.progress.get(c.id)} unit={unit} />
            </section>
          ))}
          <Part icon={<CalendarClock />} title="Upcoming" count={upcoming.length || undefined} action={<Button variant="ghost" onClick={() => setForm("new")}><Plus size={13} /> New cycle</Button>}>
            {upcoming.length ? <ul>{upcoming.map(row)}</ul> : <p className="py-3 text-[13px] text-muted">Nothing planned after this.</p>}
          </Part>
          {ended.length ? (
            <Part icon={<History />} title="Ended" count={ended.length}>
              <ul>{ended.slice(0, old).map(row)}</ul>
              {ended.length > old ? <div className="pt-2"><Button variant="ghost" onClick={() => setOld(old + 20)}>Show older</Button></div> : null}
            </Part>
          ) : null}
        </div>
      )}
      {form ? <CycleForm project={project} cycle={form === "new" ? null : form} from={all.at(-1)?.end_on ?? null} today={today} onClose={() => setForm(null)} onDone={() => { setForm(null); onChanged(); }} /> : null}
      {ending ? <EndCycle c={ending} left={left(ending)} next={openCycles(plan, today).filter((o) => o.value !== ending.id)} onClose={() => setEnding(null)} onDone={() => { setEnding(null); onChanged(); }} /> : null}
    </>
  );
}

function Running({ c, now, unit }: { c: Cycle; now: Planned | undefined; unit: Unit }) {
  const { sb } = useApp();
  const today = useToday();
  const [by, setBy] = useState<"tasks" | "work">("tasks");
  const days = useLoad(async () => must(await sb.from("cycle_days").select("day, total, done, work, worked").eq("cycle_id", c.id).order("day")) as CycleDay[], `cycle-days:${c.id}:${today}`);
  const live = { total: now?.total ?? 0, done: now?.done ?? 0, work: Number(now?.work ?? 0), worked: Number(now?.worked ?? 0) };
  const say = (n: number) => (by === "tasks" ? countOf(Math.round(n * 10) / 10, "tasks") : unit === "sizes" ? fmtNum(n, 1) : estimateText(n, unit));
  if (!live.total) return <p className="mt-3 text-[13px] text-muted">No tasks in this cycle yet. Add them from the task list or an open task.</p>;
  return (
    <div className="mt-4 space-y-4">
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-[13px]">
        {[["Done", `${live.done} of ${live.total}`], ["Open", String(live.total - live.done)], ...(now?.late ? [["Overdue", String(now.late)]] : []), ...(live.work ? [["Estimated", unit === "sizes" ? fmtNum(live.work) : estimateText(live.work, unit)], ["Finished", unit === "sizes" ? fmtNum(live.worked) : estimateText(live.worked, unit)]] : [])].map(([k, v]) => (
          <div key={k}><dt className="text-[12px] text-muted">{k}</dt><dd className={`text-[16px] font-medium tabular-nums ${k === "Overdue" ? "text-danger" : ""}`}>{v}</dd></div>
        ))}
      </dl>
      {live.work ? <Segmented value={by} onChange={setBy} options={[{ value: "tasks", label: "Tasks" }, { value: "work", label: unit === "hours" ? "Hours" : unit === "points" ? "Points" : "Sizes" }]} /> : null}
      {days.error ? <ErrorNote message={days.error} /> : !days.data ? <Loading /> : (
        <BurnDown label={`What's left in ${c.name}, by day`} name="Left to do" format={say} points={burnDown(c, days.data, live, today, by).map((p) => ({ key: p.day ?? "start", label: p.day ? fmtDay(p.day) : "Start", title: p.day ? `End of ${fmtDay(p.day)}` : "Start", left: p.left, ideal: p.ideal }))} />
      )}
    </div>
  );
}

function CycleForm({ project, cycle, from, today, onClose, onDone }: { project: string; cycle: Cycle | null; /** The last day that's taken. */ from: string | null; today: string; onClose: () => void; onDone: () => void }) {
  const { sb, ws } = useApp();
  const first = from && from >= today ? addDays(from, 1) : today;
  const [v, setV] = useState({ name: cycle?.name ?? "", goal: cycle?.goal ?? "", start_on: cycle?.start_on ?? first, end_on: cycle?.end_on ?? addDays(first, 13) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const over = !!cycle?.ended_at;
  async function save() {
    if (busy) return;
    if (!v.start_on || !v.end_on) return setError("Pick the first and the last day");
    setBusy(true);
    const { error: e } = await (cycle ? sb.from("cycles").update(over ? { name: v.name, goal: v.goal } : v).eq("id", cycle.id) : sb.from("cycles").insert({ workspace_id: ws.id, project_id: project, ...v }));
    setBusy(false);
    if (e) return setError(saveError(e.message));
    onDone();
  }
  return (
    <Modal title={cycle ? "Edit cycle" : "New cycle"} submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>{cycle ? "Save" : "Add cycle"}</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name (optional)"><Input aria-label="Name" autoFocus maxLength={100} placeholder="Cycle and its number" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field icon={<Calendar />} label="First day"><Input aria-label="First day" type="date" disabled={over} value={v.start_on} onChange={(e) => setV({ ...v, start_on: e.target.value })} /></Field>
          <Field icon={<Calendar />} label="Last day"><Input aria-label="Last day" type="date" disabled={over} value={v.end_on} onChange={(e) => setV({ ...v, end_on: e.target.value })} /></Field>
        </div>
        <Field icon={<AlignLeft />} label="Goal (optional)"><TextArea aria-label="Goal" rows={3} maxLength={2000} value={v.goal} onChange={(e) => setV({ ...v, goal: e.target.value })} /></Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

function EndCycle({ c, left, next, onClose, onDone }: { c: Cycle; left: number; next: { value: string; label: string }[]; onClose: () => void; onDone: () => void }) {
  const { sb } = useApp();
  const [to, setTo] = useState(next[0]?.value ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function end() {
    if (busy) return;
    setBusy(true);
    const { data, error: e } = await withRetry(() => sb.rpc("cycle_end", { p_cycle: c.id, p_to: left && to ? to : null }));
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't end the cycle"));
    const moved = Number(data ?? 0);
    notify([c.ended_at ? null : `${c.name} ended`, moved ? `${countOf(moved, "tasks")} moved to ${next.find((n) => n.value === to)?.label}` : null].filter(Boolean).join(", ") || "Nothing to move");
    onDone();
  }
  return (
    <Modal title={c.ended_at ? "Move unfinished tasks" : `End ${c.name}?`} submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={!!c.ended_at && !to} onClick={() => void end()}>{c.ended_at ? "Move" : "End cycle"}</Button></>}>
      <div className="space-y-4">
        {c.ended_at ? null : <p className="text-[13px] text-muted">Its last day becomes today, and its result is kept as it is now. An ended cycle can&apos;t be started again.</p>}
        {left ? (
          <Field icon={<CalendarSync />} label={`Move ${countOf(left, "unfinished tasks")} to`}><Select ariaLabel="Move unfinished tasks to" value={to} onChange={setTo} options={[...next, ...(c.ended_at ? [] : [{ value: "", label: "Leave them in this cycle" }])]} placeholder="No other cycle" /></Field>
        ) : null}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
