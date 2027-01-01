"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { chunks, groupSaves, takeSave, undoGroups, type BulkSave } from "@/lib/bulk";
import { asList, fieldText, isCalculatedType, isListType, listsEach, listType, listValue, PLAIN_TYPES, valueType, type FieldConfig, type FieldType, type FieldValue } from "@/lib/fieldTypes";
import { ChoiceTag, ListValues, Stars } from "./FieldBits";
import type { ListKind, RecordKind } from "./Records";
import { FieldIcon } from "./FieldIcon";
import type { Column } from "./ListTools";
import { loadTeam } from "./Records";
import { must, useLoad } from "./ui";
import { withRetry } from "@/lib/retry";
import { saveField } from "@/lib/saveField";
import { nameFromEmail } from "@/lib/names";

// Custom fields of any type as list columns, and the names teammates show as.

export type FieldAttr = { id?: string; key: string; label: string; type: FieldType; options: string[] | null; config?: FieldConfig | null; position?: number; icon?: string | null; description?: string | null; active?: boolean; required?: boolean; is_unique?: boolean; default_value?: FieldValue; access?: "read" };

/** A record type's own fields that are on, in order. With `all`, the ones turned off too (Settings, Fields). */
export async function loadAttrs(sb: SupabaseClient, wsId: string, object: RecordKind, all = false): Promise<FieldAttr[]> {
  const rows = must(await sb.from("attributes").select("id, key, label, type, options, config, position, icon, description, active, required, is_unique, default_value").eq("workspace_id", wsId).eq("object", object).order("position").order("created_at")) as FieldAttr[];
  return rows.filter((a) => all || a.active !== false);
}

/** Names for the teammates teammate fields point at, as a lookup. */
export function useFieldNames(sb: SupabaseClient, wsId: string, attrs: FieldAttr[] | null | undefined) {
  const hasUsers = (attrs ?? []).some((a) => a.type === "user");
  const names = useLoad(async () => new Map((hasUsers ? await loadTeam(sb, wsId) : []).map((m) => [m.id, m.email])), `${wsId}:names:${hasUsers ? "u" : ""}`, `scr:${wsId}:names:${hasUsers ? "u" : ""}`);
  return (id: string) => names.data?.get(id);
}

const tag = "inline-flex min-h-[20px] max-w-full items-center rounded-sm border border-line bg-panel px-1.5 text-[12px] font-medium";

/** How a value looks in a list cell. Choices show as tags. */
export function fieldCell(field: FieldAttr, v: unknown, name?: (id: string) => string | undefined) {
  const a = isCalculatedType(field.type) ? { ...field, type: valueType(field.type, field.config) } : field;
  const none = <span className="text-faint">—</span>;
  if (a.type === "rating") return v === null || v === undefined || v === "" ? none : <Stars value={Number(v)} max={a.config?.max ?? 5} />;
  if (a.type === "select" && typeof v === "string" && v && a.config?.colors?.[v]) return <ChoiceTag value={v} config={a.config} />;
  if (isListType(a.type) && a.type !== "multi_select" && a.type !== "user" && a.type !== "files") return asList(v).length ? <ListValues type={a.type} value={v} /> : none;
  if (a.type === "multi_select") {
    const items = asList(v);
    if (!items.length) return none;
    return (
      <span className="flex min-w-0 flex-wrap gap-1">
        {items.map((x) =>
          a.config?.colors?.[x] ? (
            <ChoiceTag key={x} value={x} config={a.config} />
          ) : (
            <span key={x} className={tag}>
              <span className="wrap-anywhere">{x}</span>
            </span>
          ),
        )}
      </span>
    );
  }
  const text = fieldText(a.type, v, name, a.config);
  if (text == null) return none;
  if (a.type === "url" || a.type === "email") return <span className="text-brand">{text}</span>;
  return text;
}

/** One custom field as a list column: filterable and sortable. With `save`, it's edited in place. */
export function fieldColumn<T>(
  field: FieldAttr,
  fields: (r: T) => Record<string, unknown> | null | undefined,
  name?: (id: string) => string | undefined,
  save?: (row: T, key: string, value: FieldValue) => Promise<void>,
  people?: { value: string; label: string }[],
): Column<T> {
  const calc = isCalculatedType(field.type);
  const a = calc ? { ...field, type: valueType(field.type, field.config) } : field;
  return {
    edit: save && !calc && a.type !== "files" && field.access !== "read" ? { type: a.type, options: a.options ?? undefined, people, config: a.config, value: (r) => (fields(r)?.[a.key] ?? null) as FieldValue, save: (r, v) => save(r, a.key, v) } : undefined,
    key: `f:${a.key}`,
    label: a.label,
    type: listType(a.type),
    server: PLAIN_TYPES.has(field.type) ? `f:${a.key}` : undefined,
    icon: <FieldIcon name={field.key} own={field.icon} type={field.type} size={13} />,
    fresh: save && !calc && a.type !== "files" ? { key: a.key } : undefined,
    options: a.type === "select" ? (a.options ?? undefined) : undefined,
    get: (r) => listValue(a.type, fields(r)?.[a.key], name),
    ...(listsEach(a.type) ? { many: (r: T) => asList(fields(r)?.[a.key]), joined: true } : {}),
    render: (r) => fieldCell(a, fields(r)?.[a.key], name),
  };
}

/** Teammates as choices, for teammate fields. */
export function useTeamChoices(sb: SupabaseClient, wsId: string) {
  const team = useLoad(() => loadTeam(sb, wsId), `${wsId}:team-choices`, `scr:${wsId}:team`);
  const all = team.data ?? [];
  // Two people whose emails read as the same name keep their full emails.
  return all.map((m) => ({ value: m.id, label: all.some((o) => o.id !== m.id && nameFromEmail(o.email) === nameFromEmail(m.email)) ? m.email : nameFromEmail(m.email) }));
}

/**
 * Saves one field from a list: the new value shows at once, a hiccup is tried again, and the list reloads if the save
 * still fails (the caller shows one line with Retry). `place` says whether the key is a custom field ("fields") or a
 * column of the record itself ("row"), like a deal's amount.
 */
export function listSaver<T extends { id: string }>(sb: SupabaseClient, type: ListKind, list: { set: (fn: (rows: T[] | null) => T[] | null) => void; reload: () => void }) {
  return async (row: T, key: string, value: FieldValue, place: "fields" | "row" = "fields") => {
    const local = () => list.set((rows) => rows?.map((x) => (x.id !== row.id ? x : place === "row" ? { ...x, [key]: value } : { ...x, fields: { ...((x as { fields?: Record<string, unknown> | null }).fields ?? {}), [key]: value } })) ?? rows);
    if (takeSave({ type, id: row.id, key, value, place, local, reload: list.reload })) return;
    local();
    const error = await saveField(sb, type, row.id, key, value, place === "row" ? (row as Record<string, unknown>)[key] : undefined);
    if (error) {
      list.reload();
      throw new Error(error.message);
    }
  };
}

/** Cells per bulk_set_cells call (the database takes up to 500). */
const CELLS_PER_CALL = 200;
const HALVES = 2;
type OldCell = { type: string; id: string; key: string; old_value: unknown };
type Sent = { old: OldCell[]; failed: BulkSave[]; error: string | null };
// The database without migration 197: no bulk_set_cells yet.
// Matches: "Could not find the function public.bulk_set_cells(p_cells, p_type) in the schema cache"
// Rejects: "Edit up to 500 cells at a time"
// Try it: https://regex101.com/?regex=bulk_set_cells.*schema%20cache%7Cfunction%20.*bulk_set_cells.*does%20not%20exist&testString=Could%20not%20find%20the%20function%20public.bulk_set_cells(p_cells%2C%20p_type)%20in%20the%20schema%20cache
const NO_CELLS_FN = /bulk_set_cells.*schema cache|function .*bulk_set_cells.*does not exist/;

class NoCellsFunction extends Error {}

/** One batch of cells, tried again on a hiccup. A batch that still fails is split in halves, so one bad cell never stops the rest. */
async function sendCells(sb: SupabaseClient, type: string, cells: BulkSave[]): Promise<Sent> {
  const { data, error } = await withRetry(() => sb.rpc("bulk_set_cells", { p_type: type, p_cells: cells.map((c) => ({ id: c.id, key: c.key, value: c.value ?? null })) }));
  if (!error) return { old: ((data ?? []) as Omit<OldCell, "type">[]).map((o) => ({ type, ...o })), failed: [], error: null };
  if (NO_CELLS_FN.test(error.message)) throw new NoCellsFunction(error.message);
  if (cells.length === 1) return { old: [], failed: cells, error: error.message };
  const half = Math.ceil(cells.length / HALVES);
  const parts = await Promise.all([cells.slice(0, half), cells.slice(half)].map((part) => sendCells(sb, type, part)));
  return { old: parts.flatMap((x) => x.old), failed: parts.flatMap((x) => x.failed), error: parts.find((x) => x.error)?.error ?? null };
}

/** Every cell of every record type, a batch at a time, one after the other. */
async function sendAll(sb: SupabaseClient, saves: BulkSave[]): Promise<Sent> {
  const batches = [...new Set(saves.map((s) => s.type))].flatMap((type) => chunks(saves.filter((s) => s.type === type), CELLS_PER_CALL).map((cells) => ({ type, cells })));
  return batches.reduce<Promise<Sent>>(async (soFar, b) => {
    const done = await soFar;
    const next = await sendCells(sb, b.type, b.cells);
    return { old: [...done.old, ...next.old], failed: [...done.failed, ...next.failed], error: done.error ?? next.error };
  }, Promise.resolve({ old: [], failed: [], error: null }));
}

/**
 * Sends saves gathered by collectSaves as bulk_set_cells calls, each cell with its own value: a Sheet view paste or
 * fill (197). The new values show at once. Cells that still fail after retries and splitting come back in `failed`
 * (their records reload), and the undo puts every saved cell back in one go. Before 197 it falls back to applyBulk.
 */
export async function applyCells(sb: SupabaseClient, saves: BulkSave[]): Promise<{ count: number; failed: BulkSave[]; error: string | null; undo: (() => Promise<void>) | null }> {
  saves.forEach((s) => s.local?.());
  const reload = () => [...new Set(saves.map((s) => s.reload).filter(Boolean))].forEach((r) => r!());
  const sent = await sendAll(sb, saves).catch((e: unknown) => (e instanceof NoCellsFunction ? null : Promise.reject(e)));
  if (!sent) return { ...(await applyBulk(sb, saves)), failed: [], error: null };
  if (sent.failed.length) reload();
  if (!sent.old.length) return { count: 0, failed: sent.failed, error: sent.error, undo: null };
  const undo = async () => {
    const back = sent.old.map((o) => ({ type: o.type, id: o.id, key: o.key, value: o.old_value ?? null, place: "fields" as const }));
    const res = await sendAll(sb, back).finally(reload);
    if (res.error) throw new Error(res.error);
  };
  return { count: sent.old.length, failed: sent.failed, error: sent.error, undo };
}

/**
 * Sends saves gathered by collectSaves as bulk_update calls. The new values show at once. Returns an undo that puts
 * every record back to the value it had, or null when nothing changed.
 */
export async function applyBulk(sb: SupabaseClient, saves: BulkSave[]): Promise<{ count: number; undo: (() => Promise<void>) | null }> {
  saves.forEach((s) => s.local?.());
  const reload = () => [...new Set(saves.map((s) => s.reload).filter(Boolean))].forEach((r) => r!());
  const old: { type: string; key: string; place: "fields" | "row"; rows: { id: string; old_value: unknown }[] }[] = [];
  try {
    for (const g of groupSaves(saves))
      for (const ids of chunks(g.ids)) {
        const { data, error } = await sb.rpc("bulk_update", { p_type: g.type, p_ids: ids, p_key: g.key, p_value: g.value });
        if (error) throw new Error(error.message);
        old.push({ type: g.type, key: g.key, place: g.place, rows: (data ?? []) as { id: string; old_value: unknown }[] });
      }
  } catch (e) {
    reload();
    throw e;
  }
  const count = old.reduce((n, o) => n + o.rows.length, 0);
  if (!count) return { count, undo: null };
  return {
    count,
    undo: async () => {
      try {
        for (const o of old)
          for (const g of undoGroups(o.type, o.key, o.place, o.rows))
            for (const ids of chunks(g.ids)) {
              const { error } = await sb.rpc("bulk_update", { p_type: g.type, p_ids: ids, p_key: g.key, p_value: g.value });
              if (error) throw new Error(error.message);
            }
      } finally {
        reload();
      }
    },
  };
}
