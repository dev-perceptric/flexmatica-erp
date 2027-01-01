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
      let missing = false;
      list.set((rows) => {
        const here = new Set(rows?.map((r) => r.id));
        missing = saves.some((s) => !here.has(s.id));
        return rows?.map((r) => (at.has(r.id) ? { ...r, board_position: at.get(r.id)! } : r)) ?? rows;
      });
      for (const part of chunks(saves, 2000)) {
        const { error } = await withRetry(() => sb.rpc("set_board_positions", { p_ws: wsId, p_object: object, p_items: part }));
        if (error) {
          list.reload();
          throw new Error(error.message);
        }
      }
      // A card made a moment ago may have loaded without its place.
      if (missing) list.reload();
    },
  };
}

/** Makes a client, person or deal from a few values (record_new) and gives back its id. With an id of our own, trying again never makes two. */
export async function newRecord(sb: SupabaseClient, wsId: string, type: "company" | "person" | "deal", values: Record<string, unknown>): Promise<string> {
  const sent = { id: crypto.randomUUID(), ...values };
  const { data, error } = await withRetry(() => sb.rpc("record_new", { p_ws: wsId, p_type: type, p_values: sent }));
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}

/** Adds many at once (records_new), 200 to a call, tried again after a hiccup. Each answer is in its row's place: the new id, or why it wasn't added. */
export async function addRecords(sb: SupabaseClient, wsId: string, type: "company" | "person" | "deal", rows: Record<string, unknown>[]): Promise<{ id: string | null; error: string | null }[]> {
  const out: { id: string | null; error: string | null }[] = [];
  for (const part of chunks(rows.map((r) => ({ id: crypto.randomUUID(), ...r })), 200)) {
    const { data, error } = await withRetry(() => sb.rpc("records_new", { p_ws: wsId, p_type: type, p_rows: part }));
    const got = new Map(((data ?? []) as { n: number; id: string | null; error: string | null }[]).map((r) => [r.n, r]));
    out.push(...part.map((_, i) => ({ id: got.get(i + 1)?.id ?? null, error: error?.message ?? got.get(i + 1)?.error ?? null })));
  }
  return out;
}
