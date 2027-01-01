// Planning: what the screens and tests share (docs/logic.md, section 37). The database keeps the rules (db/038_planning.sql).
import { addDays } from "./quotes.ts";
import type { Tone } from "./projects.ts";
import type { Doc } from "./rich.ts";

export type Part = "cycles" | "modules" | "milestones" | "time" | "requests" | "pages" | "types" | "flow" | "rules";
export const PARTS: { value: Part; label: string; sub: string }[] = [
  { value: "cycles", label: "Cycles", sub: "Short periods of work, like a week or a month" },
  { value: "modules", label: "Modules", sub: "Groups of tasks about the same thing" },
  { value: "milestones", label: "Milestones", sub: "Dates the project works toward" },
  { value: "time", label: "Time", sub: "A timer and logged hours, next to the estimates" },
  { value: "requests", label: "Requests", sub: "What the client asks for, until someone takes it on" },
  { value: "pages", label: "Pages", sub: "Briefs, notes and decisions next to the tasks" },
  { value: "types", label: "Types and fields", sub: "Different sorts of tasks, each with fields of its own" },
  { value: "flow", label: "Allowed moves", sub: "Where tasks can go from each column, and who approves them" },
  { value: "rules", label: "Automations", sub: "What happens by itself when a task changes" },
];

export type Unit = "hours" | "points" | "sizes";
export const UNITS: { value: Unit; label: string }[] = [{ value: "hours", label: "Hours" }, { value: "points", label: "Points" }, { value: "sizes", label: "Sizes (XS to XL)" }];
/** Sizes are numbers underneath, so they add up. */
export const SIZES: { label: string; value: number }[] = [{ label: "XS", value: 1 }, { label: "S", value: 2 }, { label: "M", value: 3 }, { label: "L", value: 5 }, { label: "XL", value: 8 }];
export const unitLabel = (u: Unit | undefined) => (u === "points" ? "Estimate (points)" : u === "sizes" ? "Size" : "Estimate (hours)");
const plain = (n: number) => String(Math.round(n * 100) / 100);
/** One estimate in words. A number that isn't a size stays a number. */
export const estimateText = (n: number, u: Unit | undefined) => (u === "sizes" ? (SIZES.find((s) => s.value === n)?.label ?? plain(n)) : u === "points" ? `${plain(n)} ${n === 1 ? "point" : "points"}` : `${plain(n)} h`);

export type Every = "week" | "two_weeks" | "month" | "billing";
export const EVERY: { value: Every; label: string }[] = [{ value: "week", label: "Every week" }, { value: "two_weeks", label: "Every 2 weeks" }, { value: "month", label: "Every month" }, { value: "billing", label: "Every billing month" }];

export type Result = { total: number; done: number; moved: number; work: number; worked: number };
export type Cycle = { id: string; name: string; goal: string; start_on: string; end_on: string; ended_at: string | null; result: Result | null };
export const phaseOf = (c: Pick<Cycle, "start_on" | "ended_at">, today: string): "ended" | "running" | "upcoming" => (c.ended_at ? "ended" : c.start_on <= today ? "running" : "upcoming");
const DAY = 86_400_000;
/** From one day to another. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
export function daysLeft(end: string, today: string): string {
  const n = daysBetween(today, end);
  return n < 0 ? "Ends today" : n === 0 ? "Last day" : n === 1 ? "1 day left" : `${n} days left`;
}

export type CycleDay = { day: string; total: number; done: number; work: number; worked: number };
export type Burn = { day: string | null; left: number | null; ideal: number }[];
/**
 * What's left at the start and at the end of each day, next to an even pace. Finished days are as they were written down, today is as
 * it is now, and later days have no line yet. A day nobody wrote down is a gap.
 */
export function burnDown(c: { start_on: string; end_on: string }, days: CycleDay[], now: Omit<CycleDay, "day"> | null, today: string, by: "tasks" | "work"): Burn {
  const all = (d: Omit<CycleDay, "day">) => (by === "tasks" ? d.total : Number(d.work));
  const left = (d: Omit<CycleDay, "day">) => all(d) - (by === "tasks" ? d.done : Number(d.worked));
  const n = daysBetween(c.start_on, c.end_on) + 1;
  const seen = new Map(days.map((d) => [d.day, d]));
  const last = now ?? days.at(-1);
  const most = last ? all(last) : 0;
  const first = days[0] ?? now;
  const out: Burn = [{ day: null, left: first ? all(first) : null, ideal: most }];
  for (let i = 0; i < n; i++) {
    const day = addDays(c.start_on, i);
    const d = day === today && now ? now : seen.get(day);
    out.push({ day, left: d ? left(d) : null, ideal: most * (1 - (i + 1) / n) });
  }
  return out;
}

export type ModuleStatus = "planned" | "active" | "hold" | "done" | "cancelled";
export const MODULE_STATUSES: { value: ModuleStatus; label: string; tone: Tone }[] = [
  { value: "planned", label: "Planned", tone: "sky" }, { value: "active", label: "Active", tone: "green" }, { value: "hold", label: "On hold", tone: "amber" }, { value: "done", label: "Completed", tone: "gray" }, { value: "cancelled", label: "Cancelled", tone: "red" },
];
export type Module = { id: string; name: string; about: string; lead_id: string | null; status: ModuleStatus; start_on: string | null; due_on: string | null; position: number };
export type Milestone = { id: string; name: string; about: string; due_on: string | null; done_at: string | null };
export type Planned = { kind: "cycle" | "module" | "milestone"; id: string; total: number; done: number; late: number; work: number; worked: number };

export type Health = "on_track" | "at_risk" | "off_track";
export const HEALTHS: { value: Health; label: string; tone: Tone }[] = [{ value: "on_track", label: "On track", tone: "green" }, { value: "at_risk", label: "At risk", tone: "amber" }, { value: "off_track", label: "Off track", tone: "red" }];
export const healthOf = (v: string) => HEALTHS.find((h) => h.value === v) ?? HEALTHS[0]!;

/** A task that's still to be made. The dates count days from the day it is. */
export type Seed = { title: string; doc?: Doc | null; priority?: string; assignees?: string[]; labels?: string[]; estimate?: number; start_in?: number; due_in?: number; modules?: string[]; milestone?: string; /** Visible to the client. */ shared?: boolean; type?: string; fields?: Record<string, unknown>; subs?: Seed[] };
/** One a service brings, once or again and again. */
export type ServiceSeed = Seed & { repeat?: { every: "week" | "month"; step: number }; /** One task however many are sold. Without it there's one for each. */ once?: boolean };
type From = { title: string; doc?: Doc | null; priority: string; assignees: string[]; labels: string[]; estimate: number | null; start_on: string | null; due_at: string | null; modules: string[]; milestone_id: string | null; shared?: boolean; type_id?: string | null; fields?: Record<string, unknown>; subs?: { title: string; done?: boolean }[] };
/** A task as it is, to be made again. Its dates count from its start, or from today when it only has a due date still to come. */
export function seedOf(t: From, today: string): Seed {
  const base = t.start_on ?? today;
  const due = t.due_at ? daysBetween(base, t.due_at) : null;
  return {
    title: t.title, ...(t.doc ? { doc: t.doc } : {}), priority: t.priority, assignees: t.assignees, labels: t.labels, modules: t.modules,
    ...(t.estimate ? { estimate: t.estimate } : {}), ...(t.start_on ? { start_in: 0 } : {}), ...(due != null && due >= 0 ? { due_in: due } : {}), ...(t.milestone_id ? { milestone: t.milestone_id } : {}), ...(t.shared ? { shared: true } : {}), ...(t.type_id ? { type: t.type_id } : {}), ...(t.fields && Object.keys(t.fields).length ? { fields: t.fields } : {}),
    ...(t.subs?.length ? { subs: t.subs.map((s) => ({ title: s.title })) } : {}),
  };
}

export type RepeatEvery = "day" | "week" | "month" | "cycle";
export type Repeat = { id: string; every: RepeatEvery; step: number; days: number[]; start_on: string; until_on: string | null; paused_at: string | null; to_cycle: boolean; data: Seed; next_on: string | null; last_on: string | null; problem: string | null };
/** When everyone chosen for a repeating task is gone: who gets it now, or "" for nobody. Null when one of them is still here, or nobody was chosen. `next` is who the project's new tasks go to and its lead. */
export function takesOver(chosen: string[] | undefined, here: string[], next: (string | null)[]): string | null {
  if (!chosen?.length || chosen.some((id) => here.includes(id))) return null;
  return next.find((id) => id && here.includes(id)) ?? "";
}
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const listed = (w: string[]) => (w.length < 2 ? (w[0] ?? "") : `${w.slice(0, -1).join(", ")} and ${w.at(-1)}`);
/** The first day after this one that a repeat would come on. */
export function nextAfter(every: RepeatEvery, today: string): string {
  if (every === "week") return addDays(today, 7);
  if (every !== "month") return addDays(today, 1);
  const first = addDays(`${today.slice(0, 7)}-01`, 31).slice(0, 7), last = addDays(`${addDays(`${first}-01`, 31).slice(0, 7)}-01`, -1);
  const same = `${first}-${today.slice(8)}`;
  return same > last ? last : same;
}
/** "Every 2 weeks on Monday and Friday" */
export function repeatText(r: Pick<Repeat, "every" | "step" | "days" | "start_on">): string {
  if (r.every === "cycle") return "At the start of each cycle";
  const often = r.step === 1 ? `Every ${r.every}` : `Every ${r.step} ${r.every}s`;
  const start = new Date(`${r.start_on}T00:00:00Z`);
  if (r.every === "day") return often;
  if (r.every === "month") return start.getUTCDate() > 28 ? `${often} on day ${start.getUTCDate()}, or the last day` : `${often} on day ${start.getUTCDate()}`;
  // Monday first.
  const days = (r.days.length ? [...r.days] : [start.getUTCDay()]).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (r.step === 1 && days.join() === "1,2,3,4,5") return "Every weekday";
  if (r.step === 1 && days.length === 7) return "Every day";
  return `${often} on ${listed(days.map((d) => WEEKDAYS[d]!))}`;
}
