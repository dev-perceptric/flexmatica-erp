import type { FieldValue } from "@/lib/fieldTypes";
import type { Tone } from "./ui";
import type { Column, Value } from "./ListTools";

// How a column splits a list into groups: a board's columns and rows, and the sections of a list. A record can be in several at once,
// like a task with two people.

export const blank = (v: Value) => v === null || v === undefined || v === "";
export const label = (v: Value) => (blank(v) ? "" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));

/** The few fields a card shows under the name: the view's shown columns, minus the name and the lane's own. All of them where they're picked for the card. */
export const details = <T,>(columns: Column<T>[], shown: Column<T>[], skip?: string, all = false) => shown.filter((c) => !c.first && c.key !== skip).slice(0, all ? undefined : 4).filter((c) => columns.includes(c));

export type Lane<T> = {
  key: string;
  label: string;
  options: string[];
  tones?: Record<string, Tone>;
  /** The groups a record is in. "" stands for none. */
  of: (r: T) => string[];
  /** Takes a record from one group to another. Without it, records stay where they are. */
  move?: (r: T, from: string, to: string) => Promise<void>;
  /** What a record made in a group starts with. */
  make?: (to: string) => Record<string, unknown>;
  /** Groups without records show only when asked. */
  many: boolean;
};

export const canGroup = <T,>(c: Column<T>) => !c.first && (c.type === "select" || !!c.groups);

export function laneOf<T>(c: Column<T> | null | undefined): Lane<T> | null {
  if (!c) return null;
  const { edit, fresh, groups } = c;
  const start = fresh ? (to: string): Record<string, unknown> => { const v: FieldValue = to ? (groups?.several ? [to] : to) : groups?.several ? [] : null; return { [fresh.key]: to && fresh.to ? fresh.to(v) : v }; } : undefined;
  if (groups) return { key: c.key, label: c.label, options: groups.options, tones: c.tones, many: true, of: (r) => { const v = groups.of(r); return v.length ? v : [""]; }, move: groups.move, make: start };
  return { key: c.key, label: c.label, options: c.options ?? [], tones: c.tones, many: false, of: (r) => [label(c.get(r))], move: edit ? (r, _from, to) => edit.save(r, to || null) : undefined, make: start };
}

/** The groups to show, in order: the choices, then what else records hold, then the group without any. */
export function laneNames<T>(lane: Lane<T>, rows: T[], empty: boolean): string[] {
  const used = new Set(rows.flatMap((r) => lane.of(r)));
  const names = lane.options.filter((o) => empty || used.has(o));
  for (const u of used) if (u && !lane.options.includes(u)) names.push(u);
  if (used.has("")) names.push("");
  return names;
}
export const laneTitle = <T,>(lane: Lane<T>, name: string) => name || `No ${lane.label.toLowerCase()}`;
