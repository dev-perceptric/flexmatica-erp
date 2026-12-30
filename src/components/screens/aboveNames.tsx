"use client";

import { allRows } from "../Records";
import { useApp, useLoad } from "../ui";
import { type Above, type GoalState, type ReleaseState } from "@/lib/above";

// Goals and releases as a task needs them: their names, and which ones it's in.

/** Whether the agency uses goals, releases or teams. */
export const useAbove = () => { const { ws } = useApp(); return (x: Above) => !!ws.above?.includes(x); };

export type GoalName = { id: string; name: string; state: GoalState };
export type ReleaseName = { id: string; name: string; state: ReleaseState };

/** The names to pick from on a task. Only asked for when the agency uses them. */
export function useGoalNames() {
  const { sb, ws } = useApp();
  const on = useAbove()("goals");
  return useLoad(async () => (on ? await allRows<GoalName>((a, b) => sb.from("goals").select("id, name, state").eq("workspace_id", ws.id).order("name").order("id").range(a, b)) : []), `${ws.id}:goal-names:${on}`, `scr:${ws.id}:goal-names:${on}`);
}
export function useReleaseNames() {
  const { sb, ws } = useApp();
  const on = useAbove()("releases");
  return useLoad(async () => (on ? await allRows<ReleaseName>((a, b) => sb.from("releases").select("id, name, state").eq("workspace_id", ws.id).order("due_on", { nullsFirst: false }).order("name").order("id").range(a, b)) : []), `${ws.id}:release-names:${on}`, `scr:${ws.id}:release-names:${on}`);
}
