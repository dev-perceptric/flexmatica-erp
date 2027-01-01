// Types, fields, allowed moves and automations: what the screens and tests share (docs/logic.md, section 40). The database keeps the
// rules (db/041_rules.sql).
import { FormulaError, work, type FormulaValue } from "./formula.ts";
import { isClosed, PRIORITIES, priorityOf, type State, type Tone } from "./projects.ts";
import { fmtNum } from "./format.ts";

export type TaskType = { id: string; name: string; color: Tone; about: string; level: number; position: number; is_default: boolean; is_off: boolean };
export type Kind = "text" | "number" | "choice" | "choices" | "yes" | "date" | "people" | "link" | "rating" | "slider" | "formula";
export type Option = { id: string; name: string; color: Tone };
export type TaskField = { id: string; name: string; kind: Kind; options: Option[]; formula: string; about: string; type_ids: string[]; required: boolean; is_off: boolean; position: number };
/** `icon` is a name FieldIcon knows. */
export const FIELD_KINDS: { value: Kind; label: string; icon: string; hint: string }[] = [
  { value: "text", label: "Text", icon: "type", hint: "A few words" },
  { value: "number", label: "Number", icon: "hash", hint: "An amount or a count" },
  { value: "choice", label: "Choice", icon: "tag", hint: "One from a list" },
  { value: "choices", label: "Several choices", icon: "tags", hint: "Any from a list" },
  { value: "yes", label: "Yes or no", icon: "toggle-left", hint: "A checkbox" },
  { value: "date", label: "Date", icon: "calendar", hint: "A day" },
  { value: "people", label: "People", icon: "users", hint: "Teammates" },
  { value: "link", label: "Link", icon: "link", hint: "A web address" },
  { value: "rating", label: "Rating", icon: "star", hint: "1 to 5 stars" },
  { value: "slider", label: "Slider", icon: "gauge", hint: "0 to 10" },
  { value: "formula", label: "Formula", icon: "square-function", hint: "Worked out from other fields" },
];
export const kindOf = (k: Kind) => FIELD_KINDS.find((x) => x.value === k)!;

/** The fields a task of this type has. */
export const fieldsFor = (fields: TaskField[], type: string | null) => fields.filter((f) => !f.is_off && (!f.type_ids.length || (!!type && f.type_ids.includes(type))));
/** Whether a task of type `a` can be inside one of type `b`. */
export const fitsIn = (a: TaskType | undefined, b: TaskType | undefined) => !a || !b || b.level > a.level || (a.level === 0 && b.level === 0);

type Task = { title: string; type_id: string | null; state_id: string | null; priority: string; estimate: number | null; start_on: string | null; due_at: string | null; created_at: string; done_at: string | null; fields: Record<string, unknown> };
type Around = { fields: TaskField[]; states: Pick<State, "id" | "name">[]; name: (id: string) => string; today: string; /** The agency's time zone: a moment counts for the day it was there. */ zone: string };
const days = new Map<string, Intl.DateTimeFormat>();
/** The day a moment was, in this time zone. A day stays that day. */
function dayIn(zone: string, at: string): string {
  if (at.length <= 10) return at;
  if (!days.has(zone)) days.set(zone, new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }));
  return days.get(zone)!.format(new Date(at));
}
/** What a formula comes to on this task. What's wrong is said in `problem`. */
export function formulaOf(f: Pick<TaskField, "formula">, t: Task, around: Around): { value: FormulaValue; problem: string | null } {
  const busy = new Set<string>();
  // Each answer is worked out once, however many formulas use it.
  const known = new Map<string, FormulaValue>();
  const of = (key: string): FormulaValue => {
    const day = (v: string | null) => (v ? { day: v.slice(0, 10) } : null);
    if (key === "title") return t.title;
    if (key === "status") return around.states.find((s) => s.id === t.state_id)?.name ?? null;
    if (key === "priority") return t.priority === "none" ? null : priorityOf(t.priority).label;
    if (key === "estimate") return t.estimate;
    if (key === "start") return day(t.start_on);
    if (key === "due") return day(t.due_at);
    if (key === "created") return day(dayIn(around.zone, t.created_at));
    if (key === "done") return day(t.done_at && dayIn(around.zone, t.done_at));
    const g = around.fields.find((x) => x.id === key);
    if (!g) throw new FormulaError("A field it uses was deleted");
    if (g.kind === "formula") {
      if (known.has(key)) return known.get(key)!;
      if (busy.has(key)) throw new FormulaError("A formula can't use its own answer");
      busy.add(key);
      try { const v = work(g.formula, of, around.today); known.set(key, v); return v; } finally { busy.delete(key); }
    }
    const v = t.fields[key];
    if (g.kind === "yes") return v === true;
    if (v == null) return null;
    if (g.kind === "date") return { day: String(v) };
    if (typeof v === "number") return v;
    return valueText(g, v, around.name);
  };
  try {
    return { value: work(f.formula, of, around.today), problem: null };
  } catch (e) {
    return { value: null, problem: e instanceof FormulaError ? e.message : "Can't work this out" };
  }
}

/** A value in words. Nothing in it is null. */
export function valueText(f: Pick<TaskField, "kind" | "options">, v: unknown, name: (id: string) => string): string | null {
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return null;
  const option = (id: unknown) => f.options.find((o) => o.id === id)?.name ?? null;
  if (f.kind === "choice") return option(v);
  if (f.kind === "choices") return (v as string[]).flatMap((x) => option(x) ?? []).join(", ") || null;
  if (f.kind === "people") return (v as string[]).map(name).join(", ");
  if (f.kind === "yes") return v === true ? "Yes" : null;
  return typeof v === "number" ? fmtNum(v) : String(v);
}
/** A formula's answer in words. */
export const answerText = (v: FormulaValue, day: (d: string) => string): string | null => (v === null || v === "" ? null : typeof v === "object" ? day(v.day) : typeof v === "boolean" ? (v ? "Yes" : "No") : typeof v === "number" ? fmtNum(v) : v);

// Moves -------------------------------------------------------------------------------------------------------------------

export type Move = { to: string; by: string[] };
export type FlowState = State & { no_new: boolean; moves: Move[]; yes_to: string | null; no_to: string | null; approvers: string[] };
/** Whether a column is behind this approval: where its yes leads, a finished column after both, or an open one on the way there. */
function behind(states: FlowState[], a: FlowState, x: FlowState): boolean {
  const yes = states.find((s) => s.id === a.yes_to);
  if (!yes || x.id === a.id) return false;
  if (x.id === yes.id) return true;
  if (x.id === a.no_to || x.position <= Math.max(a.position, yes.position) || x.kind === "cancelled") return false;
  return x.kind === "done" || (!isClosed(yes.kind) && !states.some((d) => d.kind === "done" && d.position >= yes.position && d.position <= x.position));
}
/** The approval a move would go around, if any. The same as approval_skipped in db/061_portal_care.sql. */
export function aroundApproval(states: FlowState[], from: string | null, to: FlowState): FlowState | undefined {
  const s = states.find((x) => x.id === from);
  if (from === to.id || s?.moves.some((m) => m.to === to.id)) return undefined;
  return states.find((a) => a.yes_to && a.id !== from && behind(states, a, to) && !(s && behind(states, a, s)));
}
/** The columns a task can go to from this one, for this person. The database says the same, with the reason. */
export function wayOut(states: FlowState[], from: string | null, on: boolean, me: string, manages: boolean): FlowState[] {
  const s = states.find((x) => x.id === from);
  if (!on || !s) return states;
  if (s.yes_to) return [s];
  if (!s.moves.length) return manages ? states : states.filter((x) => !aroundApproval(states, from, x));
  return states.filter((x) => x.id === s.id || s.moves.some((m) => m.to === x.id && (manages || !m.by.length || m.by.includes(me))));
}
/** Where a new task can start. Only a lead or an admin starts one where an approval leads. */
export const startsIn = (states: FlowState[], on: boolean, manages = true) => (on ? states.filter((s) => !s.no_new && (manages || !aroundApproval(states, null, s))) : states);

// Automations ---------------------------------------------------------------------------------------------------------------

export type Trigger = "created" | "changed" | "state" | "assigned" | "comment" | "due" | "pull_opened" | "pull_merged";
export const TRIGGERS: { value: Trigger; label: string }[] = [
  { value: "created", label: "A task is added" }, { value: "state", label: "The status changes" }, { value: "assigned", label: "The assignees change" }, { value: "changed", label: "Anything on a task changes" }, { value: "comment", label: "Someone comments" }, { value: "due", label: "The due date is near" },
];
/** Only where GitHub is connected. */
export const PULL_TRIGGERS: { value: Trigger; label: string }[] = [{ value: "pull_opened", label: "A pull request opens" }, { value: "pull_merged", label: "A pull request merges" }];
export type Condition = { field: string; not: boolean; values: string[] };
export type Do = "state" | "type" | "priority" | "assign" | "labels" | "due" | "cycle" | "milestone" | "module" | "shared" | "field" | "comment" | "archive" | "webhook" | "script";
export type Action = { do: Do; to?: string; how?: "add" | "only" | "drop"; people?: string[]; labels?: string[]; in?: number; clear?: boolean; on?: boolean; field?: string; value?: unknown; text?: string; hook?: string; script?: string };
export type Rule = { id: string; name: string; is_on: boolean; trigger: Trigger; days: number | null; any_of: boolean; conditions: Condition[]; actions: Action[]; position: number };
export const ACTIONS: { value: Do; label: string }[] = [
  { value: "state", label: "Move to a column" }, { value: "assign", label: "Change the assignees" }, { value: "priority", label: "Set the priority" }, { value: "labels", label: "Change the labels" }, { value: "due", label: "Set the due date" }, { value: "comment", label: "Add a comment" },
  { value: "type", label: "Set the type" }, { value: "field", label: "Set a field" }, { value: "cycle", label: "Put it in the running cycle" }, { value: "milestone", label: "Set the milestone" }, { value: "module", label: "Add it to a module" }, { value: "shared", label: "Show or hide it for the client" }, { value: "archive", label: "Archive it" }, { value: "webhook", label: "Tell another app" }, { value: "script", label: "Run a script" },
];

export type Words = { /** The agency's own. */ scripts?: { id: string; name: string }[]; states: Pick<State, "id" | "name">[]; types: Pick<TaskType, "id" | "name">[]; fields: TaskField[]; people: (id: string) => string; milestones: { id: string; name: string }[]; modules: { id: string; name: string }[]; hooks: { id: string; name: string }[] };
const GONE = "something that was deleted";
const listed = (w: string[], and = "and") => (w.length < 2 ? (w[0] ?? "") : `${w.slice(0, -1).join(", ")} ${and} ${w.at(-1)}`);
const named = (list: { id: string; name: string }[], id: string | undefined) => list.find((x) => x.id === id)?.name ?? GONE;
/** What a field of a condition is called, and how one of its values reads. */
export function conditionWords(c: Condition, w: Words): { field: string; values: string[] } {
  const f = w.fields.find((x) => x.id === c.field);
  const field = { state: "status", type: "type", priority: "priority", assignee: "assignee", label: "label", creator: "creator" }[c.field] ?? f?.name ?? GONE;
  const one = (v: string): string => {
    if (v === "") return "empty";
    if (c.field === "state") return named(w.states, v);
    if (c.field === "type") return named(w.types, v);
    if (c.field === "priority") return PRIORITIES.find((p) => p.value === v)?.label ?? v;
    if (c.field === "assignee" || c.field === "creator" || f?.kind === "people") return w.people(v);
    if (f?.kind === "choice" || f?.kind === "choices") return f.options.find((o) => o.id === v)?.name ?? GONE;
    return f?.kind === "yes" ? "Yes" : v;
  };
  return { field, values: c.values.map(one) };
}
export function triggerText(r: Pick<Rule, "trigger" | "days">): string {
  if (r.trigger !== "due") return { created: "When a task is added", changed: "When anything changes", state: "When the status changes", assigned: "When the assignees change", comment: "When someone comments", pull_opened: "When a pull request opens", pull_merged: "When a pull request merges" }[r.trigger];
  const n = r.days ?? 0, d = `${Math.abs(n)} ${Math.abs(n) === 1 ? "day" : "days"}`;
  return n === 0 ? "On the due date" : n > 0 ? `${d} before the due date` : `${d} after the due date`;
}
export function actionText(a: Action, w: Words): string {
  switch (a.do) {
    case "state": return `move it to ${named(w.states, a.to)}`;
    case "type": return `set the type to ${named(w.types, a.to)}`;
    case "priority": return `set the priority to ${priorityOf(a.to ?? "none").label.toLowerCase()}`;
    case "assign": { const who = listed((a.people ?? []).map((p) => (p === "lead" ? "the project lead" : p === "creator" ? "whoever added it" : w.people(p)))); return a.how === "drop" ? `take ${who} off it` : a.how === "only" ? `assign it only to ${who}` : `assign it to ${who}`; }
    case "labels": return a.how === "drop" ? `take off ${listed(a.labels ?? [])}` : `add ${listed(a.labels ?? [])}`;
    case "due": return a.in === undefined ? "clear the due date" : a.in === 0 ? "make it due that day" : `make it due ${a.in} ${a.in === 1 ? "day" : "days"} later`;
    case "cycle": return a.clear ? "take it out of its cycle" : "put it in the running cycle";
    case "milestone": return `set the milestone to ${named(w.milestones, a.to)}`;
    case "module": return `add it to ${named(w.modules, a.to)}`;
    case "shared": return a.on ? "show it to the client" : "hide it from the client";
    case "field": { const f = w.fields.find((x) => x.id === a.field); const v = f ? valueText(f, a.value, w.people) : null; return f ? (v ? `set ${f.name} to ${v}` : `clear ${f.name}`) : `set ${GONE}`; }
    case "comment": return "add a comment";
    case "archive": return "archive it";
    case "script": return `run the script ${named(w.scripts ?? [], a.script)}`;
    case "webhook": return `tell ${named(w.hooks, a.hook)}`;
  }
}
/** The whole automation in a sentence or two. */
export function ruleText(r: Pick<Rule, "trigger" | "days" | "any_of" | "conditions" | "actions">, w: Words): string {
  const ifs = r.conditions.map((c) => { const t = conditionWords(c, w); return `the ${t.field} is ${c.not ? "not " : ""}${listed(t.values, "or")}`; });
  return `${triggerText(r)}${ifs.length ? `, and ${listed(ifs, r.any_of ? "or" : "and")}` : ""}: ${listed(r.actions.map((a) => actionText(a, w)))}.`;
}
/** Why it can't be saved, in one line. The database checks the same. */
export function ruleProblem(r: Pick<Rule, "name" | "conditions" | "actions">): string | null {
  if (!r.name.trim()) return "Name required";
  if (r.conditions.some((c) => !c.field || !c.values.length)) return "Pick a value for each condition";
  if (!r.actions.length) return "Pick what the automation does";
  for (const a of r.actions) {
    if (a.do === "comment" && !a.text?.trim()) return "Write the comment first";
    if ((["state", "type", "milestone", "module", "priority"].includes(a.do) && !a.to) || (a.do === "assign" && !a.people?.length) || (a.do === "labels" && !a.labels?.length) || (a.do === "field" && !a.field) || (a.do === "webhook" && !a.hook) || (a.do === "script" && !a.script)) return `“${ACTIONS.find((x) => x.value === a.do)!.label}” is still empty`;
  }
  return null;
}
