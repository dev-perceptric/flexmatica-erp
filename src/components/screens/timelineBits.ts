"use client";

import type { Tie, TieKind } from "@/lib/schedule";
import type { Tone } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import type { Moved, TimelineTools } from "../TimelineView";
import { must, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import type { Task } from "./taskBits";

/** What a timeline of tasks needs: their dates, the links between them, and saving both. */
export function useTimeline<T extends Task>({ project, on, list, all, done, tone }: {
  /** Null for every project someone can open. */
  project: string | null;
  /** Links load once the timeline is on screen. */
  on: boolean;
  list: { set: (fn: (rows: T[] | null) => T[] | null) => void; reload: () => void };
  all: T[];
  done: (t: T) => boolean;
  tone: (t: T) => Tone;
}): TimelineTools<T> {
  const { sb, ws } = useApp();
  const ties = useLoad(async () => (on ? (must(await sb.rpc("task_ties", { p_ws: ws.id, p_project: project })) as Tie[]) : []), `ties:${ws.id}:${project}:${on}`);
  async function put(items: Moved[]): Promise<Moved[] | null> {
    const to = new Map(items.map((x) => [x.id, x]));
    list.set((rows) => rows?.map((r) => { const x = to.get(r.id); return x ? { ...r, start_on: x.start_on, due_at: x.due_at } : r; }) ?? rows);
    const { data, error } = await withRetry(() => sb.rpc("tasks_move", { p_items: items }));
    if (!error) return data as Moved[];
    list.reload();
    notify(plainError(error.message, "Couldn't save the dates"));
    return null;
  }
  return {
    all, done, tone, ties: ties.data ?? [],
    dates: (t) => ({ start: t.start_on, end: t.due_at }),
    onMove: async (items) => {
      const was = await put(items);
      if (was) notify(items.length > 1 ? `Moved ${items.length} tasks` : "Dates changed", { label: "Undo", run: () => void put(was) });
    },
    onTie: async (a: string, b: string, kind: TieKind) => {
      const { error } = await sb.rpc("task_tie", { p_a: a, p_b: b, p_kind: kind });
      if (error) notify(plainError(error.message, "Couldn't link them"));
      ties.reload();
    },
    onUntie: async (id) => {
      const t = ties.data?.find((x) => x.id === id);
      if (!t) return;
      const { error } = await withRetry(() => sb.rpc("task_unrelate", { p_task: t.a, p_id: id }));
      ties.reload();
      if (error) return notify(plainError(error.message, "Couldn't remove the link"));
      notify("Link removed", { label: "Undo", run: () => void sb.rpc("task_tie", { p_a: t.a, p_b: t.b, p_kind: t.kind }).then(() => ties.reload()) });
    },
  };
}
