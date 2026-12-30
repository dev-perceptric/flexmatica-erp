"use client";

import { useEffect, useRef, useState } from "react";
import { Lock } from "../Icons";
import { keepPicture, RichEditor } from "../rich";
import { Modal } from "../Overlay";
import { Select } from "../Select";
import { Badge, Button, Checkbox, ErrorNote, Field, Input, Loading, Switch, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { isClosed, PRIORITIES, type Mate, type Priority } from "@/lib/projects";
import { unitLabel, type Seed } from "@/lib/planning";
import { addDays } from "@/lib/quotes";
import { smallJpeg } from "@/lib/picture";
import { plainError, withRetry } from "@/lib/retry";
import { isBlank, picturesIn, plainDoc, withoutPictures, type Doc } from "@/lib/rich";
import { hasClient, loadStates, PROJECT, type Project } from "./projectBits";
import { openCycles, usePlan, useToday } from "./planBits";
import { EstimateInput, SubSeeds, useTaskTemplates } from "./Seeds";
import { saveError } from "./shared";
import { Faces, mateChoices, newTask, TaskPicker, useProjectPeople, useTaskLabels, type Found, type Label } from "./taskBits";
import { useGoalNames, useReleaseNames } from "./aboveNames";
import { GoalsField, ModulesField, Several } from "./TaskSheet";
import { savePictureOf } from "./TaskText";
import { FieldRows, typeOf, useShape } from "./fieldBits";
import { fieldsFor, startsIn, type FlowState } from "@/lib/rules";

export type Draft = { title: string; doc: Doc | null; state: string; assignees: string[]; priority: Priority; start: string; due: string; labels: string[]; parent: Pick<Found, "id" | "title"> | null; estimate: number | null; cycle: string; milestone: string; modules: string[]; subs: Seed[]; /** Missing in drafts from before it was there. */ shared?: boolean; type?: string; fields?: Record<string, unknown>; release?: string; goals?: string[] };

/** Adds a task to a project. Closed with something in it, it stays as a draft. */
export function NewTask({ project, states, team, people, labels, initial = {}, draft, onClose, onMade }: { project: Pick<Project, "id" | "name" | "private" | "lead_id" | "default_assignee" | "parts" | "estimate_in" | "project_shares" | "project_guests">; states: FlowState[]; team: Mate[]; people: Mate[]; labels: Label[]; initial?: Partial<Draft>; /** The saved draft this one goes on from. */ draft?: string; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws, session } = useApp();
  const starts = startsIn(states, project.parts.includes("flow"), ws.role !== "member" || project.lead_id === session.user.id);
  const first = starts.find((s) => s.kind === "todo") ?? starts.find((s) => !isClosed(s.kind)) ?? states[0];
  const blank: Draft = { title: "", doc: null, state: first?.id ?? "", assignees: project.default_assignee ? [project.default_assignee] : [], priority: "none", start: "", due: "", labels: [], parent: null, estimate: null, cycle: "", milestone: "", modules: [], subs: [] };
  const today = useToday();
  const { plan } = usePlan(project);
  const { shape } = useShape(project);
  const templates = useTaskTemplates(project.id);
  const releases = (useReleaseNames().data ?? []).filter((r) => r.state === "open"), goals = useGoalNames().data ?? [];
  const [v, setV] = useState<Draft>(() => {
    const from = { ...blank, ...initial };
    // A draft can name a column or a person that's gone since.
    return { ...from, state: starts.some((s) => s.id === from.state) ? from.state : blank.state, assignees: from.assignees.filter((a) => people.some((p) => p.value === a)) };
  });
  // The editor starts again for another one.
  const [turn, setTurn] = useState(0);
  const [another, setAnother] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const up = useRef<HTMLButtonElement>(null);
  // Pictures wait here until there's a task to hold them.
  const pictures = useRef(new Map<string, { id: string; data: string; file: File }>());
  // Leaving a draft behind only makes sense once.
  const kept = useRef<string | null>(draft ?? null);
  const typed = !!v.title.trim() || !isBlank(v.doc);
  // Added, discarded or already kept: nothing is left to save when the window goes away.
  const over = useRef(false);
  const leaving = useRef(false);
  const now = useRef({ v, was: v, typed, save: async (): Promise<string | null> => null });

  async function add() {
    if (busy) return;
    if (!v.title.trim()) return setError("Title required");
    setBusy(true);
    setError("");
    try {
      const id = await newTask(sb, ws.id, { project_id: project.id, title: v.title.trim(), ...(v.state ? { state_id: v.state } : {}), assignees: v.assignees, priority: v.priority, start_on: v.start || null, due_at: v.due || null, labels: v.labels, parent_id: v.parent?.id ?? null, estimate: v.estimate, cycle_id: cycles.some((c) => c.value === v.cycle) ? v.cycle : null, milestone_id: plan.milestones.some((m) => m.id === v.milestone) ? v.milestone : null, modules: v.modules, ...(releases.some((r) => r.id === v.release) ? { release_id: v.release } : {}), ...(v.shared ? { shared: true } : {}), ...(shape.types.length ? { type_id: type?.id, fields: v.fields ?? {} } : {}), ...(v.doc ? { doc: v.doc } : {}) });
      const toward = goals.filter((g) => v.goals?.includes(g.id));
      const linked = toward.length ? await sb.from("goal_tasks").insert(toward.map((g) => ({ goal_id: g.id, workspace_id: ws.id, task_id: id }))) : null;
      if (linked?.error) notify(plainError(linked.error.message, "Couldn't add it to the goal"));
      const subs = v.subs.length ? await sb.rpc("task_add_subs", { p_task: id, p_subs: v.subs }) : null;
      if (subs?.error) notify(plainError(subs.error.message, "Couldn't add the subtasks"));
      // The task is there now. A picture that doesn't make it is said, and nothing else is lost.
      const failed = (await Promise.all(picturesIn(v.doc).flatMap((p) => { const pic = pictures.current.get(p); return pic ? [savePictureOf(sb, ws.id, id, pic.file, pic).then(() => null, (e: unknown) => plainError(e, "Couldn't add a picture"))] : []; }))).filter((x) => x !== null);
      if (failed.length) notify(failed[0]!);
      if (kept.current) { await sb.from("task_drafts").delete().eq("id", kept.current); kept.current = null; }
      if (another) {
        notify("Task added");
        const next = { ...v, title: "", doc: null, subs: [], shared: false };
        setV(next);
        now.current.was = next;
        pictures.current.clear();
        setTurn(turn + 1);
        setBusy(false);
      }
      if (!another) over.current = true;
      onMade(another ? "" : id);
    } catch (e) {
      setError(saveError(e));
      setBusy(false);
    }
  }
  /** Closed with the X, Escape or a click outside: what was typed stays in Drafts. */
  async function leave() {
    if (busy || leaving.current) return;
    if (!typed) return onClose();
    leaving.current = true;
    const lost = picturesIn(v.doc).length;
    const e = await save();
    leaving.current = false;
    if (e) return setError(e);
    over.current = true;
    const id = kept.current!;
    notify(lost ? "Saved in Drafts, without its pictures" : "Saved in Drafts", { label: "Delete draft", run: () => void sb.from("task_drafts").delete().eq("id", id).then(() => {}) });
    onClose();
  }
  /** Keeps what was typed as a draft. Gives back what went wrong, if anything. */
  async function save(): Promise<string | null> {
    const id = kept.current ?? crypto.randomUUID();
    const row = { workspace_id: ws.id, project_id: project.id, data: { ...v, title: v.title.trim(), doc: withoutPictures(v.doc) } };
    const { error: e } = await withRetry(() => (kept.current ? sb.from("task_drafts").update({ project_id: row.project_id, data: row.data }).eq("id", id) : sb.from("task_drafts").insert({ id, ...row })));
    if (e) return plainError(e.message, "Couldn't save the draft");
    kept.current = id;
    return null;
  }
  useEffect(() => { now.current = { ...now.current, v, typed, save }; });
  useEffect(() => {
    const at = now;
    // The Back button closes the page without closing the window first.
    const unsaved = () => !over.current && at.current.typed && at.current.v !== at.current.was;
    const warn = (e: BeforeUnloadEvent) => { if (unsaved()) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); if (unsaved()) void at.current.save().then((e) => notify(e ?? "Saved in Drafts")); };
  }, []);
  async function discard() {
    over.current = true;
    if (kept.current) await sb.from("task_drafts").delete().eq("id", kept.current);
    onClose();
  }
  const cycles = openCycles(plan, today);
  const type = typeOf(shape.types, v.type);
  const kinds = shape.types.filter((t) => !t.is_off || t.id === type?.id);
  /** Fills in what the template says. What it leaves open stays as it was. */
  function use(id: string) {
    const s = templates.data?.find((t) => t.id === id)?.data;
    if (!s) return;
    const known = (s.assignees ?? []).filter((a) => people.some((p) => p.value === a));
    setV({ ...v, title: s.title, doc: s.doc ?? null, priority: (s.priority as Priority) ?? "none", assignees: known.length ? known : v.assignees, labels: s.labels ?? [], estimate: s.estimate ?? null, start: s.start_in == null ? "" : addDays(today, s.start_in), due: s.due_in == null ? "" : addDays(today, s.due_in), modules: s.modules ?? [], milestone: s.milestone ?? "", subs: s.subs ?? [], shared: !!s.shared, type: s.type, fields: s.fields });
    setTurn(turn + 1);
  }
  return (
    <Modal
      title={`New task in ${project.name}`}
      wide
      submit
      locked={busy}
      onClose={() => void leave()}
      footer={
        <>
          <label className="mr-auto flex items-center gap-2 text-[13px] text-muted"><Checkbox label="Add another after this one" checked={another} onChange={() => setAnother(!another)} /> Add another</label>
          <Button variant="ghost" onClick={() => void discard()}>{typed ? "Discard" : "Cancel"}</Button>
          <Button busy={busy} onClick={() => void add()}>Add task</Button>
        </>
      }
    >
      <div className="space-y-4">
        {templates.data?.length ? <Select key={`from${turn}`} ariaLabel="Use a template" placeholder="Use a template" value="" onChange={use} options={templates.data.map((t) => ({ value: t.id, label: t.name }))} /> : null}
        <Input key={`title${turn}`} aria-label="Title" placeholder="Title" autoFocus maxLength={300} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} className="!h-9 !text-[15px] font-medium" />
        <div className="max-h-[40vh] overflow-y-auto rounded-md bg-panel shadow-input focus-within:shadow-focus">
          <RichEditor
            key={turn}
            doc={v.doc}
            label="Description"
            placeholder="Add a description. Type / for headings, lists and more."
            people={people}
            className="min-h-24 px-2.5 py-2"
            onChange={(doc) => setV((now) => ({ ...now, doc }))}
            onSubmit={() => void add()}
            onPicture={async (file) => { const id = crypto.randomUUID(); const data = await smallJpeg(file); keepPicture(id, data); pictures.current.set(id, { id, data, file }); return id; }}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {kinds.length > 1 ? <Field label="Type"><Select ariaLabel="Type" value={type?.id ?? ""} onChange={(to) => setV({ ...v, type: to })} options={kinds.map((t) => ({ value: t.id, label: t.name, hint: t.about || undefined }))} /></Field> : null}
          <Field label="Status"><Select ariaLabel="Status" value={v.state} onChange={(state) => setV({ ...v, state })} options={starts.map((s) => ({ value: s.id, label: s.name }))} /></Field>
          <Field label="Priority"><Select ariaLabel="Priority" value={v.priority} onChange={(p) => setV({ ...v, priority: p as Priority })} options={PRIORITIES.toReversed().map((p) => ({ value: p.value as string, label: p.label }))} /></Field>
          <Field label="Start date"><Input aria-label="Start date" type="date" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></Field>
          <Field label="Due date"><Input aria-label="Due date" type="date" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} /></Field>
          <Field label={unitLabel(project.estimate_in)}><EstimateInput unit={project.estimate_in} value={v.estimate} onChange={(estimate) => setV({ ...v, estimate })} /></Field>
          {plan.parts.includes("cycles") ? <Field label="Cycle"><Select ariaLabel="Cycle" value={cycles.some((c) => c.value === v.cycle) ? v.cycle : ""} onChange={(cycle) => setV({ ...v, cycle })} options={[{ value: "", label: "None" }, ...cycles]} /></Field> : null}
          {plan.parts.includes("milestones") ? <Field label="Milestone"><Select ariaLabel="Milestone" value={plan.milestones.some((m) => m.id === v.milestone) ? v.milestone : ""} onChange={(milestone) => setV({ ...v, milestone })} options={[{ value: "", label: "None" }, ...plan.milestones.map((m) => ({ value: m.id, label: m.name }))]} /></Field> : null}
          {releases.length ? <Field label="Release"><Select ariaLabel="Release" value={releases.some((r) => r.id === v.release) ? v.release! : ""} onChange={(release) => setV({ ...v, release })} options={[{ value: "", label: "None" }, ...releases.map((r) => ({ value: r.id, label: r.name }))]} /></Field> : null}
        </div>
        <div>
          <Several name="people" label="Assignees" empty="Nobody" placeholder="Find a teammate" picked={v.assignees} choices={mateChoices(people)} show={<Faces who={v.assignees} team={team} names />} onSave={async (assignees) => { setV((now) => ({ ...now, assignees })); return true; }} />
          <Several name="labels" label="Labels" empty="None" placeholder="Find or add a label" add picked={v.labels} choices={labels.map((l) => ({ value: l.name, label: l.name, look: <Badge tone={l.color}>{l.name}</Badge> }))} show={<span className="flex flex-wrap gap-1">{v.labels.map((l) => <Badge key={l} tone={labels.find((x) => x.name === l)?.color ?? "gray"}>{l}</Badge>)}</span>} onSave={async (l) => { setV((now) => ({ ...now, labels: l })); return true; }} />
          {plan.parts.includes("modules") ? <ModulesField plan={plan} picked={v.modules} onSave={async (modules) => { setV((now) => ({ ...now, modules })); return true; }} /> : null}
          {goals.length ? <GoalsField names={goals} picked={v.goals ?? []} onSave={async (picked) => { setV((now) => ({ ...now, goals: picked })); return true; }} /> : null}
          <Several name="parent" label="Parent task" empty="None" picked={v.parent ? [v.parent.id] : []} choices={[]} placeholder="" show={<span className="wrap-anywhere">{v.parent?.title}</span>} openWith={() => setPicking(true)} anchor={up} onSave={async () => true} />
          {picking ? <TaskPicker anchor={up} label="Find a parent task" not={session.user.id} onPick={(p) => setV({ ...v, parent: { id: p.id, title: p.title } })} onClear={v.parent ? () => setV({ ...v, parent: null }) : undefined} onClose={() => setPicking(false)} /> : null}
        </div>
        {fieldsFor(shape.fields, type?.id ?? null).length ? (
          // Enter in one of these keeps its value, and doesn't add the task yet.
          <div role="group" aria-label="Fields" onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}>
            <FieldRows key={turn} t={{ title: v.title, type_id: type?.id ?? null, state_id: v.state, priority: v.priority, estimate: v.estimate, start_on: v.start || null, due_at: v.due || null, created_at: today, done_at: null, fields: v.fields ?? {} }} shape={shape} states={states} team={team} people={people} today={today} save={async (key, value) => { setError(""); setV((now) => { const fields = { ...now.fields }; if (value === null) delete fields[key]; else fields[key] = value; return { ...now, fields }; }); return true; }} />
          </div>
        ) : null}
        {v.shared || hasClient(project) ? <label className="flex items-center gap-2 text-[13px]"><Switch label="Visible to client" on={!!v.shared} onChange={(shared) => setV({ ...v, shared })} /> Visible to client</label> : null}
        <SubSeeds subs={v.subs} onChange={(subs) => setV({ ...v, subs })} />
        {project.private ? <p className="flex items-center gap-1.5 text-[12px] text-muted"><Lock size={12} /> Only this project&apos;s members can be assigned</p> : null}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** A title typed in a list can't fill in a required field, so the whole window opens with what's there already. */
export const needsMore = (e: unknown) => e instanceof Error && / is required$/.test(e.message);
export function draftOf(title: string, values: Record<string, unknown> = {}): Partial<Draft> {
  const text = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : undefined);
  const draft: Partial<Draft> = { title, state: text("state_id"), priority: text("priority") as Priority | undefined, assignees: values.assignees as string[] | undefined, labels: values.labels as string[] | undefined, start: text("start_on"), due: text("due_at"), cycle: text("cycle_id"), milestone: text("milestone_id"), modules: values.modules as string[] | undefined, type: text("type_id"), fields: values.fields as Record<string, unknown> | undefined };
  return Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== undefined));
}

/** The same window from outside the project's page, like for a draft. */
export function NewTaskIn({ project, ...rest }: { project: string; initial?: Partial<Draft>; draft?: string; onClose: () => void; onMade: (id: string) => void }) {
  const { sb } = useApp();
  const rec = useLoad(async () => {
    const [p, states] = await Promise.all([sb.from("projects").select(PROJECT).eq("id", project).maybeSingle(), loadStates(sb, project)]);
    if (p.error || !p.data) throw new Error(p.error?.message ?? "Project not found");
    return { project: p.data as unknown as Project, states };
  }, `new-task:${project}`);
  const { team, people, ready } = useProjectPeople(rec.data?.project);
  const labels = useTaskLabels(project);
  if (!rec.data || !ready) return <Modal title="New task" onClose={rest.onClose}>{rec.error ? <ErrorNote message={rec.error} /> : <Loading />}</Modal>;
  return <NewTask project={rec.data.project} states={rec.data.states} team={team} people={people} labels={labels.rows} {...rest} />;
}

export const draftFrom = (l: { title?: string; description?: string; priority?: string; assignee?: string; start_on?: string; due_at?: string }): Partial<Draft> => ({
  ...(l.title ? { title: l.title } : {}), ...(l.description ? { doc: plainDoc(l.description) } : {}), ...(l.priority ? { priority: l.priority as Priority } : {}), ...(l.assignee ? { assignees: [l.assignee] } : {}), ...(l.start_on ? { start: l.start_on } : {}), ...(l.due_at ? { due: l.due_at } : {}),
});
