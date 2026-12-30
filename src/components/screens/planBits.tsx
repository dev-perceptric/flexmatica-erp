"use client";

import { Badge, must, useApp, useLoad } from "../ui";
import { healthOf, MODULE_STATUSES, phaseOf, type Cycle, type Milestone, type Module, type Part, type Planned } from "@/lib/planning";
import { todayIn } from "@/lib/quotes";
import type { Tone } from "@/lib/projects";

// What a project's planning is made of: its cycles, modules and milestones, and how far each is.

export type Plan = { cycles: Cycle[]; modules: Module[]; milestones: Milestone[]; progress: Map<string, Planned>; parts: Part[] };
const NONE: Plan = { cycles: [], modules: [], milestones: [], progress: new Map(), parts: [] };
export const CYCLE = "id, name, goal, start_on, end_on, ended_at, result";

/** The parts a project turned on. `stamp` changes when its tasks do, so the progress is counted again. */
export function usePlan(project: { id: string; parts: Part[] } | null | undefined, stamp: string | number = "") {
  const { sb, ws } = useApp();
  const parts = project?.parts ?? [];
  const key = `${ws.id}:plan:${project?.id}:${parts.join()}`;
  const list = useLoad(async (): Promise<Omit<Plan, "progress">> => {
    if (!project || !parts.length) return NONE;
    const [cycles, modules, milestones] = await Promise.all([
      parts.includes("cycles") ? sb.from("cycles").select(CYCLE).eq("project_id", project.id).order("start_on") : null,
      parts.includes("modules") ? sb.from("modules").select("id, name, about, lead_id, status, start_on, due_on, position").eq("project_id", project.id).order("position") : null,
      parts.includes("milestones") ? sb.from("milestones").select("id, name, about, due_on, done_at").eq("project_id", project.id).order("due_on", { nullsFirst: false }).order("created_at") : null,
    ]);
    return { cycles: cycles ? (must(cycles) as Cycle[]) : [], modules: modules ? (must(modules) as Module[]) : [], milestones: milestones ? (must(milestones) as Milestone[]) : [], parts };
  }, key, `scr:${key}`);
  const progress = useLoad(async () => (project && parts.length ? (must(await sb.rpc("plan_progress", { p_ws: ws.id, p_project: project.id })) as Planned[]) : []), `${key}:progress:${stamp}`);
  const plan: Plan = { ...(list.data ?? NONE), progress: new Map((progress.data ?? []).map((p) => [p.id, p])) };
  return { plan, ready: !!list.data, error: list.error || progress.error, reload: () => { list.reload(); progress.reload(); } };
}

/** Cycles a task can still go into: the running one first. */
export function openCycles(plan: Plan, today: string): { value: string; label: string; hint: string }[] {
  return plan.cycles.filter((c) => !c.ended_at).map((c) => ({ value: c.id, label: c.name, hint: phaseOf(c, today) === "running" ? "Running" : "Upcoming" }));
}
export const useToday = () => todayIn(useApp().ws.timezone);

export const HealthTag = ({ value }: { value: string }) => <Badge tone={healthOf(value).tone}>{healthOf(value).label}</Badge>;
const PHASE: Record<ReturnType<typeof phaseOf>, { label: string; tone: Tone }> = { running: { label: "Running", tone: "green" }, upcoming: { label: "Upcoming", tone: "sky" }, ended: { label: "Ended", tone: "gray" } };
export const phaseTone = (c: Cycle, today: string) => PHASE[phaseOf(c, today)].tone;
export const PhaseTag = ({ c, today }: { c: Cycle; today: string }) => <Badge tone={phaseTone(c, today)}>{PHASE[phaseOf(c, today)].label}</Badge>;
export const moduleStatus = (v: string) => MODULE_STATUSES.find((s) => s.value === v) ?? MODULE_STATUSES[0]!;
