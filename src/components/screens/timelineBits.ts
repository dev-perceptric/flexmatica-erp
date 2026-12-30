"use client";

import { useRef } from "react";
import type { Tie, TieKind } from "@/lib/schedule";
import type { Tone } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { allRows } from "../Records";
import type { Moved, TimelineTools } from "../TimelineView";
import { useApp, useLoad } from "../ui";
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
  const ties = useLoad(async () => (on ? (await allRows<Tie>((a, b) => sb.rpc("task_ties", { p_ws: ws.id, p_project: project }).order("id").range(a, b))) : []), `ties:${ws.id}:${project}:${on}`);
  // One move after another, so the next one starts from what the last one saved.
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  async function put(items: Moved[]): Promise<boolean> {
    const to = new Map(items.map((x) => [x.id, x]));
    list.set((rows) => rows?.map((r) => { const x = to.get(r.id); return x ? { ...r, start_on: x.start_on, due_at: x.due_at } : r; }) ?? rows);
    const mine = turn.current.then(() => withRetry(() => sb.rpc("tasks_move", { p_items: items })));
    turn.current = mine.catch(() => {});
    const { error } = await mine;
    if (!error) return true;
    list.reload();
    notify(plainError(error.message, "Couldn't save the dates"));
    return false;
  }
  return {
    all, done, tone, ties: ties.data ?? [],
    dates: (t) => ({ start: t.start_on, end: t.due_at }),
    onMove: async (items) => {
      if (await put(items)) notify(items.length > 1 ? `Moved ${items.length} tasks` : "Dates changed", { label: "Undo", run: () => void put(items.map((x) => ({ id: x.id, ...x.from, from: { start_on: x.start_on, due_at: x.due_at } }))) });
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
