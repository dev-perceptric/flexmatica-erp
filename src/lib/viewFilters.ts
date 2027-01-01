// How a table judges and sorts values: filters, "any/all/none" on related fields, and the sort value of a row.
// Pure, so the tables and the tests share one copy. The database mirrors it in list_match (064).

import type { ListType as FieldType } from "./fieldTypes.ts";

export type Value = string | number | boolean | null | undefined;
export type Op = "contains" | "is" | "empty" | "not_empty" | "gt" | "lt" | "before" | "after" | "true" | "false" | "in" | "nin" | "next_days" | "last_days" | "over_days" | "stale";
/** quant: for a related field with several records, whether any, all or none of them must match (default any). */
export type Filter = { key: string; op: Op; value?: string; values?: string[]; quant?: "any" | "all" | "none" };
/** The part of a table column the filters need. */
export type FilterColumn<T> = { type: FieldType; get: (row: T) => Value; many?: (row: T) => Value[]; /** `many` is one field with several choices, and `get` has them joined as "SEO, Content". */ joined?: boolean };

const blank = (v: Value) => v === null || v === undefined || v === "";

/** The value a "Filter by values" box stands for: dates by day, everything else as text. */
export function valueKey(type: FieldType, v: Value) {
  if (blank(v)) return "";
  if (type === "date") return String(v).slice(0, 10);
  if (type === "checkbox") return v ? "Yes" : "No";
  return String(v);
}

const DAY = 86_400_000;
const msOf = (v: Value) => (blank(v) ? NaN : Date.parse(String(v).length === 10 ? `${v}T00:00:00` : String(v)));

/** Does one value pass one filter? `now` is passed in so a whole table is judged against one clock. */
export function matches(v: Value, f: Filter, type: FieldType = "text", now = Date.now()) {
  if (f.op === "in") return (f.values ?? []).includes(valueKey(type, v));
  if (f.op === "nin") return !(f.values ?? []).includes(valueKey(type, v));
  const s = blank(v) ? "" : String(v).toLowerCase();
  const want = (f.value ?? "").toLowerCase();
  const days = Number(f.value) || 0;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const at = msOf(v);
  switch (f.op) {
    case "contains":
      return s.includes(want);
    case "is":
      return s === want;
    case "empty":
      return blank(v);
    case "not_empty":
      return !blank(v);
    case "gt":
      return !blank(v) && Number(v) > Number(f.value);
    case "lt":
      return !blank(v) && Number(v) < Number(f.value);
    case "before":
      return !blank(v) && s.slice(0, 10) < want;
    case "after":
      return !blank(v) && s.slice(0, 10) > want;
    case "next_days":
      return at >= today.getTime() && at < today.getTime() + (days + 1) * DAY;
    case "last_days":
      return at >= today.getTime() - days * DAY && at <= now;
    case "over_days":
      return at < today.getTime() - days * DAY;
    case "stale":
      return Number.isNaN(at) || at < today.getTime() - days * DAY;
    case "true":
      return v === true;
    case "false":
      return v !== true;
    default:
      return true;
  }
}

/** Does a row pass a filter? A related field with several records checks any, all or none of them. */
export function passes<T>(col: FilterColumn<T>, row: T, f: Filter, now = Date.now()): boolean {
  if (!col.many) return matches(col.get(row), f, col.type, now);
  const vals = col.many(row);
  if (f.op === "empty") return vals.every(blank);
  if (f.op === "not_empty") return vals.some((x) => !blank(x));
  // A row with no related records still answers "(Blanks)".
  const list = vals.length ? [...vals] : [null];
  // "Is not SEO" is about all of a field's choices: none of them is SEO.
  if (col.joined && f.op === "nin" && !f.quant) return !passes(col, row, { ...f, op: "in" }, now);
  // Views saved before each choice was compared hold the choices as one text.
  if (col.joined && vals.length > 1 && f.quant !== "all") list.push(col.get(row));
  const q = f.quant ?? "any";
  if (q === "all") return vals.length > 0 && vals.every((x) => matches(x, f, col.type, now));
  if (q === "none") return !list.some((x) => matches(x, f, col.type, now));
  return list.some((x) => matches(x, f, col.type, now));
}

/** The value a row sorts by. Several related values sort by the earliest going up and the latest going down. */
export function sortValue<T>(col: FilterColumn<T>, row: T, dir: "asc" | "desc"): Value {
  if (!col.many || col.joined) return col.get(row);
  const vals = col.many(row).filter((x) => !blank(x));
  if (!vals.length) return null;
  const ordered = [...vals].sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" })));
  return dir === "asc" ? ordered[0] : ordered[ordered.length - 1];
}

// Filter groups (Twenty's advanced filter): a group joins its rules and groups with "and" or "or". A view's own
// filters stay a flat list joined by "and"; its advanced filter is one more group on top. Rules that aren't filled in
// yet, or name a field the table doesn't have, are left out, so a half-made rule never empties the list.

export type FilterGroup = { op: "and" | "or"; items: (Filter | FilterGroup)[] };
export type Sort = { key: string; dir: "asc" | "desc" };

export const OPS_ALL: Op[] = ["contains", "is", "empty", "not_empty", "gt", "lt", "before", "after", "true", "false", "in", "nin", "next_days", "last_days", "over_days", "stale"];
const NO_VALUE = new Set<Op>(["empty", "not_empty", "true", "false"]);

export const isGroup = (x: Filter | FilterGroup | null | undefined): x is FilterGroup => !!x && Array.isArray((x as FilterGroup).items);

/** Is a rule filled in: a field, a condition, and a value when the condition needs one? */
export function isComplete(f: Filter) {
  if (!f.key || !OPS_ALL.includes(f.op)) return false;
  if (f.op === "in" || f.op === "nin") return Array.isArray(f.values);
  if (NO_VALUE.has(f.op)) return true;
  return (f.value ?? "").trim() !== "";
}

/** How many filled-in rules a group holds, counting the ones in its groups. */
export function ruleCount(g: FilterGroup | null | undefined): number {
  if (!g) return 0;
  return g.items.reduce((n, x) => n + (isGroup(x) ? ruleCount(x) : isComplete(x) ? 1 : 0), 0);
}

/** Does a row pass a group? An empty group passes everything. */
export function passesGroup<T>(g: FilterGroup, row: T, colOf: (key: string) => FilterColumn<T> | undefined, now = Date.now()): boolean {
  const verdicts: boolean[] = [];
  for (const x of g.items) {
    if (isGroup(x)) {
      if (ruleCount(x)) verdicts.push(passesGroup(x, row, colOf, now));
      continue;
    }
    const col = isComplete(x) ? colOf(x.key) : undefined;
    if (col) verdicts.push(passes(col, row, x, now));
  }
  if (!verdicts.length) return true;
  return g.op === "or" ? verdicts.some(Boolean) : verdicts.every(Boolean);
}

/** A view's whole condition: its own filters and its advanced filter, joined by "and". */
export const whereOf = (filters: Filter[], where?: FilterGroup | null): FilterGroup => ({ op: "and", items: [...filters, ...(where && ruleCount(where) ? [where] : [])] });

/** The rule or group sent to list_query: the column's server key and type in place of the table's key. */
export type ServerRule = { key: string; op: Op; value?: string; values?: string[]; quant?: "any" | "all" | "none"; type: string };
export type ServerGroup = { op: "and" | "or"; items: (ServerRule | ServerGroup)[] };
const isServerGroup = (x: ServerRule | ServerGroup): x is ServerGroup => Array.isArray((x as ServerGroup).items);

/**
 * The part of a group the database can judge. Under "and", a rule it can't judge is left out (the list gets wider,
 * and the browser still checks every rule on what comes back). Under "or", leaving one out would make the list
 * narrower, so the whole group is left out instead. Null when nothing is left.
 */
export function serverGroup(g: FilterGroup, serverOf: (key: string) => { server: string; type: string } | null | undefined): ServerGroup | null {
  const out: (ServerRule | ServerGroup)[] = [];
  let lost = false;
  for (const x of g.items) {
    if (isGroup(x)) {
      if (!ruleCount(x)) continue;
      const sub = serverGroup(x, serverOf);
      if (sub) out.push(sub);
      else lost = true;
      continue;
    }
    if (!isComplete(x)) continue;
    const s = serverOf(x.key);
    if (!s) {
      lost = true;
      continue;
    }
    out.push({ key: s.server, op: x.op, type: s.type, ...(x.value !== undefined ? { value: x.value } : {}), ...(x.values ? { values: x.values } : {}), ...(x.quant && x.quant !== "any" ? { quant: x.quant } : {}) });
  }
  if (g.op === "or" && lost) return null;
  return out.length ? { op: g.op, items: out } : null;
}

/** The flat "and" list an older list_query (064) takes: the rules joined by "and" all the way down; "or" groups drop out. */
export function flatAnd(g: ServerGroup | null): ServerRule[] {
  if (!g) return [];
  if (g.op === "or" && g.items.length > 1) return [];
  return g.items.flatMap((x) => (isServerGroup(x) ? flatAnd(x) : [x]));
}

/** A view's sorts, first one first. Views saved before multi-sort have one `sort`. */
export const sortsOf = (c: { sort?: Sort | null; sorts?: Sort[] }): Sort[] => (c.sorts?.length ? c.sorts : c.sort ? [c.sort] : []);
/** Sets a view's sorts, keeping `sort` as the first one so older code and saved views still read it. */
export const withSorts = <C extends { sort?: Sort | null; sorts?: Sort[] }>(c: C, sorts: Sort[]): C => ({ ...c, sorts, sort: sorts[0] ?? null });

/** Compares two values the way a column sorts: numbers as numbers, words in natural order, blanks last either way. */
export function compareValues(x: Value, y: Value, dir: "asc" | "desc") {
  if (blank(x)) return blank(y) ? 0 : 1;
  if (blank(y)) return -1;
  const d = dir === "asc" ? 1 : -1;
  return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" })) * d;
}

/** Sorts rows by several columns: the first decides, the next breaks ties, and so on. Stable. */
export function sortRows<T>(rows: T[], sorts: Sort[], colOf: (key: string) => FilterColumn<T> | undefined): T[] {
  const keys = sorts.map((s) => ({ s, col: colOf(s.key) })).filter((x): x is { s: Sort; col: FilterColumn<T> } => !!x.col);
  if (!keys.length) return rows;
  return [...rows].sort((a, b) => {
    for (const { s, col } of keys) {
      const c = compareValues(sortValue(col, a, s.dir), sortValue(col, b, s.dir), s.dir);
      if (c) return c;
    }
    return 0;
  });
}

