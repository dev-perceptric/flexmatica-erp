"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { withRetry } from "@/lib/retry";
import { chunks } from "@/lib/bulk";
import type { Drop } from "@/lib/boardOrder";

// What a list page hands its board: where each card sits in its lane, how to save new places, and how to make
// a card from the one value typed after a lane's +.

// One drop after another, so the next one starts from what the last one saved. The answers show once the last is in: an earlier one would put a card back.
let turn: Promise<unknown> = Promise.resolve(), waiting = 0, known = new Map<string, number>();

/** Manual card order for a list whose rows carry board_position. A new place shows at once, then it's saved between its neighbours. */
export function boardPlacer<T extends { id: string; board_position?: number | null }>(sb: SupabaseClient, wsId: string, object: string, list: { set: (fn: (rows: T[] | null) => T[] | null) => void; reload: () => void }) {
  return {
    positionOf: (r: T) => (typeof r.board_position === "number" ? r.board_position : null),
    place: async (drop: Drop) => {
      let missing = false;
      const show = (at: Map<string, number>) => list.set((rows) => {
        missing = !rows?.some((r) => r.id === drop.id);
        return rows?.map((r) => (at.has(r.id) ? { ...r, board_position: at.get(r.id)! } : r)) ?? rows;
      });
      show(new Map(drop.saves.map((s) => [s.id, s.position])));
      waiting++;
      const mine = turn.then(async () => {
        const parts = chunks(drop.over, 2000);
        for (const [i, over] of (parts.length ? parts : [[]]).entries()) {
          const last = i >= parts.length - 1;
          const { data, error } = await withRetry(() => sb.rpc("board_place", { p_ws: wsId, p_object: object, p_id: last ? drop.id : null, p_above: last ? drop.above : null, p_below: last ? drop.below : null, p_over: over }));
          if (error) throw new Error(error.message);
          for (const s of data as { id: string; position: number }[]) known.set(s.id, s.position);
        }
      });
      turn = mine.catch(() => {});
      try {
        await mine;
      } catch (e) {
        list.reload();
        throw e;
      } finally {
        if (!--waiting) { const got = known; known = new Map(); show(got); }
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
