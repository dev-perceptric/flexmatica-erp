// Above projects: what the screens and tests share about stages, goals, releases and teams (docs/logic.md, section 43).
// The database keeps the rules (db/044_above.sql).

import { HEALTHS, type Health } from "./planning.ts";
import { PROJECT_STATUSES, projectStatusOf, type ProjectStatus, type Tone } from "./projects.ts";
import type { Doc } from "./rich.ts";

export type Above = "goals" | "releases" | "teams";
export const ABOVE: { value: Above; label: string; sub: string }[] = [
  { value: "goals", label: "Goals", sub: "What several projects and tasks work toward" },
  { value: "releases", label: "Releases", sub: "Tasks that go out together, with notes" },
  { value: "teams", label: "Teams", sub: "Groups of people with their own projects, views and pages" },
];

export type Stage = { id: string; name: string; kind: ProjectStatus; position: number };
export type Look = { label: string; tone: Tone };
// Several active stages each get their own color, so the board reads at a glance.
const ACTIVE: Tone[] = ["green", "violet", "turquoise", "pink", "yellow"];
/** Each stage's color, by its id. */
export function stageTones(stages: Stage[]): Map<string, Tone> {
  let n = 0;
  return new Map([...stages].sort((a, b) => a.position - b.position).map((s) => [s.id, s.kind === "active" ? ACTIVE[n++ % ACTIVE.length]! : projectStatusOf(s.kind).tone]));
}
/** What a project's stage says: the agency's own, or one of the four there are without any. */
export function stageLook(p: { status: string; stage_id: string | null }, stages: Stage[]): Look {
  const s = stages.find((x) => x.id === p.stage_id);
  if (s) return { label: s.name, tone: stageTones(stages).get(s.id)! };
  const { label, tone } = projectStatusOf(p.status);
  return { label, tone };
}
/** What can be picked, and which value of the project that sets. */
export const stagePicks = (stages: Stage[]): { label: string; tone: Tone; key: "stage_id" | "status"; value: string; kind: ProjectStatus }[] => {
  const tones = stageTones(stages);
  return stages.length ? [...stages].sort((a, b) => a.position - b.position).map((s) => ({ label: s.name, tone: tones.get(s.id)!, key: "stage_id", value: s.id, kind: s.kind })) : PROJECT_STATUSES.map((s) => ({ label: s.label, tone: s.tone, key: "status", value: s.value, kind: s.value }));
};
export type StageDraft = { id?: string; name: string; kind: ProjectStatus };
/** Why these stages can't be saved, in one line. The database checks the same. */
export function stagesProblem(rows: StageDraft[]): string | null {
  const names = rows.map((r) => r.name.trim().toLowerCase());
  if (names.some((n) => !n)) return "Every stage needs a name";
  if (new Set(names).size < names.length) return "Give each stage its own name";
  if (!rows.some((r) => r.kind === "active")) return "Keep a stage for active projects";
  if (!rows.some((r) => r.kind === "done")) return "Keep a stage for completed projects";
  return null;
}

export type GoalState = "idea" | "planned" | "active" | "reached" | "dropped";
export const GOAL_STATES: { value: GoalState; label: string; tone: Tone }[] = [
  { value: "idea", label: "Idea", tone: "gray" },
  { value: "planned", label: "Planned", tone: "sky" },
  { value: "active", label: "Active", tone: "amber" },
  { value: "reached", label: "Reached", tone: "green" },
  { value: "dropped", label: "Dropped", tone: "red" },
];
export const goalStateOf = (v: string) => GOAL_STATES.find((s) => s.value === v) ?? GOAL_STATES[1]!;
export const goalClosed = (v: string) => v === "reached" || v === "dropped";
export type ReleaseState = "open" | "out" | "dropped";
export const RELEASE_STATES: { value: ReleaseState; label: string; tone: Tone }[] = [
  { value: "open", label: "Not released", tone: "sky" },
  { value: "out", label: "Released", tone: "green" },
  { value: "dropped", label: "Dropped", tone: "red" },
];
export const releaseStateOf = (v: string) => RELEASE_STATES.find((s) => s.value === v) ?? RELEASE_STATES[0]!;

/** The worst of the last updates of a goal's open projects. */
export function worstHealth(found: (string | undefined)[]): Health | null {
  const order = HEALTHS.map((h) => h.value);
  return found.filter((h): h is Health => order.includes(h as Health)).sort((a, b) => order.indexOf(b) - order.indexOf(a))[0] ?? null;
}

/** "1 private project and 2 private tasks aren't shown." for whoever can't open them. */
export function hiddenNote(h: { projects: number; tasks: number } | undefined): string | null {
  if (!h || (!h.projects && !h.tasks)) return null;
  const say = (n: number, one: string) => (n ? [`${n} private ${one}${n === 1 ? "" : "s"}`] : []);
  const all = [...say(h.projects, "project"), ...say(h.tasks, "task")];
  return `${all.join(" and ")} ${h.projects + h.tasks === 1 ? "isn't" : "aren't"} shown or counted here.`;
}

/** Notes to start from: the finished tasks, under the project each is in. */
export function notesFrom(tasks: { title: string; project: string | null }[]): Doc {
  const by = new Map<string, string[]>();
  for (const t of tasks) by.set(t.project ?? "", [...(by.get(t.project ?? "") ?? []), t.title]);
  const item = (text: string) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
  return {
    type: "doc",
    content: [...by].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b))).flatMap(([name, titles]) => [
      ...(by.size > 1 || name ? [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: name || "Other" }] }] : []),
      { type: "bulletList", content: titles.map(item) },
    ]),
  } as Doc;
}
