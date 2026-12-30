"use client";

import { useEffect } from "react";
import { useApp } from "./ui";

// What can be done to the task that's open, for its keys and for the search window. The task itself says so while it's on screen.

export type TaskDeed = { key: string; label: string; run: () => void };
export type OpenTask = { id: string; title: string; deeds: TaskDeed[] };
let current: OpenTask | null = null;
export const openTask = () => current;

export function usePublishTask(task: OpenTask | null) {
  useEffect(() => {
    current = task;
    return () => { if (current === task) current = null; };
  });
}

/** Remembers that something was opened, for the search window's list of recent things. Only whoever opened it sees that. */
export function useRecent(kind: "task" | "project" | "client" | "quote" | "page", id: string | null | undefined) {
  const { sb, ws } = useApp();
  useEffect(() => {
    if (id) void sb.rpc("recent_add", { p_ws: ws.id, p_kind: kind, p_id: id }).then(() => {});
  }, [sb, ws.id, kind, id]);
}
