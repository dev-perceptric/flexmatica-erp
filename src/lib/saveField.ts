import type { SupabaseClient } from "@supabase/supabase-js";
import { withRetry } from "./retry.ts";

// Saving one field of a record. A task's lists save what was put on and taken off, because someone else may have changed them since this screen loaded.

/** What goes on a list and what comes off it, from how it was shown to how it was left. */
export const listDiff = (was: unknown[], now: unknown[]) => ({ add: now.filter((x) => !was.includes(x)), drop: was.filter((x) => !now.includes(x)) });

const LISTS: Record<string, string> = { labels: "labels", assignees: "people", modules: "modules" };

/** `was` is the value this screen showed when it was changed. Gives back what went wrong, or null. */
export async function saveField(sb: SupabaseClient, type: string, id: string, key: string, value: unknown, was?: unknown): Promise<{ message: string } | null> {
  const list = type === "task" ? LISTS[key] : undefined;
  if (!list || !Array.isArray(was)) return (await withRetry(() => sb.rpc("update_record", { p_type: type, p_id: id, p_key: key, p_value: value }))).error;
  const { add, drop } = listDiff(was, Array.isArray(value) ? value : []);
  if (!add.length && !drop.length) return null;
  const { data, error } = await withRetry(() => sb.rpc("tasks_adjust", { p_ids: [id], [`p_add_${list}`]: add, [`p_drop_${list}`]: drop }));
  return error ?? (data ? null : { message: "This task is gone" });
}
