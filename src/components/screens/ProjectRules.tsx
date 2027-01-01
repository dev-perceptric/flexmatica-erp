"use client";

import { PlanNeeded, usePlanHas } from "../PlanBits";
import { useRef, useState } from "react";
import { ChoiceMenu, type Choice } from "../CellPicker";
import { useSlackReady } from "../Db";
import { askConfirm } from "../Dialogs";
import { ArrowDown, ArrowUp, Copy, History, MoreHorizontal, Pencil, Plus, Trash } from "../Icons";
import { countOf } from "../ListTools";
import { Modal } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { Select } from "../Select";
import { Badge, Button, Checkbox, ErrorNote, Field, IconButton, Input, Loading, must, Segmented, Switch, TextArea, timeAgo, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { hostOf, pathOf } from "@/lib/events";
import { codeOf, isClosed, PRIORITIES, type Mate } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { ACTIONS, PULL_TRIGGERS, ruleProblem, ruleText, TRIGGERS, type Action, type Condition, type Do, type FlowState, type Rule, type TaskField, type Trigger, type Words } from "@/lib/rules";
import type { Shape } from "./fieldBits";
import { usePlan } from "./planBits";
import type { Project } from "./projectBits";
import { saveError } from "./shared";
import { mateChoices, nameIn, useTaskLabels, type Label } from "./taskBits";
import { useIntegrations } from "./useIntegrations";

type Draft = Omit<Rule, "id" | "position">;
type Listed = Rule & { last?: { problem: string | null; created_at: string } };
const EMPTY: Draft = { name: "", is_on: true, trigger: "created", days: null, any_of: false, conditions: [], actions: [{ do: "assign", how: "add", people: [] }] };

/** What happens by itself in a project: its automations with their log, and tasks nobody needs any more. */
export function ProjectRules({ project: p, shape, states, team, people, onChanged }: { project: Project; shape: Shape; states: FlowState[]; team: Mate[]; people: Mate[]; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const has = usePlanHas("rules");
  const list = useLoad(async () => {
    const rules = must(await sb.from("task_rules").select("id, name, is_on, trigger, days, any_of, conditions, actions, position, rule_runs(problem, created_at)").eq("project_id", p.id).order("position").order("created_at").order("id", { referencedTable: "rule_runs", ascending: false }).limit(1, { referencedTable: "rule_runs" })) as (Rule & { rule_runs: { problem: string | null; created_at: string }[] })[];
    return rules.map(({ rule_runs: [last], ...r }): Listed => ({ ...r, last }));
  }, `rules:${p.id}`);
  const admin = ws.role !== "member";
  const hooks = useLoad(async () => (admin ? (must(await sb.from("hooks").select("id, url").eq("workspace_id", ws.id).eq("kind", "web").order("created_at")) as { id: string; url: string }[]).map((h) => ({ id: h.id, name: `${hostOf(h.url)}${pathOf(h.url)}` })) : []), `${ws.id}:rule-hooks:${admin}`);
  const scripts = useLoad(async () => must(await sb.from("scripts").select("id, name").eq("workspace_id", ws.id).order("name")) as { id: string; name: string }[], `${ws.id}:script-names`);
  const { plan } = usePlan(p);
  const labels = useTaskLabels(p.id);
  const [edit, setEdit] = useState<{ was: Rule | null; from: Draft } | null>(null);
  const [log, setLog] = useState<Rule | null>(null);
  // One that isn't theirs to see is still there.
  const words: Words = { scripts: scripts.data ?? [], states, types: shape.types, fields: shape.fields, people: (id) => nameIn(team, id), milestones: plan.milestones, modules: plan.modules, hooks: admin ? (hooks.data ?? []) : [] };
  const wordsFor = (r: Draft): Words => (admin ? words : { ...words, hooks: r.actions.flatMap((a) => (a.hook ? [{ id: a.hook, name: "another app" }] : [])) });
  const rules = list.data ?? [];
  async function put(run: () => PromiseLike<{ error: { message: string } | null }>, said?: string) {
    const { error } = await withRetry(run);
    if (error) notify(plainError(error.message, "Couldn't save"));
    else if (said) notify(said);
    list.reload();
  }
  async function move(i: number, by: number) {
    const ids = rules.map((r) => r.id), [id] = ids.splice(i, 1);
    ids.splice(i + by, 0, id!);
    const all = await Promise.all(ids.map((x, n) => withRetry(() => sb.from("task_rules").update({ position: n + 1 }).eq("id", x))));
    const bad = all.find((r) => r.error);
    if (bad) notify(plainError(bad.error!.message, "Couldn't save the order"));
    list.reload();
  }
  async function remove(r: Rule) {
    if (await askConfirm(`Delete “${r.name}”?`, { body: "Its log goes with it. What it did to tasks stays.", ok: "Delete", danger: true })) await put(() => sb.from("task_rules").delete().eq("id", r.id), "Automation deleted");
  }
  return (
    <>
      <FieldGroup id="project:rules" title="Automations" count={rules.length || undefined}>
        <div className="space-y-2 px-2 pt-1">
          {list.error ? <ErrorNote message={list.error} /> : !list.data ? <Loading /> : !rules.length ? <p className="text-[12px] text-muted">Let the project do small things by itself, like assigning a new task or adding a comment when one is done.</p> : (
            <ul className="divide-y divide-line-light">
              {rules.map((r, i) => (
                <li key={r.id} className="flex items-start gap-3 py-2.5 text-[13px]">
                  <Switch label={`${r.name} on`} on={r.is_on} onChange={(is_on) => void put(() => sb.from("task_rules").update({ is_on }).eq("id", r.id))} />
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className="block font-medium">{r.name}</span>
                    <span className="block text-[12px] text-muted">{ruleText(r, wordsFor(r))}</span>
                    {r.last?.problem ? <span className="block text-[12px] text-danger">Failed {timeAgo(r.last.created_at)}: {r.last.problem}</span> : r.last ? <span className="block text-[12px] text-faint">Last ran {timeAgo(r.last.created_at)}</span> : null}
                  </span>
                  <Menu label={`Actions for ${r.name}`} icon={<MoreHorizontal size={14} />} items={[
                    { label: "Edit", icon: <Pencil size={14} />, onClick: () => setEdit({ was: r, from: r }) },
                    { label: "Log", icon: <History size={14} />, onClick: () => setLog(r) },
                    { label: "Make a copy", icon: <Copy size={14} />, onClick: () => setEdit({ was: null, from: { ...r, name: `${r.name} copy`.slice(0, 80) } }) },
                    ...(i ? [{ label: "Run earlier", icon: <ArrowUp size={14} />, onClick: () => void move(i, -1) }] : []),
                    ...(i < rules.length - 1 ? [{ label: "Run later", icon: <ArrowDown size={14} />, onClick: () => void move(i, 1) }] : []),
                    { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove(r) },
                  ]} />
                </li>
              ))}
            </ul>
          )}
          {has ? <Button variant="ghost" onClick={() => setEdit({ was: null, from: EMPTY })}><Plus size={13} /> Add automation</Button> : <PlanNeeded part="rules">{rules.length ? "These automations are resting." : "Automations do the small things for you."}</PlanNeeded>}
        </div>
      </FieldGroup>
      <OldTasks project={p} states={states} onChanged={onChanged} />
      {edit ? <RuleForm ws={ws.id} project={p} was={edit.was} from={edit.from} next={rules.length + 1} words={wordsFor(edit.from)} labels={labels.rows} people={people} client={p.parts} onClose={() => setEdit(null)} onDone={() => { setEdit(null); list.reload(); }} /> : null}
      {log ? <RuleLog rule={log} onClose={() => setLog(null)} /> : null}
    </>
  );
}

const MONTHS = [{ value: 0, label: "Never" }, ...[1, 2, 3, 6, 12].map((n) => ({ value: n, label: `After ${countOf(n, "months")}` }))];
const monthsWith = (n: number | null) => (n && !MONTHS.some((m) => m.value === n) ? [...MONTHS, { value: n, label: `After ${countOf(n, "months")}` }] : MONTHS);
function OldTasks({ project: p, states, onChanged }: { project: Project; states: FlowState[]; onChanged: () => void }) {
  const { sb } = useApp();
  async function put(patch: Partial<Pick<Project, "archive_after" | "close_after" | "close_to">>) {
    const { error } = await withRetry(() => sb.from("projects").update(patch).eq("id", p.id));
    notify(error ? plainError(error.message, "Couldn't save") : "Saved");
    onChanged();
  }
  const ends = states.filter((s) => isClosed(s.kind));
  const usual = ends.find((s) => s.kind === "cancelled") ?? ends[0];
  return (
    <FieldGroup id="project:old" title="Old tasks">
      <div className="grid gap-3 px-2 py-1 sm:grid-cols-2">
        <Field label="Archive closed tasks"><Select key={`a${p.archive_after}`} ariaLabel="Archive closed tasks" value={p.archive_after ?? 0} onChange={(n) => void put({ archive_after: n || null })} options={monthsWith(p.archive_after)} /></Field>
        <Field label="Close open tasks nobody touched"><Select key={`c${p.close_after}`} ariaLabel="Close open tasks nobody touched" value={p.close_after ?? 0} onChange={(n) => void put({ close_after: n || null })} options={monthsWith(p.close_after)} /></Field>
        {p.close_after ? <Field label="They go to"><Select key={`t${p.close_to}`} ariaLabel="They go to" value={p.close_to ?? usual?.id ?? ""} onChange={(close_to) => void put({ close_to })} options={ends.map((s) => ({ value: s.id, label: s.name }))} /></Field> : null}
      </div>
      {p.close_after && p.parts.includes("flow") && states.some((s) => s.yes_to) ? <p className="px-2 pb-1 text-[12px] text-muted">Tasks that wait for an approval, or need one to get there, stay open.</p> : null}
    </FieldGroup>
  );
}

type Run = { id: number; problem: string | null; created_at: string; tasks: { title: string; number: number | null; projects: { key: string } | null } | null };
function RuleLog({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const { sb } = useApp();
  const runs = useLoad(async () => must(await sb.from("rule_runs").select("id, problem, created_at, tasks(title, number, projects(key))").eq("rule_id", rule.id).order("id", { ascending: false }).limit(100)) as unknown as Run[], `rule-runs:${rule.id}`);
  return (
    <Modal title={`Log of ${rule.name}`} onClose={onClose} footer={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {runs.error ? <ErrorNote message={runs.error} /> : !runs.data ? <Loading /> : !runs.data.length ? <p className="text-[13px] text-muted">It hasn&apos;t run yet.</p> : (
        <ul className="divide-y divide-line-light text-[13px]">
          {runs.data.map((r) => (
            <li key={r.id} className="py-2">
              <span className="flex flex-wrap items-baseline gap-x-2"><span className="min-w-0 flex-1 wrap-anywhere">{r.tasks && codeOf(r.tasks) ? <span className="mr-2 text-faint tabular-nums">{codeOf(r.tasks)}</span> : null}{r.tasks?.title ?? "A task in the trash"}</span><Badge tone={r.problem ? "red" : "green"}>{r.problem ? "Failed" : "Done"}</Badge><span className="text-[12px] text-faint">{timeAgo(r.created_at)}</span></span>
              {r.problem ? <span className="block text-[12px] text-danger wrap-anywhere">{r.problem}</span> : null}
            </li>
          ))}
        </ul>
      )}
      <p className="pt-3 text-[12px] text-muted">The last 100 runs of the past 60 days.</p>
    </Modal>
  );
}

const FIELDS: { value: string; label: string }[] = [{ value: "state", label: "Status" }, { value: "priority", label: "Priority" }, { value: "assignee", label: "Assignee" }, { value: "label", label: "Label" }, { value: "creator", label: "Created by" }];
const asks = (f: TaskField) => ["choice", "choices", "people", "yes"].includes(f.kind);
type Around = { words: Words; labels: Label[]; people: Mate[] };
/** The values a condition on this field can look for. */
function valuesOf(field: string, { words: w, labels, people }: Around): Choice[] {
  const none = { value: "", label: "Empty", look: <span className="text-muted">Empty</span> };
  const plain = (all: { id: string; name: string }[]) => all.map((x) => ({ value: x.id, label: x.name, look: <span className="wrap-anywhere">{x.name}</span> }));
  if (field === "state") return plain(w.states);
  if (field === "type") return plain(w.types);
  if (field === "priority") return PRIORITIES.map((p) => ({ value: p.value, label: p.label, look: <Badge tone={p.tone}>{p.label}</Badge> }));
  if (field === "creator") return [...mateChoices(people), none];
  if (field === "assignee") return [none, ...mateChoices(people)];
  if (field === "label") return [none, ...labels.map((l) => ({ value: l.name, label: l.name, look: <Badge tone={l.color}>{l.name}</Badge> }))];
  const f = w.fields.find((x) => x.id === field);
  if (f?.kind === "people") return [none, ...mateChoices(people)];
  if (f?.kind === "yes") return [{ value: "true", label: "Yes", look: <span>Yes</span> }];
  return f ? [none, ...f.options.map((o) => ({ value: o.id, label: o.name, look: <Badge tone={o.color}>{o.name}</Badge> }))] : [];
}

/** Several values behind one button. */
export function Values({ label, choices, picked, empty = "Pick", onAdd, onChange }: { label: string; choices: Choice[]; picked: string[]; empty?: string; onAdd?: boolean; onChange: (v: string[]) => void }) {
  const at = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const all = [...choices, ...picked.filter((v) => !choices.some((c) => c.value === v)).map((v) => ({ value: v, label: onAdd ? v : "Deleted", look: <span className={onAdd ? "" : "text-warning"}>{onAdd ? v : "Deleted"}</span> }))];
  return (
    <>
      <button ref={at} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="min-h-8 w-full rounded-md bg-panel px-2.5 py-1 text-left text-[13px] shadow-input outline-none focus-visible:shadow-focus">
        {picked.length ? <span className="flex flex-wrap items-center gap-1.5">{all.filter((c) => picked.includes(c.value)).map((c) => <span key={c.value}>{c.look}</span>)}</span> : <span className="text-faint">{empty}</span>}
      </button>
      {open ? <ChoiceMenu anchor={at} label={label} multi choices={all} picked={picked} onPick={(v) => onChange(picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v])} onAdd={onAdd ? (v) => onChange([...picked, v.trim()]) : undefined} onClose={() => setOpen(false)} onTab={() => setOpen(false)} /> : null}
    </>
  );
}

function RuleForm({ ws, project, was, from, next, client, onClose, onDone, ...around }: Around & { ws: string; project: Project; was: Rule | null; from: Draft; next: number; client: string[]; onClose: () => void; onDone: () => void }) {
  const { sb, ws: agency } = useApp();
  const w = around.words;
  const [r, setR] = useState<Draft>(() => ({ name: from.name, is_on: from.is_on, trigger: from.trigger, days: from.days, any_of: from.any_of, conditions: from.conditions, actions: from.actions }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const git = useLoad(async () => (must(await sb.from("github").select("workspace_id").eq("workspace_id", ws)) as unknown[]).length > 0, `${ws}:github:on`).data || from.trigger.startsWith("pull_");
  const typed = w.types.length > 0;
  const fields = [...FIELDS, ...(typed ? [{ value: "type", label: "Type" }] : []), ...w.fields.filter(asks).map((f) => ({ value: f.id, label: f.name }))];
  const can: Partial<Record<Do, boolean>> = { type: typed, field: w.fields.some((f) => f.kind !== "formula"), cycle: client.includes("cycles"), milestone: w.milestones.length > 0, module: w.modules.length > 0, script: agency.role !== "member" && !!w.scripts?.length, webhook: agency.role !== "member" && w.hooks.length > 0 };
  const cond = (i: number, patch: Partial<Condition>) => setR({ ...r, conditions: r.conditions.map((c, x) => (x === i ? { ...c, ...patch } : c)) });
  const act = (i: number, a: Action) => setR({ ...r, actions: r.actions.map((b, x) => (x === i ? a : b)) });
  const drop = <T,>(list: T[], i: number) => list.filter((_, x) => x !== i);
  async function save() {
    if (busy) return;
    const bad = ruleProblem(r);
    if (bad) return setError(bad);
    setBusy(true);
    const row = { ...r, name: r.name.trim(), days: r.trigger === "due" ? (r.days ?? 0) : null };
    const { error: e } = await (was ? sb.from("task_rules").update(row).eq("id", was.id) : sb.from("task_rules").insert({ workspace_id: ws, project_id: project.id, position: next, ...row }));
    setBusy(false);
    if (e) return setError(saveError(e.message));
    notify("Automation saved");
    onDone();
  }
  const near = r.days ?? 0;
  return (
    <Modal title={was ? "Edit automation" : "New automation"} wide submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save automation</Button></>}>
      <div className="space-y-5">
        <Field label="Name"><Input aria-label="Name" autoFocus maxLength={80} placeholder="Tell the lead about urgent tasks" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} /></Field>
        <div className="space-y-2">
          <Field label="When"><Select ariaLabel="When" value={r.trigger} onChange={(trigger: Trigger) => setR({ ...r, trigger, days: trigger === "due" ? (r.days ?? 1) : null })} options={git ? [...TRIGGERS, ...PULL_TRIGGERS] : TRIGGERS} /></Field>
          {r.trigger === "due" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Select ariaLabel="How near" value={near === 0 ? "on" : near > 0 ? "before" : "after"} onChange={(v) => setR({ ...r, days: v === "on" ? 0 : (v === "before" ? 1 : -1) * (Math.abs(near) || 1) })} options={[{ value: "before", label: "Before the due date" }, { value: "on", label: "On the due date" }, { value: "after", label: "After the due date" }]} />
              {near === 0 ? null : <Input aria-label="Days" type="number" min={1} max={365} value={Math.abs(near)} onChange={(e) => setR({ ...r, days: Math.sign(near) * Math.min(365, Math.max(1, parseInt(e.target.value, 10) || 1)) })} />}
            </div>
          ) : null}
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] text-muted">Only if</p>
            {r.conditions.length > 1 ? <Segmented value={r.any_of ? "any" : "all"} onChange={(v) => setR({ ...r, any_of: v === "any" })} options={[{ value: "all", label: "All are true" }, { value: "any", label: "Any is true" }]} /> : null}
          </div>
          {r.conditions.map((c, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] items-start gap-2 border-b border-line-light pb-2 sm:grid-cols-[150px_100px_1fr_auto]">
              <Select className="max-sm:col-span-2" ariaLabel={`Condition ${i + 1}`} value={c.field} onChange={(field) => cond(i, { field, values: [] })} options={fields.some((f) => f.value === c.field) ? fields : [...fields, { value: c.field, label: "Deleted field" }]} />
              <Select className="max-sm:col-span-2" ariaLabel={`Is or is not ${i + 1}`} value={c.not ? "not" : "is"} onChange={(v) => cond(i, { not: v === "not" })} options={[{ value: "is", label: "is" }, { value: "not", label: "is not" }]} />
              <Values label={`Values ${i + 1}`} choices={valuesOf(c.field, around)} picked={c.values} onChange={(values) => cond(i, { values })} />
              <IconButton label={`Remove condition ${i + 1}`} align="end" className="size-8 hover:!text-danger" onClick={() => setR({ ...r, conditions: drop(r.conditions, i) })}><Trash size={13} /></IconButton>
            </div>
          ))}
          <Button variant="ghost" disabled={r.conditions.length >= 20} onClick={() => setR({ ...r, conditions: [...r.conditions, { field: "state", not: false, values: [] }] })}><Plus size={13} /> Add condition</Button>
        </div>
        <div className="space-y-2">
          <p className="text-[12px] text-muted">Then</p>
          {r.actions.map((a, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] items-start gap-2 border-b border-line-light pb-2 sm:grid-cols-[210px_1fr_auto]">
              <Select className="max-sm:col-span-2" ariaLabel={`Action ${i + 1}`} value={a.do} onChange={(to) => act(i, start(to))} options={ACTIONS.filter((x) => can[x.value] !== false || x.value === a.do)} />
              <ActionInput a={a} n={i + 1} set={(x) => act(i, x)} {...around} />
              <IconButton label={`Remove action ${i + 1}`} align="end" className="size-8 hover:!text-danger" disabled={r.actions.length < 2} onClick={() => setR({ ...r, actions: drop(r.actions, i) })}><Trash size={13} /></IconButton>
            </div>
          ))}
          <Button variant="ghost" disabled={r.actions.length >= 20} onClick={() => setR({ ...r, actions: [...r.actions, start("comment")] })}><Plus size={13} /> Add action</Button>
        </div>
        {ruleProblem({ ...r, name: "x" }) ? null : <p className="rounded-lg bg-canvas px-3 py-2 text-[13px] wrap-anywhere">{ruleText(r, w)}</p>}
        <p className="text-[12px] text-muted">Automations run in the order of the list, and never set off each other.</p>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** An action as it starts, before anything is picked for it. */
const start = (to: Do): Action => ({ do: to, ...(to === "assign" ? { how: "add" as const, people: [] } : to === "labels" ? { how: "add" as const, labels: [] } : to === "due" ? { in: 3 } : to === "shared" ? { on: true } : to === "comment" ? { text: "" } : {}) });
const TOKENS = ["{task}", "{code}", "{project}", "{status}", "{due}"];
function ActionInput({ a, n, set, words: w, labels, people }: Around & { a: Action; n: number; set: (a: Action) => void }) {
  const one = (list: { id: string; name: string }[], value: string | undefined, key: "to" | "hook" | "field" | "script", what: string) => <Select ariaLabel={`${what} ${n}`} placeholder={what} value={value ?? ""} onChange={(v) => set(key === "field" ? { do: "field", field: v } : { ...a, [key]: v })} options={[...list.map((x) => ({ value: x.id, label: x.name })), ...(value && !list.some((x) => x.id === value) ? [{ value, label: "Deleted" }] : [])]} />;
  const how = (options: { value: NonNullable<Action["how"]>; label: string }[]) => <Select ariaLabel={`How ${n}`} value={a.how ?? "add"} onChange={(h) => set({ ...a, how: h })} options={options} />;
  const mates = [{ value: "lead", label: "Project lead", look: <span>Project lead</span> }, { value: "creator", label: "Whoever added it", look: <span>Whoever added it</span> }, ...mateChoices(people)];
  switch (a.do) {
    case "state": return one(w.states, a.to, "to", "Column");
    case "type": return one(w.types, a.to, "to", "Type");
    case "milestone": return one(w.milestones, a.to, "to", "Milestone");
    case "module": return one(w.modules, a.to, "to", "Module");
    case "script": return one(w.scripts ?? [], a.script, "script", "Script");
    case "webhook": return one(w.hooks, a.hook, "hook", "Web address");
    case "priority": return <Select ariaLabel={`Priority ${n}`} placeholder="Priority" value={a.to ?? ""} onChange={(to) => set({ ...a, to })} options={PRIORITIES.toReversed().map((p) => ({ value: p.value as string, label: p.label }))} />;
    case "assign": return <div className="space-y-2">{how([{ value: "add", label: "Add" }, { value: "only", label: "Replace with" }, { value: "drop", label: "Take off" }])}<Values label={`People ${n}`} choices={mates} picked={a.people ?? []} empty="Pick people" onChange={(v) => set({ ...a, people: v })} /></div>;
    case "labels": return <div className="space-y-2">{how([{ value: "add", label: "Add" }, { value: "drop", label: "Take off" }])}<Values label={`Labels ${n}`} choices={labels.map((l) => ({ value: l.name, label: l.name, look: <Badge tone={l.color}>{l.name}</Badge> }))} picked={a.labels ?? []} empty="Pick or type labels" onAdd onChange={(v) => set({ ...a, labels: v })} /></div>;
    case "due": return <div className="space-y-2"><Select ariaLabel={`Due ${n}`} value={a.in === undefined ? "clear" : "in"} onChange={(v) => set(v === "in" ? { do: "due", in: 3 } : { do: "due", clear: true })} options={[{ value: "in", label: "Some days after it runs" }, { value: "clear", label: "Clear it" }]} />{a.in === undefined ? null : <Input aria-label={`Due days ${n}`} type="number" min={0} max={999} value={a.in} onChange={(e) => set({ do: "due", in: Math.min(999, Math.max(0, parseInt(e.target.value, 10) || 0)) })} />}</div>;
    case "cycle": return <Select ariaLabel={`Cycle ${n}`} value={a.clear ? "clear" : "in"} onChange={(v) => set(v === "in" ? { do: "cycle" } : { do: "cycle", clear: true })} options={[{ value: "in", label: "The running cycle" }, { value: "clear", label: "No cycle" }]} />;
    case "shared": return <Select ariaLabel={`Client ${n}`} value={a.on ? "on" : "off"} onChange={(v) => set({ do: "shared", on: v === "on" })} options={[{ value: "on", label: "Visible to client" }, { value: "off", label: "Hidden" }]} />;
    case "comment": return <div className="space-y-1"><TextArea aria-label={`Comment ${n}`} rows={3} maxLength={2000} placeholder="{code} is ready for review" value={a.text ?? ""} onChange={(e) => set({ ...a, text: e.target.value })} /><p className="text-[12px] text-muted">These are filled in: {TOKENS.join(" ")}</p></div>;
    case "archive": return <span className="flex min-h-8 items-center text-[12px] text-muted">Works on done and cancelled tasks</span>;
    case "field": {
      const f = w.fields.find((x) => x.id === a.field);
      return <div className="space-y-2">{one(w.fields.filter((x) => x.kind !== "formula"), a.field, "field", "Field")}{f ? <FieldInput f={f} v={a.value} n={n} people={people} set={(value) => set({ ...a, value })} /> : null}</div>;
    }
  }
}
/** The value a field is set to. Left empty, it's cleared. */
function FieldInput({ f, v, n, people, set }: { f: TaskField; v: unknown; n: number; people: Mate[]; set: (v: unknown) => void }) {
  const label = `Value ${n}`;
  if (f.kind === "choice") return <Select ariaLabel={label} value={typeof v === "string" ? v : ""} onChange={(x) => set(x || undefined)} options={[{ value: "", label: "Empty" }, ...f.options.map((o) => ({ value: o.id, label: o.name }))]} />;
  if (f.kind === "yes") return <Select ariaLabel={label} value={v === true ? "yes" : ""} onChange={(x) => set(x ? true : undefined)} options={[{ value: "yes", label: "Yes" }, { value: "", label: "No" }]} />;
  if (f.kind === "choices" || f.kind === "people") return <Values label={label} choices={f.kind === "people" ? mateChoices(people) : f.options.map((o) => ({ value: o.id, label: o.name, look: <Badge tone={o.color}>{o.name}</Badge> }))} picked={Array.isArray(v) ? (v as string[]) : []} empty="Empty" onChange={(x) => set(x.length ? x : undefined)} />;
  const number = f.kind === "number" || f.kind === "rating" || f.kind === "slider";
  return <Input aria-label={label} type={number ? "number" : f.kind === "date" ? "date" : "text"} {...(f.kind === "rating" ? { min: 1, max: 5, step: 1 } : f.kind === "slider" ? { min: 0, max: 10, step: 1 } : { step: "any" })} placeholder="Empty" value={v == null ? "" : String(v)} onChange={(e) => set(e.target.value === "" ? undefined : number ? Number(e.target.value) : e.target.value)} />;
}

const HEARS = [{ value: "task.created", label: "New tasks" }, { value: "task.moved", label: "Status changes" }, { value: "task.done", label: "Done tasks" }, { value: "task.commented", label: "Comments" }, { value: "task.request", label: "Client requests" }];
/** The Slack channel a project posts to. For owners and admins, once Slack is connected. */
export function ProjectSlack({ project: p }: { project: Project }) {
  const { sb, ws } = useApp();
  const ready = useSlackReady();
  const ask = useIntegrations();
  const rec = useLoad(async () => {
    const [hook, own] = await Promise.all([sb.from("hooks").select("problem").eq("workspace_id", ws.id).eq("kind", "slack").maybeSingle(), sb.from("project_slack").select("channel_id, channel_name, types, problem").eq("project_id", p.id).maybeSingle()]);
    if (hook.error || own.error) throw new Error((hook.error ?? own.error)!.message);
    return { hook: hook.data as { problem: string | null } | null, own: own.data as { channel_id: string; channel_name: string; types: string[]; problem: string | null } | null };
  }, `project-slack:${p.id}`);
  const lost = !rec.data?.hook || rec.data.hook.problem === "signed_out";
  const channels = useLoad(async () => { if (!rec.data || lost) return []; const r = await ask("slack_channels"); if (r.error) throw new Error(r.error); return r.channels ?? []; }, `${ws.id}:slack-channels:${!!rec.data && !lost}`);
  const own = rec.data?.own;
  const [busy, setBusy] = useState(false);
  if (!rec.data || (!ready && !rec.data.hook)) return null;
  async function put(channel: string, types: string[]) {
    if (busy) return;
    setBusy(true);
    const r = await ask("slack_project", { project: p.id, channel, types });
    setBusy(false);
    notify(r.error ?? (channel ? "Slack saved" : "This project no longer posts to Slack"));
    rec.reload();
  }
  const types = own?.types ?? HEARS.map((h) => h.value).filter((v) => v !== "task.moved");
  const known = own && !own.problem && !channels.data?.some((c) => c.id === own.channel_id) ? [{ id: own.channel_id, name: own.channel_name, private: false }] : [];
  return (
    <FieldGroup id="project:slack" title="Slack">
      <div className="space-y-3 px-2 py-1">
        {lost ? <p className="text-[12px] text-muted">{rec.data.hook ? "The sign-in to Slack has expired. Connect again" : "Connect Slack"} under Settings, Integrations. Then this project can post to a channel of its own.</p> : (
          <>
            <Field label="Channel"><Select key={`${own?.channel_id}${own?.problem}`} ariaLabel="Channel" disabled={busy} value={own && !own.problem ? own.channel_id : ""} onChange={(c) => void put(c, types)} options={[{ value: "", label: "None" }, ...[...known, ...(channels.data ?? [])].map((c) => ({ value: c.id, label: `#${c.name}${c.private ? " (private)" : ""}` }))]} /></Field>
            {channels.error ? <ErrorNote message={channels.error} /> : null}
            {own?.problem === "private" ? <p className="text-[12px] text-warning">Stopped when the project became private. Pick #{own.channel_name} again to keep posting there.</p> : own?.problem ? <p className="text-[12px] text-danger">#{own.channel_name} isn&apos;t available any more. Pick another channel.</p> : null}
            {own && !own.problem ? <div className="flex flex-wrap gap-x-4 gap-y-2 text-[13px]" role="group" aria-label="What it posts">{HEARS.map((h) => <label key={h.value} className="flex items-center gap-1.5"><Checkbox label={h.label} disabled={busy || (own.types.length === 1 && own.types[0] === h.value)} checked={own.types.includes(h.value)} onChange={(on) => void put(own.channel_id, on ? [...own.types, h.value] : own.types.filter((t) => t !== h.value))} />{h.label}</label>)}</div> : null}
            {p.private ? <p className="text-[12px] text-warning">This project is private. Everyone in the channel will see its tasks.</p> : null}
          </>
        )}
      </div>
    </FieldGroup>
  );
}
