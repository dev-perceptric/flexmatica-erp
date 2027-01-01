"use client";

import { useState } from "react";
import { MoreHorizontal, Pause, Pencil, Play, Plus, Trash, X } from "../Icons";
import { Modal } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { RichEditor } from "../rich";
import { Select } from "../Select";
import { Badge, Button, Checkbox, ErrorNote, Field, IconButton, Input, Loading, must, Switch, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { nextAfter, repeatText, SIZES, takesOver, unitLabel, WEEKDAYS, type Repeat, type RepeatEvery, type Seed, type Unit } from "@/lib/planning";
import { PRIORITIES, type Mate, type Priority } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { usePlan, useToday, type Plan } from "./planBits";
import type { Project } from "./projectBits";
import { day, saveError } from "./shared";
import { mateChoices, Faces, nameIn, useTaskLabels, type Label } from "./taskBits";
import { ModulesField, Several } from "./TaskSheet";
import { FieldRows, typeOf, useShape, type Shape } from "./fieldBits";

// Tasks that are still to be made: repeating ones and templates. Both fill in the same fields.

type Of = Pick<Project, "id" | "parts" | "estimate_in">;
type Around = { team: Mate[]; people: Mate[]; labels: Label[]; plan: Plan; unit: Unit; shape?: Shape };
const whole = (s: string) => { const n = parseInt(s, 10); return Number.isFinite(n) && n >= 0 ? Math.min(n, 9999) : undefined; };

/** How big a task is, in its project's unit. */
export function EstimateInput({ unit, value, onChange }: { unit: Unit; value: number | null; onChange: (n: number | null) => void }) {
  if (unit === "sizes") {
    const own = value != null && !SIZES.some((s) => s.value === value) ? [{ value: String(value), label: String(value) }] : [];
    return <Select ariaLabel="Size" value={value == null ? "" : String(value)} onChange={(v) => onChange(v ? Number(v) : null)} options={[{ value: "", label: "None" }, ...own, ...SIZES.map((s) => ({ value: String(s.value), label: s.label }))]} />;
  }
  return <Input aria-label={unitLabel(unit)} type="number" min={0} step="any" value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />;
}

export function SeedFields({ v, set, team, people, labels, plan, unit, shape }: Around & { v: Seed; set: (patch: Partial<Seed>) => void }) {
  const [sub, setSub] = useState("");
  const subs = v.subs ?? [];
  const today = useToday();
  const type = shape ? typeOf(shape.types, v.type) : undefined;
  const add = () => { if (sub.trim()) { set({ subs: [...subs, { title: sub.trim() }] }); setSub(""); } };
  return (
    <div className="space-y-4">
      <Input aria-label="Title" placeholder="Title" maxLength={300} value={v.title} onChange={(e) => set({ title: e.target.value })} className="!h-9 !text-[15px] font-medium" />
      <div className="max-h-[30vh] overflow-y-auto rounded-md bg-panel shadow-input focus-within:shadow-focus">
        <RichEditor doc={v.doc ?? null} label="Description" placeholder="Add a description" people={people} className="min-h-20 px-2.5 py-2" onChange={(doc) => set({ doc: doc ?? undefined })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {shape && shape.types.length > 1 ? <Field label="Type"><Select ariaLabel="Type" value={type?.id ?? ""} onChange={(to) => set({ type: to })} options={shape.types.filter((t) => !t.is_off || t.id === type?.id).map((t) => ({ value: t.id, label: t.name }))} /></Field> : null}
        <Field label="Priority"><Select ariaLabel="Priority" value={v.priority ?? "none"} onChange={(priority) => set({ priority })} options={PRIORITIES.toReversed().map((p) => ({ value: p.value as string, label: p.label }))} /></Field>
        <Field label={unitLabel(unit)}><EstimateInput unit={unit} value={v.estimate ?? null} onChange={(n) => set({ estimate: n ?? undefined })} /></Field>
        <Field label="Starts after (days)"><Input aria-label="Starts after (days)" type="number" min={0} placeholder="No start date" value={v.start_in ?? ""} onChange={(e) => set({ start_in: whole(e.target.value) })} /></Field>
        <Field label="Due after (days)"><Input aria-label="Due after (days)" type="number" min={0} placeholder="No due date" value={v.due_in ?? ""} onChange={(e) => set({ due_in: whole(e.target.value) })} /></Field>
      </div>
      <div>
        <Several name="people" label="Assignees" empty="Nobody" placeholder="Find a teammate" picked={v.assignees ?? []} choices={mateChoices(people)} show={<Faces who={v.assignees ?? []} team={team} names />} onSave={async (assignees) => { set({ assignees }); return true; }} />
        <Several name="labels" label="Labels" empty="None" placeholder="Find or add a label" add picked={v.labels ?? []} choices={labels.map((l) => ({ value: l.name, label: l.name, look: <Badge tone={l.color}>{l.name}</Badge> }))} show={<span className="flex flex-wrap gap-1">{(v.labels ?? []).map((l) => <Badge key={l} tone={labels.find((x) => x.name === l)?.color ?? "gray"}>{l}</Badge>)}</span>} onSave={async (l) => { set({ labels: l }); return true; }} />
        {plan.parts.includes("modules") ? <ModulesField plan={plan} picked={v.modules ?? []} onSave={async (modules) => { set({ modules }); return true; }} /> : null}
      </div>
      {shape?.fields.length ? (
        <div onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}>
          {/* Dates come later, so a formula has no answer yet. */}
          <FieldRows t={{ title: v.title, type_id: type?.id ?? null, state_id: null, priority: (v.priority ?? "none") as Priority, estimate: v.estimate ?? null, start_on: null, due_at: null, created_at: today, done_at: null, fields: v.fields ?? {} }} shape={{ ...shape, fields: shape.fields.filter((f) => f.kind !== "formula").map((f) => ({ ...f, required: false })) }} states={[]} team={team} people={people} today={today} save={async (key, value) => { const fields = { ...v.fields }; if (value === null) delete fields[key]; else fields[key] = value; set({ fields: Object.keys(fields).length ? fields : undefined }); return true; }} />
        </div>
      ) : null}
      {plan.parts.includes("milestones") ? <Field label="Milestone"><Select ariaLabel="Milestone" value={plan.milestones.some((m) => m.id === v.milestone) ? v.milestone! : ""} onChange={(m) => set({ milestone: m || undefined })} options={[{ value: "", label: "None" }, ...plan.milestones.map((m) => ({ value: m.id, label: m.name }))]} /></Field> : null}
      <label className="flex items-center gap-2 text-[13px]"><Switch label="Visible to client" on={!!v.shared} onChange={(on) => set({ shared: on || undefined })} /> Visible to client</label>
      <SubSeeds subs={subs} onChange={(next) => set({ subs: next })} />
      <div className="flex gap-2">
        <Input aria-label="New subtask" placeholder="New subtask" maxLength={300} value={sub} onChange={(e) => setSub(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); add(); } }} />
        <Button variant="ghost" disabled={!sub.trim()} onClick={add}><Plus size={13} /> Add</Button>
      </div>
    </div>
  );
}

/** Subtasks that come along, each with a way to leave it out. */
export function SubSeeds({ subs, onChange }: { subs: Seed[]; onChange: (s: Seed[]) => void }) {
  if (!subs.length) return null;
  return (
    <div>
      <p className="text-[12px] text-muted">Subtasks</p>
      <ul className="divide-y divide-line-light text-[13px]">
        {subs.map((s, i) => (
          <li key={i} className="flex min-h-8 items-center gap-2">
            <span className="min-w-0 flex-1 wrap-anywhere">{s.title}{s.subs?.length ? <span className="ml-2 text-[12px] text-faint">with {s.subs.length} of its own</span> : null}</span>
            <IconButton label={`Remove ${s.title}`} align="end" className="size-7" onClick={() => onChange(subs.filter((_, x) => x !== i))}><X size={13} /></IconButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Makes a task repeat, or changes one that does. `seed` fills in a new one. */
export function RepeatForm({ project, was, seed, onClose, onDone, ...around }: Around & { project: Of; was: Repeat | null; seed?: Seed; onClose: () => void; onDone: () => void }) {
  const { sb, ws } = useApp();
  const today = useToday();
  const [r, setR] = useState(() => ({ every: was?.every ?? ("week" as RepeatEvery), step: was?.step ?? 1, days: was?.days ?? [], start_on: was?.start_on ?? (seed ? nextAfter("week", today) : today), until_on: was?.until_on ?? "", to_cycle: was?.to_cycle ?? false }));
  // The task it's made from is the first one, so the next comes later.
  const [own, setOwn] = useState(!seed || !!was);
  const [v, setV] = useState<Seed>(() => was?.data ?? seed ?? { title: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cycles = project.parts.includes("cycles");
  const { shape } = useShape(project);
  async function save() {
    if (busy) return;
    if (!v.title.trim()) return setError("Title required");
    if (!r.start_on) return setError("Pick the first day");
    setBusy(true);
    const row = { ...r, until_on: r.until_on || null, step: r.every === "cycle" ? 1 : r.step, days: r.every === "week" ? r.days : [], to_cycle: cycles && r.to_cycle, data: v };
    // Not tried again after a lost answer: it could be there twice.
    const { error: e } = await (was ? sb.from("task_repeats").update(row).eq("id", was.id) : sb.from("task_repeats").insert({ workspace_id: ws.id, project_id: project.id, ...row }));
    setBusy(false);
    if (e) return setError(saveError(e.message));
    notify(`Repeats: ${repeatText({ ...r, days: row.days }).toLowerCase()}`);
    onDone();
  }
  const pick = (d: number) => setR({ ...r, days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d] });
  return (
    <Modal title={was ? "Edit repeating task" : "New repeating task"} wide submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>{was ? "Save" : "Add"}</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Repeats"><Select ariaLabel="Repeats" value={r.every} onChange={(every) => setR({ ...r, every, start_on: own ? r.start_on : nextAfter(every, today) })} options={[{ value: "day", label: "By day" }, { value: "week", label: "By week" }, { value: "month", label: "By month" }, ...(cycles || r.every === "cycle" ? [{ value: "cycle" as const, label: "At the start of each cycle" }] : [])] as { value: RepeatEvery; label: string }[]} /></Field>
          {r.every === "cycle" ? <span /> : <Field label={`Every how many ${r.every}s`}><Input aria-label={`Every how many ${r.every}s`} type="number" min={1} max={30} value={r.step} onChange={(e) => setR({ ...r, step: Math.min(30, Math.max(1, whole(e.target.value) || 1)) })} /></Field>}
          <Field label="First day"><Input aria-label="First day" type="date" value={r.start_on} onChange={(e) => { setOwn(true); setR({ ...r, start_on: e.target.value }); }} /></Field>
          <Field label="Last day (optional)"><Input aria-label="Last day" type="date" value={r.until_on} onChange={(e) => setR({ ...r, until_on: e.target.value })} /></Field>
        </div>
        {r.every === "week" ? (
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-[13px]" role="group" aria-label="Weekdays">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <label key={d} className="flex items-center gap-1.5"><Checkbox label={WEEKDAYS[d]!} checked={r.days.includes(d)} onChange={() => pick(d)} />{WEEKDAYS[d]!.slice(0, 3)}</label>)}
          </div>
        ) : null}
        {cycles && r.every !== "cycle" ? <label className="flex items-center gap-2 text-[13px]"><Switch label="Put it in the running cycle" on={r.to_cycle} onChange={(to_cycle) => setR({ ...r, to_cycle })} /> Put it in the running cycle</label> : null}
        {r.start_on ? <p className="text-[12px] text-muted">{repeatText(r)}. Changes apply from the next one on.</p> : null}
        <div className="border-t border-line-light pt-4"><SeedFields v={v} set={(patch) => setV((now) => ({ ...now, ...patch }))} {...around} shape={shape} /></div>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

export type TaskTemplate = { id: string; name: string; project_id: string | null; data: Seed };
export function useTaskTemplates(project: string | null | undefined) {
  const { sb, ws } = useApp();
  return useLoad(async () => (project ? (must(await sb.from("task_templates").select("id, name, project_id, data").eq("workspace_id", ws.id).or(`project_id.is.null,project_id.eq.${project}`).order("name")) as TaskTemplate[]) : []), `${ws.id}:task-templates:${project}`);
}

/** Adds or changes a task template. Admins can keep one for every project. */
export function TemplateForm({ project, was, seed, onClose, onDone, ...around }: Around & { project: Of; was: TaskTemplate | null; seed?: Seed; onClose: () => void; onDone: () => void }) {
  const { sb, ws } = useApp();
  const [name, setName] = useState(was?.name ?? seed?.title.slice(0, 120) ?? "");
  const [all, setAll] = useState(was ? !was.project_id : false);
  const { shape } = useShape(project);
  const [v, setV] = useState<Seed>(() => was?.data ?? seed ?? { title: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    if (!name.trim()) return setError("Name required");
    setBusy(true);
    const row = { name: name.trim(), data: { ...v, title: v.title.trim() || name.trim() } };
    const { error: e } = await (was ? sb.from("task_templates").update(row).eq("id", was.id) : sb.from("task_templates").insert({ workspace_id: ws.id, project_id: all ? null : project.id, ...row }));
    setBusy(false);
    if (e) return setError(saveError(e.message));
    notify("Template saved");
    onDone();
  }
  return (
    <Modal title={was ? "Edit task template" : "New task template"} wide submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save template</Button></>}>
      <div className="space-y-4">
        <Field label="Template name"><Input aria-label="Template name" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {!was && ws.role !== "member" ? <label className="flex items-center gap-2 text-[13px]"><Switch label="For all projects" on={all} onChange={setAll} /> For all projects</label> : null}
        <div className="border-t border-line-light pt-4"><SeedFields v={v} set={(patch) => setV((now) => ({ ...now, ...patch }))} {...around} plan={all ? { ...around.plan, parts: [] } : around.plan} shape={all ? undefined : shape} /></div>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

const ROW = "flex min-h-10 items-center gap-2 text-[13px]";
/** Repeating tasks and task templates, in a project's settings. */
export function Seeds({ project, team, people }: { project: Of & Pick<Project, "lead_id" | "default_assignee">; team: Mate[]; people: Mate[] }) {
  const { sb, ws } = useApp();
  const hidden = useHidden();
  const labels = useTaskLabels(project.id);
  const { plan } = usePlan(project);
  const repeats = useLoad(async () => must(await sb.from("task_repeats").select("id, every, step, days, start_on, until_on, paused_at, to_cycle, data, next_on, last_on, problem").eq("project_id", project.id).order("created_at")) as Repeat[], `repeats:${project.id}`);
  // Those of a quote whose client's billing is paused or over.
  const waits = useLoad(async () => new Set(must(await sb.rpc("repeats_stopped", { p_project: project.id })) as string[]), `repeats-stopped:${project.id}`);
  const templates = useTaskTemplates(project.id);
  const [repeat, setRepeat] = useState<Repeat | "new" | null>(null);
  const [template, setTemplate] = useState<TaskTemplate | "new" | null>(null);
  const around: Around = { team, people, labels: labels.rows, plan, unit: project.estimate_in };
  const drop = (table: "task_repeats" | "task_templates", id: string, name: string, after: () => void) => deleteLater(`Deleted ${name}`, [id], async () => { const { error } = await sb.from(table).delete().eq("id", id); if (error) throw new Error(error.message); }, after);
  async function pause(r: Repeat) {
    const { error } = await withRetry(() => sb.from("task_repeats").update({ paused_at: r.paused_at ? null : new Date().toISOString() }).eq("id", r.id));
    if (error) notify(plainError(error.message, "Couldn't save"));
    repeats.reload();
  }
  async function make(r: Repeat) {
    const { data, error } = await withRetry(() => sb.rpc("repeat_make", { p_id: r.id }));
    notify(error ? plainError(error.message, "Couldn't make the task") : data ? "Task made" : "It's made already");
    repeats.reload();
  }
  // Someone who left can still be chosen in a repeating task.
  const now = (r: Repeat) => {
    const to = people.length ? takesOver(r.data.assignees, people.map((m) => m.value), [project.default_assignee, project.lead_id]) : null;
    return to === null ? null : `Nobody chosen here is on this project any more${to ? `, so ${nameIn(people, to)} gets it` : ""}`;
  };
  const live = repeats.data?.filter((r) => !hidden.has(r.id));
  const kept = templates.data?.filter((t) => !hidden.has(t.id));
  return (
    <>
      <FieldGroup id="project:repeats" title="Repeating tasks" count={live?.length || undefined}>
        <div className="space-y-2 px-2 pt-1">
          {repeats.error ? <ErrorNote message={repeats.error} /> : !live ? <Loading /> : (
            <ul className="divide-y divide-line-light">
              {live.map((r) => (
                <li key={r.id} className={ROW}>
                  <button type="button" onClick={() => setRepeat(r)} className="min-w-0 flex-1 py-1 text-left">
                    <span className="block wrap-anywhere hover:underline">{r.data.title}</span>
                    <span className="block text-[12px] text-muted">{repeatText(r)}{r.paused_at ? ", paused" : waits.data?.has(r.id) ? ", waiting while the client's billing is paused or ended" : r.every === "cycle" ? "" : r.next_on ? `, next on ${day(r.next_on)}` : ", finished"}</span>
                    {r.problem ? <span className="block text-[12px] text-danger wrap-anywhere">The last one couldn&apos;t be made: {r.problem}</span> : null}
                    {now(r) ? <span className="block text-[12px] text-warning wrap-anywhere">{now(r)}</span> : null}
                  </button>
                  {r.problem ? <Button variant="ghost" onClick={() => void make(r)}>Make it now</Button> : null}
                  <Menu label={`Actions for ${r.data.title}`} icon={<MoreHorizontal size={16} />} items={[{ label: "Edit", icon: <Pencil size={14} />, onClick: () => setRepeat(r) }, { label: r.paused_at ? "Resume" : "Pause", icon: r.paused_at ? <Play size={14} /> : <Pause size={14} />, onClick: () => void pause(r) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => drop("task_repeats", r.id, "repeating task", repeats.reload) }]} />
                </li>
              ))}
            </ul>
          )}
          <Button variant="ghost" onClick={() => setRepeat("new")}><Plus size={13} /> Add repeating task</Button>
        </div>
      </FieldGroup>
      <FieldGroup id="project:templates" title="Task templates" count={kept?.length || undefined}>
        <div className="space-y-2 px-2 pt-1">
          {templates.error ? <ErrorNote message={templates.error} /> : !kept ? <Loading /> : (
            <ul className="divide-y divide-line-light">
              {kept.map((t) => {
                const mine = !!t.project_id || ws.role !== "member";
                return (
                  <li key={t.id} className={ROW}>
                    <button type="button" disabled={!mine} onClick={() => setTemplate(t)} className="min-w-0 flex-1 py-1 text-left enabled:hover:underline wrap-anywhere">{t.name}</button>
                    {t.project_id ? null : <span className="text-[12px] text-muted">All projects</span>}
                    {mine ? <Menu label={`Actions for ${t.name}`} icon={<MoreHorizontal size={16} />} items={[{ label: "Edit", icon: <Pencil size={14} />, onClick: () => setTemplate(t) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => drop("task_templates", t.id, t.name, templates.reload) }]} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
          <Button variant="ghost" onClick={() => setTemplate("new")}><Plus size={13} /> Add template</Button>
        </div>
      </FieldGroup>
      {repeat ? <RepeatForm project={project} was={repeat === "new" ? null : repeat} {...around} onClose={() => setRepeat(null)} onDone={() => { setRepeat(null); repeats.reload(); }} /> : null}
      {template ? <TemplateForm project={project} was={template === "new" ? null : template} {...around} onClose={() => setTemplate(null)} onDone={() => { setTemplate(null); templates.reload(); }} /> : null}
    </>
  );
}
