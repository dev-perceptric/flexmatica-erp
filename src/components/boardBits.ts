"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { withRetry } from "@/lib/retry";
import { chunks } from "@/lib/bulk";

// What a list page hands its board: where each card sits in its lane, how to save new places, and how to make
// a card from the one value typed after a lane's +.

/** Manual card order for a list whose rows carry board_position. New places show at once, then save. */
export function boardPlacer<T extends { id: string; board_position?: number | null }>(sb: SupabaseClient, wsId: string, object: string, list: { set: (fn: (rows: T[] | null) => T[] | null) => void; reload: () => void }) {
  return {
    positionOf: (r: T) => (typeof r.board_position === "number" ? r.board_position : null),
    place: async (saves: { id: string; position: number }[]) => {
      const at = new Map(saves.map((s) => [s.id, s.position]));
      list.set((rows) => rows?.map((r) => (at.has(r.id) ? { ...r, board_position: at.get(r.id)! } : r)) ?? rows);
      for (const part of chunks(saves, 2000)) {
        const { error } = await withRetry(() => sb.rpc("set_board_positions", { p_ws: wsId, p_object: object, p_items: part }));
        if (error) {
          list.reload();
          throw new Error(error.message);
        }
      }
    },
  };
}

/** Makes a client, person or deal from a few values (record_new) and gives back its id. */
export async function newRecord(sb: SupabaseClient, wsId: string, type: "company" | "person" | "deal", values: Record<string, unknown>): Promise<string> {
  const { data, error } = await sb.rpc("record_new", { p_ws: wsId, p_type: type, p_values: values });
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}
