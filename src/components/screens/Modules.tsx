"use client";

import { useState } from "react";
import { AlignLeft, Calendar, Check, CheckSquare, CircleDashed, MoreHorizontal, Pencil, Plus, Tag, Trash, Undo, User } from "../Icons";
import { Modal } from "../Overlay";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Avatar, Badge, Button, Checkbox, Empty, ErrorNote, Field, Input, Loading, TextArea, useApp } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { MODULE_STATUSES, type Milestone, type Module, type ModuleStatus } from "@/lib/planning";
import type { Mate } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { PLAN_PAGE, ROW, ROW_END } from "./Cycles";
import { moduleStatus, useToday, type Plan } from "./planBits";
import { ProgressBar } from "./projectBits";
import { day, saveError } from "./shared";
import { Due, nameIn } from "./taskBits";

type Props = { project: string; plan: Plan; team: Mate[]; people: Mate[]; ready: boolean; error: string | null; onTasks: (name: string) => void; onChanged: () => void };
type Fields = { name: string; about: string; lead_id: string | null; status: ModuleStatus; start_on: string | null; due_on: string | null };

/** Groups of tasks about the same thing. */
export function Modules({ project, plan, team, people, ready, error, onTasks, onChanged }: Props) {
  const { sb } = useApp();
  const today = useToday();
  const hidden = useHidden();
  const [form, setForm] = useState<Module | "new" | null>(null);
  const rows = plan.modules.filter((m) => !hidden.has(m.id));
  const remove = (m: Module) => deleteLater(`Deleted ${m.name}`, [m.id], async () => { const { error: e } = await sb.from("modules").delete().eq("id", m.id); if (e) throw new Error(e.message); }, onChanged);
  if (error) return <div className="p-4"><ErrorNote message={error} /></div>;
  if (!ready) return <Loading />;
  const add = <Button onClick={() => setForm("new")}><Plus size={14} /> New module</Button>;
  return (
    <>
      {!rows.length ? <Empty figure="format" title="No modules yet" action={add}>A module groups tasks about the same thing, like one part of a website.</Empty> : (
        <div className={PLAN_PAGE}>
          <div>
            <div className="flex justify-end pb-2">{add}</div>
            <ul className="border-t border-line-light">
              {rows.map((m) => {
                const s = moduleStatus(m.status);
                return (
                  <li key={m.id} className={ROW}>
                    <button type="button" onClick={() => onTasks(m.name)} className="min-w-0 flex-1 basis-48 text-left"><span className="font-medium wrap-anywhere hover:underline">{m.name}</span>{m.about ? <span className="line-clamp-2 block text-[12px] text-muted wrap-anywhere">{m.about}</span> : null}</button>
                    <Badge tone={s.tone}>{s.label}</Badge>
                    {m.lead_id ? <span className="flex items-center gap-1.5"><Avatar label={nameIn(team, m.lead_id)} size={16} />{nameIn(team, m.lead_id)}</span> : null}
                    {m.due_on ? <span>{m.start_on ? <span className="text-muted">{day(m.start_on)} to </span> : null}<Due due={m.due_on} closed={m.status === "done" || m.status === "cancelled"} today={today} /></span> : null}
                    <span className="w-40 text-[12px]"><ProgressBar p={plan.progress.get(m.id)} /></span>
                    <span className={ROW_END}><Menu label={`Actions for ${m.name}`} icon={<MoreHorizontal size={16} />} items={[{ label: "Show tasks", icon: <CheckSquare size={14} />, onClick: () => onTasks(m.name) }, { label: "Edit", icon: <Pencil size={14} />, onClick: () => setForm(m) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => remove(m) }]} /></span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
      {form ? <PlanForm kind="modules" project={project} was={form === "new" ? null : form} people={people} onClose={() => setForm(null)} onDone={() => { setForm(null); onChanged(); }} /> : null}
    </>
  );
}

/** Marks one as reached, or not. */
export async function reach(sb: ReturnType<typeof useApp>["sb"], m: Milestone, after: () => void) {
  const { error } = await withRetry(() => sb.from("milestones").update({ done_at: m.done_at ? null : new Date().toISOString() }).eq("id", m.id));
  if (error) notify(plainError(error.message, "Couldn't save"));
  after();
}

/** Dates the project works toward. */
export function Milestones({ project, plan, ready, error, onTasks, onChanged }: Omit<Props, "team" | "people">) {
  const { sb } = useApp();
  const today = useToday();
  const hidden = useHidden();
  const [form, setForm] = useState<Milestone | "new" | null>(null);
  const rows = plan.milestones.filter((m) => !hidden.has(m.id));
  const remove = (m: Milestone) => deleteLater(`Deleted ${m.name}`, [m.id], async () => { const { error: e } = await sb.from("milestones").delete().eq("id", m.id); if (e) throw new Error(e.message); }, onChanged);
  if (error) return <div className="p-4"><ErrorNote message={error} /></div>;
  if (!ready) return <Loading />;
  const add = <Button onClick={() => setForm("new")}><Plus size={14} /> New milestone</Button>;
  return (
    <>
      {!rows.length ? <Empty figure="format" title="No milestones yet" action={add}>A milestone is a date the project works toward, like a launch.</Empty> : (
        <div className={PLAN_PAGE}>
          <div>
            <div className="flex justify-end pb-2">{add}</div>
            <ul className="border-t border-line-light">
              {rows.map((m) => (
                <li key={m.id} className={ROW}>
                  <Checkbox label={`Reached: ${m.name}`} checked={!!m.done_at} onChange={() => void reach(sb, m, onChanged)} />
                  <button type="button" onClick={() => onTasks(m.name)} className="min-w-0 flex-1 basis-48 text-left"><span className={`font-medium wrap-anywhere hover:underline ${m.done_at ? "text-muted" : ""}`}>{m.name}</span>{m.about ? <span className="line-clamp-2 block text-[12px] text-muted wrap-anywhere">{m.about}</span> : null}</button>
                  {m.due_on ? <Due due={m.due_on} closed={!!m.done_at} today={today} /> : <span className="text-faint">No date</span>}
                  <span className="w-40 text-[12px]"><ProgressBar p={plan.progress.get(m.id)} /></span>
                  <span className={ROW_END}><Menu label={`Actions for ${m.name}`} icon={<MoreHorizontal size={16} />} items={[{ label: "Show tasks", icon: <CheckSquare size={14} />, onClick: () => onTasks(m.name) }, { label: m.done_at ? "Reopen" : "Mark reached", icon: m.done_at ? <Undo size={14} /> : <Check size={14} />, onClick: () => void reach(sb, m, onChanged) }, { label: "Edit", icon: <Pencil size={14} />, onClick: () => setForm(m) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => remove(m) }]} /></span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {form ? <PlanForm kind="milestones" project={project} was={form === "new" ? null : form} people={[]} onClose={() => setForm(null)} onDone={() => { setForm(null); onChanged(); }} /> : null}
    </>
  );
}

/** Adds or changes a module or a milestone. */
function PlanForm({ kind, project, was, people, onClose, onDone }: { kind: "modules" | "milestones"; project: string; was: Partial<Fields> & { id?: string } | null; people: Mate[]; onClose: () => void; onDone: () => void }) {
  const { sb, ws } = useApp();
  const [v, setV] = useState<Fields>({ name: was?.name ?? "", about: was?.about ?? "", lead_id: was?.lead_id ?? null, status: was?.status ?? "planned", start_on: was?.start_on ?? null, due_on: was?.due_on ?? null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const one = kind === "modules" ? "module" : "milestone";
  async function save() {
    if (busy) return;
    if (!v.name.trim()) return setError("Name required");
    setBusy(true);
    const row = kind === "modules" ? v : { name: v.name, about: v.about, due_on: v.due_on };
    const { error: e } = await (was?.id ? sb.from(kind).update(row).eq("id", was.id) : sb.from(kind).insert({ workspace_id: ws.id, project_id: project, ...row }));
    setBusy(false);
    if (e) return setError(saveError(e.message));
    onDone();
  }
  return (
    <Modal title={was ? `Edit ${one}` : `New ${one}`} submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>{was ? "Save" : `Add ${one}`}</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name"><Input aria-label="Name" autoFocus maxLength={100} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        {kind === "modules" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field icon={<CircleDashed />} label="Status"><Select ariaLabel="Status" value={v.status} onChange={(status) => setV({ ...v, status })} options={MODULE_STATUSES.map((s) => ({ value: s.value, label: s.label }))} /></Field>
            <Field icon={<User />} label="Lead"><Select ariaLabel="Lead" value={v.lead_id ?? ""} onChange={(id) => setV({ ...v, lead_id: id || null })} options={[{ value: "", label: "Nobody" }, ...people.map((p) => ({ value: p.value, label: p.label }))]} /></Field>
            <Field icon={<Calendar />} label="Start date"><Input aria-label="Start date" type="date" value={v.start_on ?? ""} onChange={(e) => setV({ ...v, start_on: e.target.value || null })} /></Field>
            <Field icon={<Calendar />} label="Due date"><Input aria-label="Due date" type="date" value={v.due_on ?? ""} onChange={(e) => setV({ ...v, due_on: e.target.value || null })} /></Field>
          </div>
        ) : <Field icon={<Calendar />} label="Due date (optional)"><Input aria-label="Due date" type="date" value={v.due_on ?? ""} onChange={(e) => setV({ ...v, due_on: e.target.value || null })} /></Field>}
        <Field icon={<AlignLeft />} label="Description (optional)"><TextArea aria-label="Description" rows={4} maxLength={4000} value={v.about} onChange={(e) => setV({ ...v, about: e.target.value })} /></Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
