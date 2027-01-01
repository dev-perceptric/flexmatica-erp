"use client";







import { usePathname, useSearchParams } from "next/navigation";
import { fmtDate, fmtMoney, fmtNum } from "@/lib/format";
import { Floating, OnTop, useParentAnchor } from "./Floating";
import { Select } from "./Select";
import { flushSync } from "react-dom";
import { Fragment, useContext, useEffect, useRef, useState, useMemo } from "react";
import { asList, isListType, parseInput, type FieldConfig, type FieldType as EditType, type FieldValue, type ListType as FieldType } from "@/lib/fieldTypes";
import { moveCell, startsTyping, type Cell } from "@/lib/cellNav";
import { cellRange, fillDownPlan, fillPlan, parseTsv, pastePlan, readHeader, textToValue, toTsv, valueToText, type FillMove } from "@/lib/sheet";
import { toLocalInput } from "./EditableField";
import { ChoiceMenu, DateMenu, MENU_ROW, type Choice } from "./CellPicker";
import { ChoiceTag } from "./FieldBits";
import { aggregate, CALC_LABEL, CALC_SHORT, calcsFor, formatAggregate, type Calc } from "@/lib/aggregate";
import { askConfirm } from "./Dialogs";
import { BulkEditDialog } from "./BulkEdit";
import { applyBulk, applyCells, fieldCell } from "./FieldColumns";
import { collectSaves } from "@/lib/bulk";
import { toCsv } from "@/lib/csv";
import { searchRows } from "@/lib/listSearch";
import { toJson, toXlsx } from "@/lib/exportFile";
import { ArrowUp, ArrowUpDown, Bookmark, Expand, SearchIcon, Calendar as CalendarIcon, Check, ChevronRight, Download, Filter as FilterIcon, Kanban, ListIcon, Lock, Pencil, Plus, SheetIcon, Sliders, TableIcon, TimelineIcon, Trash, X, LayoutGrid } from "./Icons";
import { Board, type Face } from "./BoardView";
import type { Drop } from "@/lib/boardOrder";
import { CalendarView } from "./CalendarView";
import { GalleryView } from "./GalleryView";
import { GroupedList } from "./GroupedList";
import { canGroup, laneOf } from "./lanes";
import { TimelineView, type TimelineTools, type Zoom } from "./TimelineView";
import { ViewMenu } from "./ViewMenu";
import { CommandsAt } from "./CommandsMenu";
/** A list too long to load at once: how much is here, and how to get the next part. */
type FullSet<T> = { rows: T[] | null; total: number | null; error: string; more?: { total: number; loading: boolean; load: () => void; all: () => Promise<T[]>; ids?: () => Promise<string[]> } };
import { clearCommands, commandsFor, publishCommands, type Command } from "@/lib/commands";
import { AdvancedFilter, newGroup } from "./FilterGroups";
import { Loader } from "./Loader";
import { notify } from "./Undo";
import { plainError } from "@/lib/plainError";
import { isRuleError } from "@/lib/pipelines";
import { announceChange, AppCtx, Avatar, Badge, Button, Checkbox, Empty, IconButton, inputClass, PageShown, Segmented, Td, Th, useLoad, type Tone, type ViewProps } from "./ui";

// Saved views for tables: filters, sorting, grouping and which columns show. Filtering runs in the browser on the loaded rows.

import { matches, passes, passesGroup, ruleCount, sortRows, sortsOf, sortValue, valueKey, whereOf, withSorts, type Filter, type FilterGroup, type Op, type Sort, type Value } from "@/lib/viewFilters";
import { condText, DAY_OPS, needsValue, opText, OPS } from "@/lib/filterOps";
import { decodeView, encodeView, withViewParams, type UrlView } from "@/lib/viewUrl";
export { matches, passes, sortValue, valueKey, type Filter, type FilterGroup, type Op, type Sort, type Value };
const EXPORTS = [
  { format: "csv", label: "Export view as CSV" },
  { format: "xlsx", label: "Export view as Excel (XLSX)" },
  { format: "json", label: "Export view as JSON" },
] as const;

export type Column<T> = {
  key: string;
  label: string;
  type: FieldType;
  icon?: React.ReactNode;
  get: (row: T) => Value;
  render: (row: T) => React.ReactNode;
  first?: boolean; // the name column: always shown, sticky
  options?: string[]; // choices for select columns, in the order groups show
  tones?: Record<string, Tone>; // each choice's color, for board lanes (stages)
  hide?: boolean; // hidden until turned on in Columns
  edit?: CellEdit<T>; // editable right in the table
  // A column that isn't one choice but can still split a list into groups: a task's people, its labels, its project. A record can be in several.
  groups?: { options: string[]; several?: boolean; of: (row: T) => string[]; move?: (row: T, from: string, to: string) => Promise<void> };
  brief?: (row: T) => React.ReactNode; // a shorter way to show it, in a line of a list
  // Typed in an empty row: the key record_new knows the value by, how it's typed when that differs from `edit`, and
  // what's sent for it (`sends` when that's under another key). Columns without it stay empty until the record is there.
  fresh?: { key: string; edit?: CellLook; to?: (v: FieldValue) => FieldValue; sends?: (v: FieldValue) => Record<string, FieldValue> };
  // Related fields (064): every related record's value, for any/all/none filters and earliest/latest sorting.
  many?: (row: T) => Value[];
  joined?: boolean; // `many` is one field with several choices (viewFilters)
  group?: string; // pickers list columns under this heading, like the relationship a related field comes through
  server?: string; // the key list_query knows this column by, so filters and sorting can cover every record
  width?: number; // the column's narrowest width in pixels, so cells don't wrap a word per line
  long?: boolean; // long text, like an email's body: filter by a condition, never by ticking values
  // Money in more than one currency (197): what footer calculations add up (a deal's amount in the
  // workspace's currency, from dealValue) and the currency they show in.
  sumAs?: (row: T) => Value;
  currency?: string;
  exportAlso?: { label: string; get: (row: T) => Value }[]; // more columns that go out with this one in exports, like an amount's currency
};
/** Rows a long table draws at a time as people scroll. */
const PAGE_ROWS = 100;
/** A list always shows at least this many rows, and this many empty ones under its records. */
const SHEET_ROWS = 30;
const SPARE_ROWS = 10;
/** Rows one paste can add. */
const PASTE_ROWS = 1000;
/** Empty rows, by the ids they go by until they're records. */
const blankId = (n: number) => `blank:${n}`;
const isBlank = (id: string | undefined) => !!id?.startsWith("blank:");
/** The pinned name's hover, laid over its solid background: the columns sliding under it never show through. */
const OVER = {
  hover: "bg-[linear-gradient(var(--color-hover),var(--color-hover))]",
  rowHover: "group-hover:bg-[linear-gradient(var(--color-hover),var(--color-hover))] group-active:bg-[linear-gradient(var(--color-pressed),var(--color-pressed))]",
};
/** Editors that open a menu. The rest are typed in the cell. */
const MENUS = new Set<EditType>(["select", "multi_select", "user", "date", "checkbox"]);
/** Columns without their own width keep at least this much room. */
const MIN_COL = 160;
/** A value longer than this reads as long text: the filter offers a condition, and the chip counts values. */
const LONG_VALUE = 60;
/** How a cell is edited in place: its field type, choices, current value, and how to save a new one. */
export type CellEdit<T> = CellLook & { value: (row: T) => FieldValue; save: (row: T, value: FieldValue) => Promise<void> };
/** `open`: something that isn't a choice yet can be typed too, like the name of a new client. */
type CellLook = { type: EditType; options?: string[]; people?: { value: string; label: string }[]; config?: FieldConfig | null; open?: boolean; /** Reads what's typed or pasted in a column with rules of its own. Undefined when it doesn't fit. */ read?: (text: string) => FieldValue | undefined };
/** What an empty row's values came to: the new record's id, or why it couldn't be added. `skipped` when the person chose not to add it. */
export type Added = { id: string | null; error: string | null; skipped?: boolean };
// "in" keeps rows whose value is one of `values`, like ticking boxes in a spreadsheet filter; "nin" leaves those out. "" stands for blank.
// Day ops take a number of days in `value`: next_days (today to N days ahead), last_days (N days back to now),
// over_days (more than N days ago), stale (more than N days ago, or never).
export type ViewConfig = {
  filters: Filter[];
  /** The advanced filter: rules and groups joined by and/or, on top of `filters`. */
  where?: FilterGroup | null;
  /** The first sort, kept for views saved before several sorts; `sorts` holds them all. */
  sort: Sort | null;
  sorts?: Sort[];
  hidden: string[];
  shown?: string[]; // columns hidden by default that were turned on
  group?: string | null; // column whose values split the table into groups
  calc?: Record<string, Calc>; // what each column's footer works out: count, sum, earliest...
  layout?: Layout; // table (the default), sheet, board, calendar or list
  board?: string | null; // the choice column a board's lanes come from
  total?: string | null; // the number column a board lane's header adds up; "" for none, unset for the page's own
  date?: string | null; // the date column a calendar places rows on
  rows?: string | null; // the column that splits a board across
  sections?: string | null; // the column a list's sections come from
  empty?: boolean; // show groups without records: a board does unless this is false, a list only when it's true
  weekends?: boolean; // false leaves Saturdays and Sundays out of the calendar and unmarked on the timeline
  week?: boolean; // the calendar shows a week instead of a month
  zoom?: Zoom; // how much of a year the timeline shows
  subtasks?: boolean; // whole tasks with their subtasks, or without them
  finished?: boolean; // all tasks: the finished ones too
  v?: 2; // saved since lists kept the dragged order, a sort came before it, and cards followed the fields; older ones look as they did
  extra?: Record<string, unknown>;
  search?: string; // words typed in the list's search box; never saved with a view
};
export type SavedView = { id: string; name: string; config: ViewConfig; object: string; project_id: string | null; team_id: string | null; owner_id: string | null; private: boolean; locked: boolean; view_people: { user_id: string; can_edit: boolean }[] };
export type Layout = "table" | "sheet" | "kanban" | "calendar" | "list" | "timeline" | "gallery";
export const LAYOUTS: { value: Layout; label: string; icon: React.ReactNode }[] = [
  { value: "table", label: "Table", icon: <TableIcon size={14} /> },
  // A table that acts like a spreadsheet (197): cells pick on click, typing edits, fill down and the fill handle.
  { value: "sheet", label: "Sheet", icon: <SheetIcon size={14} /> },
  { value: "kanban", label: "Kanban", icon: <Kanban size={14} /> },
  { value: "calendar", label: "Calendar", icon: <CalendarIcon size={14} /> },
  { value: "list", label: "List", icon: <ListIcon size={14} /> },
  { value: "timeline", label: "Timeline", icon: <TimelineIcon size={14} /> },
  { value: "gallery", label: "Gallery", icon: <LayoutGrid size={14} /> },
];
export type Preset = { id: string; name: string; config: Partial<ViewConfig> };
type Object = "goal" | "release" | "team_task" | "report_tasks" | "report_workload" | "time" | "report_time" | "project" | "task" | "my_task" | "all_task" | "report_revenue" | "report_quotes" | "report_forecast" | "report_unpaid" | "report_clients" | "delivery" | "move" | "book" | "increase" | "company" | "person" | "deal" | "quote" | "payment" | "invoice" | "scheduled" | "proposal" | "contract" | "proposal_template" | "contract_template" | "form" | "form_submission" | "form_template";

export const EMPTY_VIEW: ViewConfig = { filters: [], sort: null, hidden: [] };

/**
 * A save that still failed after its retries: one short line with Retry, never a note stuck above the table. A stage
 * rule or a required field ("Fill Amount to move to Proposal") gets no Retry: the card snaps back and the line says what to fill.
 */
export const listError = (message: string, retry?: () => void) => notify(message, retry && !isRuleError(message) ? { label: "Retry", run: retry } : undefined);
/** The lane totals setting's value for "whatever the page adds up" (a deal board's amount). */
const DEFAULT_TOTAL = "default";
/** What a board lane's header adds up: the view's picked number column, none, or the page's own total. */
function laneSum<T>(columns: Column<T>[], key: string | null | undefined, own?: (rows: T[]) => React.ReactNode): ((rows: T[]) => React.ReactNode) | undefined {
  if (key === undefined || key === null) return own;
  const col = columns.find((c) => c.key === key && (c.type === "number" || c.type === "currency"));
  if (!col) return undefined;
  return (rows) => {
    const sum = rows.reduce((t, r) => t + (Number(col.get(r)) || 0), 0);
    if (!sum) return null;
    return col.type === "currency" ? fmtMoney(sum) : fmtNum(sum);
  };
}
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const NOT_YOURS = "Only the person who saved this view, or an owner or admin, can change it.";
/** "1 company", "3 companies", for lines like "Deleted 3 companies". */
export const countOf = (n: number, noun: string) => `${fmtNum(n)} ${n === 1 ? single(noun) : noun}`;

const blank = (v: Value) => v === null || v === undefined || v === "";
const numeric = (type: FieldType) => type === "number" || type === "currency";

function valueLabel(type: FieldType, key: string) {
  if (key === "") return "(Blanks)";
  if (type === "date") return fmtDate(`${key}T00:00:00`, { year: true });
  if (type === "currency") return fmtMoney(Number(key));
  return key;
}

/** The columns an export writes: each shown column, then any it brings along (an amount's currency and converted value). */
function exportColumns<T>(cols: Column<T>[]): { label: string; get: (row: T) => Value }[] {
  return cols.flatMap((c) => [{ label: colLabel(c), get: c.get }, ...(c.exportAlso ?? [])]);
}

/** Filter and sort rows with a view: its filters and advanced filter, then its sorts, first one first. */
export function applyView<T>(rows: T[], columns: Column<T>[], view: ViewConfig, now = Date.now()): T[] {
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const colOf = (k: string) => byKey.get(k);
  const where = whereOf(view.filters, view.where);
  const out = searchRows(rows, columns, view.search).filter((r) => passesGroup(where, r, colOf, now));
  return sortRows(out, sortsOf(view), colOf);
}

/** A column's name with where it comes from: "Company › Industry". */
export const colLabel = <T,>(c: Column<T>) => (c.group ? `${c.group} › ${c.label}` : c.label);
/** Columns for a picker: the object's own first, then each related object's under its heading. */
export function grouped<T>(columns: Column<T>[]): { group: string | null; cols: Column<T>[] }[] {
  const out: { group: string | null; cols: Column<T>[] }[] = [{ group: null, cols: columns.filter((c) => !c.group) }];
  for (const c of columns) {
    if (!c.group) continue;
    const g = out.find((x) => x.group === c.group);
    if (g) g.cols.push(c);
    else out.push({ group: c.group, cols: [c] });
  }
  return out.filter((g) => g.cols.length);
}
const groupHead = (g: string) => <p className="px-2 pt-2 pb-1 text-[12px] text-faint">{g}</p>;

/** Is this column on screen in this view? */
export const isShown = <T,>(c: Column<T>, view: ViewConfig) => c.first || (c.hide ? (view.shown ?? []).includes(c.key) : !view.hidden.includes(c.key));

/** Saved views for one object, ready-made tabs, plus the view being edited. */
export function useViews(sb: ViewProps["sb"], wsId: string, object: Object, opts: { base?: Partial<ViewConfig>; presets?: Preset[]; start?: string; /** Views that belong to one project only. */ project?: string; /** Or to one team. */ team?: string } = {}) {
  const saved = useLoad(async () => {
    const ask = sb.from("views").select("id, name, config, object, project_id, team_id, owner_id, private, locked, view_people(user_id, can_edit)").eq("workspace_id", wsId).eq("object", object);
    const res = await (opts.project ? ask.eq("project_id", opts.project) : opts.team ? ask.eq("team_id", opts.team) : ask).order("created_at");
    return res.error ? null : ((res.data ?? []) as SavedView[]);
  }, `${wsId}:${object}:views:${opts.project ?? opts.team ?? ""}`, `scr:${wsId}:views:${object}:${opts.project ?? opts.team ?? ""}`);
  const base: ViewConfig = { ...EMPTY_VIEW, v: 2, ...opts.base };
  const presets = opts.presets ?? [];
  // A list can open on one of its presets (Opportunities opens on its board) instead of the plain table.
  const startOn = presets.find((p) => p.id === opts.start) ?? null;
  // A shared link opens the view it names, with its filters, sorts and search: ?view=<id>&f=<state> (lib/viewUrl).
  const params = useSearchParams();
  const [link] = useState(() => readLink(params));
  const linkView = link?.view === "all" ? null : (link?.view ?? undefined);
  const configOf = (id: string | null): ViewConfig => {
    const p = presets.find((x) => x.id === id);
    if (p) return { ...base, ...p.config };
    const v = saved.data?.find((x) => x.id === id);
    return v ? { ...EMPTY_VIEW, ...v.config } : base;
  };
  const firstId = linkView !== undefined ? linkView : (startOn?.id ?? null);
  const [activeId, setActiveId] = useState<string | null>(firstId);
  const [config, setConfigNow] = useState<ViewConfig>(() => withLink(configOf(firstId), link?.state));
  // An older view looks as it did until someone changes one of the things that work differently now.
  const setConfig = (next: ViewConfig) => {
    const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const kept = next.v || (same(next.hidden, config.hidden) && same(next.shown, config.shown) && same(sortsOf(next), sortsOf(config)) && same(next.sections, config.sections) && same(next.rows, config.rows) && same(next.layout, config.layout));
    setConfigNow(kept ? next : { ...next, v: 2 });
  };
  // A saved view named in the link shows once the saved views have loaded.
  const [waiting, setWaiting] = useState(() => !!firstId && !presets.some((p) => p.id === firstId) && !saved.data?.some((x) => x.id === firstId));
  if (waiting && saved.data) {
    setWaiting(false);
    const v = saved.data.find((x) => x.id === activeId);
    if (v) setConfigNow(withLink({ ...EMPTY_VIEW, ...v.config }, link?.state));
    else setActiveId(null);
  }
  const isPreset = presets.some((p) => p.id === activeId);
  // The search box is for now only: it never makes a view look changed and is never saved.
  const plain = (c: ViewConfig) => {
    const { search: _search, sort: _sort, sorts: _sorts, where, ...rest } = c;
    void _search;
    void _sort;
    void _sorts;
    return { ...rest, sorts: sortsOf(c), where: where && where.items.length ? where : null };
  };
  const dirty = JSON.stringify(plain({ ...config, v: undefined })) !== JSON.stringify(plain({ ...configOf(activeId), v: undefined }));

  // The address follows the list: what differs from the open view goes into ?f=, so the link opens the same list.
  const shownTick = useContext(PageShown);
  const [home] = useState(usePathname());
  useEffect(() => {
    if (typeof window === "undefined" || waiting || window.location.pathname !== home) return;
    const own = configOf(activeId);
    const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const where = config.where && config.where.items.length ? config.where : null;
    const state = encodeView({
      filters: same(config.filters, own.filters) ? undefined : config.filters,
      where: same(where, own.where && own.where.items.length ? own.where : null) ? undefined : (where ?? { op: "and", items: [] }),
      sorts: same(sortsOf(config), sortsOf(own)) ? undefined : sortsOf(config),
      search: config.search,
    });
    const view = activeId ?? (startOn ? "all" : null);
    const next = withViewParams(window.location.href, view, state);
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, "", next);
      window.dispatchEvent(new Event("app:address"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, config.filters, config.where, config.sort, config.sorts, config.search, shownTick, saved.data, waiting]);

  function select(id: string | null) {
    setActiveId(id);
    setConfigNow({ ...configOf(id), search: config.search });
  }
  // A favorite view opened from the sidebar (requestView): picked once its list is on screen and its views are in.
  const pickRequested = useRef(() => {});
  useEffect(() => {
    pickRequested.current = () => {
      const want = pendingView;
      if (!want || want.object !== object || Date.now() - want.at > 10000) return;
      const known = !want.id || presets.some((p) => p.id === want.id) || saved.data?.some((x) => x.id === want.id);
      // One made since this list was last open is only in a fresh answer.
      if (!known && !want.tried) { want.tried = [saved.data]; saved.reload(); return; }
      if (!known && (saved.data === null || saved.data === want.tried![0])) return;
      pendingView = null;
      if (known) select(want.id || null);
    };
    pickRequested.current();
  });
  useEffect(() => {
    const on = () => pickRequested.current();
    window.addEventListener("app:view", on);
    return () => window.removeEventListener("app:view", on);
  }, []);
  async function saveNew(name: string, cfg: ViewConfig = config) {
    const { data, error } = await sb.from("views").insert({ workspace_id: wsId, object, name, config: plain(cfg), ...(open?.private ? { private: true } : {}), ...(opts.project ? { project_id: opts.project } : opts.team ? { team_id: opts.team } : {}) }).select("id").single();
    if (error) throw new Error(error.message);
    saved.reload();
    setActiveId(data.id);
    setConfigNow(cfg);
  }
  async function update() {
    if (!activeId || isPreset) return;
    const { data, error } = await sb.from("views").update({ config: plain(config) }).eq("id", activeId).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error(NOT_YOURS);
    saved.reload();
  }
  async function remove(id: string) {
    const { data, error } = await sb.from("views").delete().eq("id", id).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error(NOT_YOURS);
    if (id === activeId) select(null);
    saved.reload();
  }
  const open = saved.data?.find((x) => x.id === activeId) ?? null;
  return { views: saved.data, open, reload: saved.reload, presets, available: saved.data !== null, activeId, isPreset, config, setConfig, dirty, select, saveNew, update, remove };
}

// "New company" and the like from ⌘K: the list with that noun opens its new-record flow once it's on screen.
// A request that no list picks up within a few seconds (the list is empty, so its first screen shows instead) is
// dropped, so it never fires later by surprise.
let pendingNew: { noun: string; at: number; tried?: unknown[] } | null = null;

// A favorite view from the sidebar: its list opens, then picks the view (useViews) once the list's views are in.
// `id` "" is the whole list.
let pendingView: { object: string; id: string; at: number; tried?: unknown[] } | null = null;
export function requestView(object: string, id: string) {
  pendingView = { object, id, at: Date.now() };
  window.dispatchEvent(new Event("app:view"));
}
export function requestNew(noun: string) {
  pendingNew = { noun, at: Date.now() };
  window.dispatchEvent(new Event("app:new"));
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      // The popover itself and anything opened from it (a Select's list) sit on the floating layer, outside `ref`.
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.("[data-floating], [role=listbox]")) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return [open, setOpen, ref] as const;
}

/** Up to 200 different short values a column has. */
function seenIn<T>(rows: T[], c: Column<T>): string[] {
  const out = new Set<string>();
  for (const r of rows) { for (const v of c.many ? c.many(r) : [c.get(r)]) if (typeof v === "string" && v && v.length <= 80) out.add(v); if (out.size >= 200) break; }
  return [...out].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
const pop = "rounded-lg bg-panel p-2.5 shadow-pop";
const field = inputClass;

/**
 * A list's toolbar: the view picker (with Add view), and on the right Filter, Sort and Options (layout, grouping,
 * fields). Changes to a view show a Save button. The filters that are on sit below as chips.
 */
export function ViewBar<T>(props: {
  columns: Column<T>[];
  v: ReturnType<typeof useViews>;
  /** A view that didn't save, after its retries. Without it, one line with Retry shows at the bottom. */
  onError?: (m: string, retry?: () => void) => void;
  /** The rows before filters, so Filter can list each value with its count. */
  base?: T[];
  count?: number;
  /** Every row there is, when `count` is only the first page of them: the count reads "1–50 of 1,284". */
  total?: number | null;
  noun?: string;
  /** More items for the Import / Export menu, like Import. */
  extra?: React.ReactNode;
  /** When boards need a higher plan: called instead of switching to a board. */
  kanbanLocked?: () => void;
  /** No longer used; the Options menu has the fields. */
  hideColumns?: boolean;
  /** False where the page has its own search box (Emails, Meetings, Notes, custom lists). */
  searchable?: boolean;
  /** A filter of the page's own before the search box, like People's Owner chip. */
  lead?: React.ReactNode;
  /** Filter keys `lead` shows, so they get no chip of their own below. */
  pinned?: string[];
  /** This list can be shown on a timeline. */
  timeline?: boolean;
  /** And as a gallery of cards. */
  gallery?: boolean;
  /** More switches in Display, from the page itself. */
  switches?: { label: string; on: boolean; set: (on: boolean) => void }[];
}) {
  const { columns, v, onError = listError, base, count, total, noun = "rows", extra, kanbanLocked, searchable = true, lead, pinned = [], timeline = false, gallery = false, switches = [] } = props;
  const LAID = LAYOUTS.filter((l) => (l.value !== "timeline" || timeline) && (l.value !== "gallery" || gallery));
  const app = useContext(AppCtx);
  // A page that passes rows but has none yet is loading: Filter and Export wait, and the count keeps its place.
  const loading = "base" in props && base === undefined;
  const counting = "count" in props && count == null;
  const [savingView, setSavingView] = useState(false);
  const [finding, setFinding] = useState(false);
  const findRef = useRef<HTMLInputElement>(null);
  const [pickOpen, setPickOpen, pickRef] = usePopover();
  const [optOpen, setOptOpen, optRef] = usePopover();
  const [sortOpen, setSortOpen, sortRef] = usePopover();
  const [filtOpen, setFiltOpen, filtRef] = usePopover();
  const [saveOpen, setSaveOpen, saveRef] = usePopover();
  const [ioOpen, setIoOpen, ioRef] = usePopover();
  const [filterCol, setFilterCol] = useState<{ key: string; x: number; y: number } | null>(null);
  // The advanced filter opens under its chip, or under the Filter button when it was just made from the Filter menu.
  const [advOpen, setAdvOpen] = useState<"chip" | "button" | null>(null);
  const advAnchor = useRef<HTMLButtonElement>(null);
  // The values of the rows themselves are offered too, where a field has no list of its own.
  const filterFields = useMemo(() => columns.map((c) => ({ key: c.key, label: colLabel(c), type: c.type, many: !!c.many, joined: c.joined, options: c.options ?? (advOpen && (c.type === "select" || c.type === "text") ? seenIn(base ?? [], c) : undefined) })), [columns, base, advOpen]);
  const sorts = sortsOf(v.config);
  const setSorts = (list: Sort[]) => v.setConfig(withSorts(v.config, list));
  const [colFind, setColFind] = useState("");
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<{ name: string; layout: Layout }>({ name: "", layout: "table" });
  const label = (key: string) => {
    const c = columns.find((x) => x.key === key);
    return c ? colLabel(c) : key;
  };
  const findCols = (list: Column<T>[]) => list.filter((c) => !colFind.trim() || colLabel(c).toLowerCase().includes(colFind.trim().toLowerCase()));
  const typeOf = (key: string) => columns.find((c) => c.key === key)?.type ?? "text";
  const filterText = (f: Filter) => {
    if (f.op === "in" || f.op === "nin") {
      const vals = (f.values ?? []).map((x) => valueLabel(typeOf(f.key), x));
      const op = f.op === "in" && f.quant === "none" ? "nin" : f.op;
      if (vals.some((x) => x.length > LONG_VALUE)) return `${opText(typeOf(f.key), op)} ${vals.length} ${vals.length === 1 ? "value" : "values"}`;
      return `${opText(typeOf(f.key), op)} ${vals.join(", ") || "nothing"}`;
    }
    return condText(typeOf(f.key), f);
  };
  const run = (fn: () => Promise<unknown>): Promise<unknown> => fn().catch((e) => onError(messageOf(e), () => void run(fn)));
  const saveView = (fn: () => Promise<unknown>) => {
    if (savingView) return;
    setSavingView(true);
    void run(() => fn().then(() => notify("Saved view"))).finally(() => setSavingView(false));
  };
  const choices = columns.filter((c) => !c.first && c.type === "select");
  const dates = columns.filter((c) => c.type === "date");
  const sums = columns.filter((c) => c.type === "number" || c.type === "currency");
  // On a plan without the board, a saved board view shows as its table (the view itself is kept).
  const layout = (v.config.layout === "kanban" && kanbanLocked) || (v.config.layout === "timeline" && !timeline) || (v.config.layout === "gallery" && !gallery) ? "table" : (v.config.layout ?? "table");
  const lanes = columns.filter(canGroup);
  const boardKey = lanes.find((c) => c.key === v.config.board)?.key ?? choices[0]?.key ?? lanes[0]?.key;
  const flip = (key: "empty" | "weekends", on: boolean, usual: boolean) => v.setConfig({ ...v.config, [key]: on === usual ? undefined : on });
  const toggles = [
    ...(layout === "kanban" || (layout === "list" && v.config.sections) ? [{ label: "Empty groups", on: v.config.empty ?? layout === "kanban", set: (on: boolean) => flip("empty", on, layout === "kanban") }] : []),
    ...(layout === "calendar" || layout === "timeline" ? [{ label: "Weekends", on: v.config.weekends ?? true, set: (on: boolean) => flip("weekends", on, true) }] : []),
    ...switches,
  ];
  // Who may change the open view: whoever made it, an owner or admin, or someone it's shared with to edit. Not while it's locked.
  const me = app?.session.user.id;
  const mayChange = !!v.open && !v.open.locked && (v.open.owner_id === me || (!v.open.private && app?.ws.role !== "member") || v.open.view_people.some((x) => x.user_id === me && x.can_edit));
  const layoutOf = (cfg: Partial<ViewConfig> | undefined) => LAYOUTS.find((l) => l.value === (cfg?.layout ?? "table"))!;
  const viewName = v.activeId ? (v.presets.find((p) => p.id === v.activeId)?.name ?? v.views?.find((x) => x.id === v.activeId)?.name ?? "View") : `All ${noun}`;
  const setLayout = (l: Layout) => (l === "kanban" && kanbanLocked ? kanbanLocked() : v.setConfig({ ...v.config, layout: l }));
  const item = `${MENU_ROW} hover:bg-hover`;
  const tile = (on: boolean) => `flex h-12 flex-col items-center justify-center gap-1 rounded-md text-[12px] transition-[background-color,box-shadow,color] duration-[var(--duration-fast)] active:bg-pressed ${on ? "bg-signal-soft text-signal-ink shadow-picked" : "text-muted shadow-chip hover:bg-hover hover:text-ink"}`;
  // Menus fit their longest item on one line; an open trigger looks pressed (the green ring is for the keyboard only).
  const menuBox = `${pop} w-max max-w-[min(22.5rem,calc(100vw-16px))] p-1`;
  const pressed = "aria-expanded:bg-pressed aria-expanded:text-ink";

  /** Every row this view shows (its filters, search and sort), with the fields it shows, as a CSV, Excel or JSON file. */
  const exportView = async (format: "csv" | "xlsx" | "json") => {
    if (!base) return;
    const list = applyView(base, columns, v.config);
    const cols = exportColumns(columns.filter((c) => isShown(c, v.config)));
    const rows = [cols.map((c) => c.label), ...list.map((r) => cols.map((c) => c.get(r)))];
    const title = v.activeId ? viewName : `All ${noun}`;
    const blob =
      format === "csv"
        ? new Blob(["\uFEFF" + toCsv(rows)], { type: "text/csv;charset=utf-8" })
        : format === "xlsx"
          ? new Blob([toXlsx(rows, title) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
          : new Blob([toJson(rows)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(v.activeId ? viewName : noun).replace(/\s+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };
  // The other views sit beside the open one as tabs, like Attio and Twenty; the rest stay in the picker.
  const tabs = [
    ...(v.activeId ? [{ id: null as string | null, name: `All ${noun}`, cfg: undefined as Partial<ViewConfig> | undefined }] : []),
    ...v.presets.filter((p) => p.id !== v.activeId).map((p) => ({ id: p.id as string | null, name: p.name, cfg: p.config as Partial<ViewConfig> | undefined })),
    ...(v.views ?? []).filter((x) => x.id !== v.activeId).map((x) => ({ id: x.id as string | null, name: x.name, cfg: x.config as Partial<ViewConfig> | undefined })),
  ].slice(0, 4);

  const pickRow = (id: string | null, text: string, cfg: Partial<ViewConfig> | undefined, removable: boolean) => (
    <div key={id ?? "all"} className="group/v flex items-center">
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          v.select(id);
          setPickOpen(false);
        }}
        className={`${item} min-w-0 flex-1`}
      >
        <span className="text-faint">{layoutOf(cfg).icon}</span>
        <span className="min-w-0 flex-1 wrap-anywhere">{text}</span>
        {v.views?.some((x) => x.id === id && x.private) ? <Lock size={12} aria-label="Private" className="shrink-0 text-faint" /> : null}
        {v.activeId === id ? <Check size={14} className="shrink-0 text-signal" /> : null}
      </button>
      {removable ? (
        <IconButton
          label="Delete view"
          align="end"
          className="size-7 opacity-0 group-hover/v:opacity-100 group-focus-within/v:opacity-100 focus-visible:opacity-100 hover:!text-danger"
          onClick={async () => {
            if (!(await askConfirm(`Delete “${text}”?`, { ok: "Delete", danger: true }))) return;
            void run(() => v.remove(id!));
          }}
        >
          <Trash size={13} />
        </IconButton>
      ) : null}
    </div>
  );

  return (
    <div className="contents">
      {/* View picker */}
      <div className="relative" ref={pickRef}>
        <button type="button" onClick={() => setPickOpen(!pickOpen)} aria-haspopup="menu" aria-expanded={pickOpen} className={`flex h-8 items-center gap-2 rounded-md px-2 text-[13px] font-medium hover:bg-hover ${pressed}`}>
          <span className="text-muted">{layoutOf(v.config).icon}</span>
          {viewName}
          {count != null ? <span className="font-normal text-faint tabular-nums">{countText(count, total)}</span> : counting ? <span aria-hidden className="bone inline-block h-3 w-6" /> : null}
          <ChevronRight size={13} className="rotate-90 text-faint" />
        </button>
        {pickOpen ? (
          <Floating anchor={pickRef} onClose={() => setPickOpen(false)} gap={6} role="menu" className={`${menuBox} min-w-72`}>
            {pickRow(null, `All ${noun}`, undefined, false)}
            {v.presets.map((p) => pickRow(p.id, p.name, p.config, false))}
            {(v.views ?? []).map((x) => pickRow(x.id, x.name, x.config, true))}
            {v.available ? (
              <form
                className="mt-1 space-y-2 border-t border-line p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!draft.name.trim()) return;
                  if (draft.layout === "kanban" && kanbanLocked) return kanbanLocked();
                  const made = draft.name.trim();
                  const layout = draft.layout;
                  void run(() => v.saveNew(made, { ...EMPTY_VIEW, v: 2, layout }).then(() => setDraft({ name: "", layout: "table" })));
                  setPickOpen(false);
                }}
              >
                <p className="label-mono">Add view</p>
                <input className={`${field} w-full`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="View name" aria-label="View name" />
                <div className="grid grid-cols-3 gap-1">
                  {LAID.map((l) => (
                    <button
                      key={l.value}
                      type="button"
                      aria-pressed={draft.layout === l.value}
                      onClick={() => setDraft({ ...draft, layout: l.value })}
                      className={tile(draft.layout === l.value)}
                    >
                      {l.value === "kanban" && kanbanLocked ? <Lock size={12} /> : l.icon}
                      {l.label}
                    </button>
                  ))}
                </div>
                <button type="submit" disabled={!draft.name.trim()} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-round bg-brand shadow-primary text-[12px] font-medium text-white hover:bg-brand-hover disabled:opacity-40 disabled:shadow-none">
                  <Plus size={13} /> Add view
                </button>
              </form>
            ) : null}
          </Floating>
        ) : null}
      </div>
      {v.open ? <ViewMenu key={v.open.id} v={v} view={v.open} /> : null}
      {tabs.length || v.available ? (
        <div className="hidden items-center gap-0.5 md:flex">
          {tabs.length ? <span aria-hidden className="mx-1.5 h-5 w-px bg-line-strong" /> : null}
          {tabs.map((t) => (
            <button key={t.id ?? "all"} type="button" onClick={() => v.select(t.id)} className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted transition-colors duration-[var(--duration-fast)] hover:bg-hover hover:text-ink">
              <span className="text-faint">{layoutOf(t.cfg).icon}</span>
              <span className="wrap-anywhere">{t.name}</span>
            </button>
          ))}
          {v.available ? (
            <IconButton label="Add view" onClick={() => setPickOpen(true)}>
              <Plus size={15} />
            </IconButton>
          ) : null}
        </div>
      ) : null}

      {lead ? <div className="ml-2 flex items-center">{lead}</div> : null}

      {/* Search: every column of every row, as you type. */}
      {searchable ? (
        <label className={`ml-2 flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted focus-within:text-ink max-sm:order-last max-sm:ml-0 max-sm:basis-full sm:max-w-72 ${finding || v.config.search ? "" : "max-sm:hidden"}`}>
          <SearchIcon size={14} className="shrink-0" />
          <input
            ref={findRef}
            type="search"
            value={v.config.search ?? ""}
            onChange={(e) => v.setConfig({ ...v.config, search: e.target.value })}
            onKeyDown={(e) => e.key === "Escape" && v.setConfig({ ...v.config, search: "" })}
            placeholder={`Search ${noun}`}
            aria-label={`Search ${noun}`}
            className="h-8 min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-faint"
          />
        </label>
      ) : null}

      <div className="ml-auto flex items-center gap-1">
        {/* On a phone the search box opens on its own line. */}
        {searchable ? (
          <IconButton label={`Find ${noun}`} aria-expanded={finding} className={`sm:hidden ${pressed}`} onClick={() => { flushSync(() => setFinding(!finding)); findRef.current?.focus(); }}>
            <SearchIcon size={15} />
          </IconButton>
        ) : null}
        {/* Save */}
        {v.available && v.dirty ? (
          v.activeId && !v.isPreset && mayChange ? (
            <IconButton label="Save view" variant="primary" aria-busy={savingView || undefined} onClick={() => saveView(() => v.update())}>
              {savingView ? <Loader size={3} className="text-white" /> : <Bookmark size={15} />}
            </IconButton>
          ) : (
            <div className="relative" ref={saveRef}>
              <IconButton label="Save as view" variant="primary" aria-busy={savingView || undefined} onClick={() => !savingView && setSaveOpen(!saveOpen)} aria-expanded={saveOpen} aria-haspopup="dialog">
                {savingView ? <Loader size={3} className="text-white" /> : <Bookmark size={15} />}
              </IconButton>
              {saveOpen ? (
                <Floating anchor={saveRef} onClose={() => setSaveOpen(false)} placement="bottom-end" gap={6}><form
                  className={`${pop} flex w-64 gap-1.5`}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!name.trim()) return;
                    const made = name.trim();
                    saveView(() => v.saveNew(made).then(() => setName("")));
                    setSaveOpen(false);
                  }}
                >
                  <input autoFocus className={`${field} min-w-0 flex-1`} value={name} onChange={(e) => setName(e.target.value)} placeholder="View name" aria-label="View name" />
                  <IconButton label="Save view" type="submit" variant="primary" align="end" disabled={!name.trim()}>
                    <Bookmark size={15} />
                  </IconButton>
                </form></Floating>
              ) : null}
            </div>
          )
        ) : null}

        {/* Import / Export */}
        {extra || base || loading ? (
          <div className="relative" ref={ioRef}>
            <button type="button" disabled={!extra && !base} onClick={() => setIoOpen(!ioOpen)} aria-haspopup="menu" aria-expanded={ioOpen} aria-label={extra ? "Import / Export" : "Export"} className={`flex h-8 items-center gap-1.5 rounded-round px-3 max-sm:px-2 text-[13px] font-medium whitespace-nowrap text-ink transition-[background-color,color,transform] duration-[var(--duration-fast)] hover:bg-hover active:scale-[0.98] active:bg-pressed disabled:pointer-events-none disabled:opacity-40 ${pressed}`}>
              <Download size={14} className="text-muted" />
              <span className="hidden sm:inline">{extra ? "Import / Export" : "Export"}</span>
              <ChevronRight size={12} className="rotate-90 text-faint max-sm:hidden" />
            </button>
            {ioOpen ? (
              <Floating anchor={ioRef} onClose={() => setIoOpen(false)} placement="bottom-end" gap={6} role="menu" className={`${menuBox} min-w-48`}>
                {extra ? (
                  <div onClick={() => setIoOpen(false)} className="flex flex-col gap-px">
                    {extra}
                  </div>
                ) : null}
                {extra && base ? <div aria-hidden className="-mx-1 my-1 h-px bg-line" /> : null}
                {base
                  ? EXPORTS.map((x) => (
                      <button
                        key={x.format}
                        type="button"
                        role="menuitem"
                        className={item}
                        onClick={() => {
                          void exportView(x.format);
                          setIoOpen(false);
                        }}
                      >
                        <Download size={14} className="shrink-0 text-faint" />
                        <span className="min-w-0 flex-1">{x.label}</span>
                      </button>
                    ))
                  : null}
              </Floating>
            ) : null}
          </div>
        ) : null}

        {/* Filter */}
        {base || loading ? (
          <div className="relative" ref={filtRef}>
            <IconButton label="Filter" disabled={!base} onClick={() => setFiltOpen(!filtOpen)} aria-haspopup="menu" aria-expanded={filtOpen} className={`${pressed} ${v.config.filters.length || ruleCount(v.config.where) ? "!text-signal-ink" : ""}`}>
              <FilterIcon size={15} />
            </IconButton>
            {filtOpen && base ? (
              <Floating anchor={filtRef} onClose={() => setFiltOpen(false)} placement="bottom-end" gap={6} role="menu" className={`${menuBox} max-h-96 min-w-56 overflow-y-auto`}>
                {columns.length > 12 ? <input autoFocus value={colFind} onChange={(e) => setColFind(e.target.value)} placeholder="Search fields" aria-label="Search fields" className={`${field} mb-1 w-full`} /> : null}
                {grouped(findCols(columns)).map((g) => (
                  <Fragment key={g.group ?? ""}>
                    {g.group ? groupHead(g.group) : null}
                    {g.cols.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        role="menuitem"
                        className={item}
                        onClick={(e) => {
                          const r = (e.currentTarget.closest("[role=menu]") ?? e.currentTarget).getBoundingClientRect();
                          setFilterCol({ key: c.key, x: Math.max(8, Math.min(r.left, window.innerWidth - 296)), y: r.top });
                          setFiltOpen(false);
                          setColFind("");
                        }}
                      >
                        <span className="text-faint">{c.icon}</span>
                        <span className="min-w-0 flex-1 wrap-anywhere">{c.label}</span>
                      </button>
                    ))}
                  </Fragment>
                ))}
                <div aria-hidden className="-mx-1 my-1 h-px bg-line" />
                <button
                  type="button"
                  role="menuitem"
                  className={item}
                  onClick={() => {
                    if (!v.config.where?.items.length) v.setConfig({ ...v.config, where: newGroup(filterFields) });
                    setFiltOpen(false);
                    setAdvOpen("button");
                  }}
                >
                  <Plus size={14} className="shrink-0 text-faint" />
                  <span className="min-w-0 flex-1">Advanced filter</span>
                </button>
              </Floating>
            ) : null}
            {advOpen && v.config.where ? (
              <Floating anchor={advOpen === "chip" ? advAnchor : filtRef} placement="bottom-end" gap={6} onClose={() => setAdvOpen(null)} role="dialog" aria-label="Advanced filter" className={`${pop} w-[min(42rem,calc(100vw-16px))]`}>
                <AdvancedFilter fields={filterFields} value={v.config.where} onChange={(where) => (v.setConfig({ ...v.config, where }), where ? null : setAdvOpen(null))} />
              </Floating>
            ) : null}
          </div>
        ) : null}

        {/* Sort */}
        <div className="relative" ref={sortRef}>
          <IconButton label="Sort" onClick={() => setSortOpen(!sortOpen)} aria-haspopup="dialog" aria-expanded={sortOpen} className={`${pressed} ${sorts.length ? "!text-signal-ink" : ""}`}>
            <ArrowUpDown size={15} />
          </IconButton>
          {sortOpen ? (
            <Floating anchor={sortRef} onClose={() => setSortOpen(false)} placement="bottom-end" gap={6} className={`${pop} w-72 space-y-2`}>
              <p className="label-mono">Sort by</p>
              {sorts.map((srt, i) => (
                <div key={i} className={`space-y-1.5 ${i ? "border-t border-line pt-2" : ""}`}>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <div className="min-w-0 flex-1">
                      <Select
                        className={`${field} w-full`}
                        value={srt.key}
                        ariaLabel={i ? "Then by" : "Sort by"}
                        onChange={(k) => setSorts(sorts.map((x, j) => (j === i ? { key: k, dir: x.key === k ? x.dir : firstDir(typeOf(k)) } : x)))}
                        options={columns.filter((c) => c.key === srt.key || !sorts.some((x) => x.key === c.key)).map((c) => ({ value: c.key, label: colLabel(c) }))}
                      />
                    </div>
                    <IconButton label="Remove sort" align="end" className="size-8 hover:!text-danger" onClick={() => setSorts(sorts.filter((_, j) => j !== i))}>
                      <X size={13} />
                    </IconButton>
                  </div>
                  <Segmented
                    value={srt.dir}
                    onChange={(d) => setSorts(sorts.map((x, j) => (j === i ? { ...x, dir: d } : x)))}
                    options={[
                      { value: "asc", label: "Ascending" },
                      { value: "desc", label: "Descending" },
                    ]}
                  />
                </div>
              ))}
              {sorts.length < 5 && columns.some((c) => !sorts.some((x) => x.key === c.key)) ? (
                <button
                  type="button"
                  onClick={() => {
                    const c = columns.find((x) => !sorts.some((y) => y.key === x.key))!;
                    setSorts([...sorts, { key: c.key, dir: firstDir(c.type) }]);
                  }}
                  className="flex h-7 items-center gap-1.5 rounded-round px-2.5 text-[12px] text-muted transition-colors duration-[var(--duration-fast)] hover:bg-hover hover:text-ink active:bg-pressed"
                >
                  <Plus size={12} /> Add sort
                </button>
              ) : null}
            </Floating>
          ) : null}
        </div>

        {/* Display: layout, grouping and fields */}
        <div className="relative" ref={optRef}>
          <button type="button" onClick={() => setOptOpen(!optOpen)} aria-haspopup="dialog" aria-expanded={optOpen} aria-label="Display" className={`flex h-8 items-center gap-1.5 rounded-round px-3 max-sm:px-2 text-[13px] font-medium whitespace-nowrap text-ink transition-[background-color,color,transform] duration-[var(--duration-fast)] hover:bg-hover active:scale-[0.98] active:bg-pressed ${pressed}`}>
            <Sliders size={14} className="text-muted" />
            <span className="hidden sm:inline">Display</span>
          </button>
          {optOpen ? (
            <Floating anchor={optRef} onClose={() => setOptOpen(false)} placement="bottom-end" gap={6} className={`${pop} max-h-[min(44rem,calc(100dvh-16px))] w-72 space-y-3 overflow-y-auto`}>
              <div className="space-y-1.5">
                <p className="label-mono">Layout</p>
                <div className="grid grid-cols-3 gap-1">
                  {LAID.map((l) => (
                    <button
                      key={l.value}
                      type="button"
                      aria-pressed={layout === l.value}
                      onClick={() => setLayout(l.value)}
                      className={tile(layout === l.value)}
                    >
                      {l.value === "kanban" && kanbanLocked ? <Lock size={13} /> : l.icon}
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>
              {layout === "kanban" && boardKey ? (
                <div className="space-y-1.5">
                  <p className="label-mono">Lanes by</p>
                  <Select className={`${field} w-full`} value={boardKey} ariaLabel="Lanes by" onChange={(k) => v.setConfig({ ...v.config, board: k, rows: v.config.rows === k ? undefined : v.config.rows })} options={lanes.map((c) => ({ value: c.key, label: c.label }))} />
                </div>
              ) : null}
              {layout === "kanban" && lanes.length > 1 ? (
                <div className="space-y-1.5">
                  <p className="label-mono">Rows by</p>
                  <Select className={`${field} w-full`} value={lanes.some((c) => c.key === v.config.rows) ? v.config.rows! : ""} ariaLabel="Rows by" onChange={(k) => v.setConfig({ ...v.config, rows: k || undefined })} options={[{ value: "", label: "No rows" }, ...lanes.filter((c) => c.key !== boardKey).map((c) => ({ value: c.key, label: c.label }))]} />
                </div>
              ) : null}
              {layout === "list" && lanes.length ? (
                <div className="space-y-1.5">
                  <p className="label-mono">Group by</p>
                  <Select className={`${field} w-full`} value={lanes.some((c) => c.key === v.config.sections) ? v.config.sections! : ""} ariaLabel="Group by" onChange={(k) => v.setConfig({ ...v.config, sections: k || undefined })} options={[{ value: "", label: "No grouping" }, ...lanes.map((c) => ({ value: c.key, label: c.label }))]} />
                </div>
              ) : null}
              {layout === "kanban" && sums.length ? (
                <div className="space-y-1.5">
                  <p className="label-mono">Lane totals</p>
                  <Select
                    className={`${field} w-full`}
                    value={v.config.total ?? DEFAULT_TOTAL}
                    ariaLabel="Lane totals"
                    onChange={(k) => v.setConfig({ ...v.config, total: k === DEFAULT_TOTAL ? undefined : k })}
                    options={[{ value: DEFAULT_TOTAL, label: "Default" }, { value: "", label: "None" }, ...sums.map((c) => ({ value: c.key, label: c.label }))]}
                  />
                </div>
              ) : null}
              {layout === "calendar" && dates.length ? (
                <div className="space-y-1.5">
                  <p className="label-mono">Date</p>
                  <Select className={`${field} w-full`} value={v.config.date ?? dates[0]!.key} ariaLabel="Date" onChange={(k) => v.setConfig({ ...v.config, date: k })} options={dates.map((c) => ({ value: c.key, label: c.label }))} />
                </div>
              ) : null}
              {layout === "table" && choices.length ? (
                <div className="space-y-1.5">
                  <p className="label-mono">Group by</p>
                  <Select
                    className={`${field} w-full`}
                    value={v.config.group ?? ""}
                    ariaLabel="Group by"
                    onChange={(g) => v.setConfig({ ...v.config, group: g || null })}
                    options={[{ value: "", label: "No grouping" }, ...choices.map((c) => ({ value: c.key, label: c.label }))]}
                  />
                </div>
              ) : null}
              {toggles.length ? (
                <div className="space-y-1">
                  <p className="label-mono">Show</p>
                  {toggles.map((t) => (
                    <label key={t.label} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[13px] hover:bg-hover">
                      <Checkbox checked={t.on} onChange={t.set} />
                      {t.label}
                    </label>
                  ))}
                </div>
              ) : null}
              {layout !== "calendar" && layout !== "timeline" ? (
                <div className="space-y-1">
                  <p className="label-mono">Fields</p>
                  {columns.length > 12 ? <input value={colFind} onChange={(e) => setColFind(e.target.value)} placeholder="Search fields" aria-label="Search fields" className={`${field} w-full`} /> : null}
                  <div className="max-h-56 space-y-0.5 overflow-y-auto">
                    {grouped(findCols(columns.filter((c) => !c.first))).map((g) => (
                      <Fragment key={g.group ?? ""}>
                        {g.group ? groupHead(g.group) : null}
                        {g.cols.map((c) => (
                        <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[13px] hover:bg-hover">
                          <Checkbox
                            checked={isShown(c, v.config)}
                            onChange={(on) => {
                              if (c.hide) {
                                const shown = v.config.shown ?? [];
                                v.setConfig({ ...v.config, shown: on ? [...shown, c.key] : shown.filter((k) => k !== c.key) });
                              } else v.setConfig({ ...v.config, hidden: on ? v.config.hidden.filter((k) => k !== c.key) : [...v.config.hidden, c.key] });
                            }}
                          />
                          {c.label}
                        </label>
                      ))}
                      </Fragment>
                    ))}
                  </div>
                </div>
              ) : null}
            </Floating>
          ) : null}
        </div>
      </div>

      {/* Filters that are on */}
      {v.config.filters.some((f) => !pinned.includes(f.key)) || ruleCount(v.config.where) ? (
        <div className="flex basis-full flex-wrap items-center gap-1.5">
          {v.config.filters.map((f, i) => pinned.includes(f.key) ? null : (
            <span key={i} className="inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-sm border border-line-strong bg-panel py-0.5 pr-1 pl-2 text-[12px] text-body">
              <span className="min-w-0 wrap-anywhere">
                <span className="font-medium">{label(f.key)}</span> {f.quant && f.quant !== "any" ? `${f.quant === "all" ? "all" : "none"} ` : ""}{filterText(f)}
              </span>
              <button type="button" aria-label="Remove filter" onClick={() => v.setConfig({ ...v.config, filters: v.config.filters.filter((_, j) => j !== i) })} className="rounded-sm p-0.5 text-faint hover:bg-hover hover:text-ink">
                <X size={11} />
              </button>
            </span>
          ))}
          {ruleCount(v.config.where) ? (
            <span className="inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-sm border border-line-strong bg-panel py-0.5 pr-1 pl-2 text-[12px] text-body">
              <button ref={advAnchor} type="button" aria-haspopup="dialog" aria-expanded={advOpen === "chip"} onClick={() => setAdvOpen(advOpen ? null : "chip")} className="min-w-0 text-left wrap-anywhere hover:text-ink">
                <span className="font-medium">Advanced filter</span> {countOf(ruleCount(v.config.where), "rules")}
              </button>
              <button type="button" aria-label="Remove advanced filter" onClick={() => (v.setConfig({ ...v.config, where: null }), setAdvOpen(null))} className="rounded-sm p-0.5 text-faint hover:bg-hover hover:text-ink">
                <X size={11} />
              </button>
            </span>
          ) : null}
          {v.config.filters.length + (ruleCount(v.config.where) ? 1 : 0) > 1 ? (
            <button type="button" onClick={() => (v.setConfig({ ...v.config, filters: [], where: null }), setAdvOpen(null))} className="h-6 px-1.5 text-[12px] text-muted hover:text-ink">
              Clear all
            </button>
          ) : null}
        </div>
      ) : null}
      {filterCol && base ? (() => {
        const col = columns.find((c) => c.key === filterCol.key);
        return col ? <ColumnMenu key={col.key} col={col} columns={columns} base={base} v={v} at={filterCol} onClose={() => setFilterCol(null)} /> : null;
      })() : null}
    </div>
  );
}

/** The count above a table: "1,284", or "1–50 of 1,284" when only the first page shows. */
export const countText = (count: number, total?: number | null) => (total != null && total > count ? `${count ? 1 : 0}–${fmtNum(count)} of ${fmtNum(total)}` : fmtNum(count));

/** A gray dash where a cell has nothing to show. Real zeros are printed by the column itself. */
const DASH = <span className="text-faint">—</span>;
const cell = (out: React.ReactNode) => (out === null || out === undefined || out === "" || out === false ? DASH : out);

/** Sort direction a column starts with: biggest or newest first for numbers and dates, A to Z for words. */
const firstDir = (type: FieldType) => (numeric(type) || type === "date" ? "desc" : "asc");

/**
 * A table whose headers sort with one click (then the other way, then off) and filter from a small icon, like a
 * spreadsheet. With a group column set, rows sit under folding group heads with their totals.
 */
export function ListTable<T extends { id: string }>({
  columns,
  base,
  rows: given,
  v,
  onOpen,
  onHover,
  footer,
  total,
  noun = "rows",
  onDelete,
  deleteNote,
  onCreate,
  onNew,
  onAdd,
  onRename,
  onCustomize,
  onError = listError,
  onClear,
  openId,
  actions,
  cardTag,
  more,
  board,
  laneTotal,
  onQuickCreate,
  quickLabel = "Name",
  boardLocked = false,
  card,
  fills = false,
  look: dayLook,
  timeline,
}: {
  /** What a board card opens with instead of the name, and the columns that covers. */
  card?: Face<T>;
  /** Makes records with what their group or day says (its status, its person, its date), and a sort decides the order in every layout. Lists of tasks. */
  fills?: boolean;
  /** What a day of the calendar shows for a record, instead of the name. */
  look?: (row: T) => React.ReactNode;
  /** Shows the list as bars on a timeline. */
  timeline?: TimelineTools<T>;
  /** The plan has no board (plans.ts): a board view shows as the table, and its saved layout is kept for later. */
  boardLocked?: boolean;
  /** More records match than are loaded (useFullSet): the next page loads as people scroll, and "Select all N" acts on every one. */
  more?: FullSet<T>["more"];
  /** Manual card order on the board (135): each record's position, and how to save new ones. */
  board?: { positionOf: (row: T) => number | null; place: (drop: Drop) => Promise<void> };
  /** What a board lane's header adds up, like the amount of its deals. */
  laneTotal?: (rows: T[]) => React.ReactNode;
  /** Makes a record from one typed value (a name, a domain, an email), for "+" in a board lane. Gives back its id. */
  onQuickCreate?: (text: string, values?: Record<string, unknown>) => Promise<string | void>;
  /** What that one value is, as the box's placeholder. */
  quickLabel?: string;
  columns: Column<T>[];
  base: T[];
  rows: T[];
  v: ReturnType<typeof useViews>;
  /** A small tag on each board card, like a deal's contract status. */
  cardTag?: (row: T) => React.ReactNode;
  onOpen: (row: T) => void;
  /** The pointer rests on a row: a page can start loading what a click would open. */
  onHover?: (row: T) => void;
  footer?: (col: Column<T>, index: number) => React.ReactNode;
  total?: (col: Column<T>, rows: T[]) => React.ReactNode;
  noun?: string;
  /** Deletes the ticked rows (with deleteLater, so they hide at once with Undo). Without it, ticked rows can only be exported. */
  onDelete?: (ids: string[]) => Promise<void> | void;
  /** What else goes with them, for the confirm. */
  deleteNote?: string;
  /** Makes a record from a name typed in the last row, and gives back its id. Throws when it fails, so the name stays. */
  onCreate?: (name: string) => Promise<string | void>;
  /** An "Add quote" row that opens an empty record instead of asking for a name. */
  onNew?: () => void;
  /** Empty rows to type or paste in, like a spreadsheet. Gets each row's values by their `fresh` key; answers in the same order. A pasted block can be undone. */
  onAdd?: (rows: Record<string, FieldValue>[], pasted: boolean, /** One id per row, the same when it's sent again, so a lost answer never adds it twice. */ ids: string[]) => Promise<Added[]>;
  /** Typing on a focused name renames the record. A click still opens it. */
  onRename?: (row: T, name: string) => Promise<void>;
  /** Opens this object's fields in Data model, from the + at the end of the headers. */
  onCustomize?: () => void;
  /** A save that failed while editing, after its retries. Without it, one line with Retry shows at the bottom. */
  onError?: (message: string, retry?: () => void) => void;
  /** "Clear filters" in an empty table also clears the page's own search box. Pass it only while that box has words. */
  onClear?: () => void;
  /** The row open in a side panel or reader, marked pale green. */
  openId?: string | null;
  /** More buttons for the ticked rows, next to Edit. `run` gets their ids; the selection clears after. */
  actions?: { label: string; icon: React.ReactNode; run: (ids: string[]) => Promise<unknown> | void }[];
}) {
  const [menu, setMenu] = useState<{ key: string; x: number; y: number } | null>(null);
  const [calcMenu, setCalcMenu] = useState<{ key: string; x: number; y: number; below?: boolean } | null>(null);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // The bulk action that's running, which shows the loader in place of its icon.
  const [running, setRunning] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);
  // The record just made from the last row, which arrives with a green flash.
  const [newId, setNewId] = useState<string | null>(null);
  useEffect(() => {
    if (!newId) return;
    const t = setTimeout(() => setNewId(null), 4000);
    return () => clearTimeout(t);
  }, [newId]);
  const app = useContext(AppCtx);
  const quick = onQuickCreate ?? onCreate;
  const [adding, setAdding] = useState<string | null>(null);
  const [addCol, setAddCol] = useState<{ x: number; y: number } | null>(null);
  const [focus, setFocusRaw] = useState<Cell | null>(null);
  // Where a selection of several cells started (shift+click or shift+arrows stretch it from here), like a spreadsheet.
  const [anchor, setAnchor] = useState<Cell | null>(null);
  // While a cell has focus, rows keep their places, so a row doesn't jump away when an edit changes its sort.
  const [frozen, setFrozen] = useState<string[] | null>(null);
  const setFocus = (c: Cell | null, extend = false) => {
    setFocusRaw(c);
    if (!extend) setAnchor(c);
    if (!c) setFrozen(null);
    else if (!frozen) setFrozen(given.map((r) => r.id));
  };
  const rows = frozen ? [...given].sort((a, b) => place(frozen, a.id) - place(frozen, b.id)) : given;
  const [editing, setEditing] = useState<(Cell & { seed?: string }) | null>(null);
  // The Sheet layout (197): a click picks a cell instead of opening the row, cells have grid lines, Ctrl+D fills
  // down, and the handle on the picked cells fills the rows it's dragged over.
  const sheetMode = v.config.layout === "sheet";
  const [fillTo, setFillTo] = useState<string | null>(null);
  const dragging = useRef(false);
  const tableRef = useRef<HTMLTableElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  // While the table is scrolled sideways, the sticky first column shows an edge, so the columns sliding under it look meant.
  const [sideways, setSideways] = useState(false);
  useEffect(() => {
    let box: HTMLElement | null = tableRef.current?.parentElement ?? null;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
    if (!box) return;
    const el = box;
    const check = () => setSideways(el.scrollLeft > 0);
    check();
    el.addEventListener("scroll", check, { passive: true });
    return () => el.removeEventListener("scroll", check);
  }, []);
  const hidden = columns.filter((c) => !c.first && !isShown(c, v.config));
  const show = (c: Column<T>) => (c.hide ? v.setConfig({ ...v.config, shown: [...(v.config.shown ?? []), c.key] }) : v.setConfig({ ...v.config, hidden: v.config.hidden.filter((k) => k !== c.key) }));
  const shown = columns.filter((c) => isShown(c, v.config));
  const span = shown.length + 1;
  const menuCol = menu ? columns.find((c) => c.key === menu.key) : null;
  const groupCol = v.config.group ? columns.find((c) => c.key === v.config.group) : null;
  const right = (c: Column<T>) => numeric(c.type);

  // A column's footer: the calculation picked for it in this view, else the page's own total, if any.
  const calcOf = (c: Column<T>) => v.config.calc?.[c.key];
  const summary = (c: Column<T>, list: T[]): React.ReactNode => {
    const k = calcOf(c);
    if (k)
      return (
        <>
          <span className="text-faint">{CALC_SHORT[k]}</span> <span className="text-ink">{formatAggregate(k, c.type, aggregate(k, list.map(c.sumAs ?? c.get)), c.currency)}</span>
        </>
      );
    return total ? total(c, list) : null;
  };
  const calcCol = calcMenu ? columns.find((c) => c.key === calcMenu.key) : null;
  // The footer row shows only when it has something to say: a page's own footer or total, or a calculation picked in
  // this view. Calculations are picked from a column's header menu.
  const foot = !!footer || shown.some((c) => calcOf(c) || (total && total(c, rows) != null));

  // Ticked rows, among the ones the filters still show. "Select all N" ticks every record the filters match, loaded
  // or not: the actions then fetch their ids page by page (more.all) before they run.
  const ticked = rows.filter((r) => picked.has(r.id));
  const allTicked = rows.length > 0 && ticked.length === rows.length;
  const matching = more && more.total > rows.length ? more.total : null;
  const [everyone, setEveryone] = useState(false);
  const every = everyone && allTicked && matching !== null;
  const tick = (id: string) => {
    const n = new Set(picked);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setPicked(n);
    setEveryone(false);
  };
  const clearPicks = () => {
    setPicked(new Set());
    setEveryone(false);
  };
  // Records the actions may need that aren't on screen ("Select all N"), by id.
  const fetched = useRef(new Map<string, T>());
  const known = new Map(given.map((r) => [r.id, r]));
  const rowsOf = (ids: string[]) => ids.map((id) => known.get(id) ?? fetched.current.get(id)).filter((r): r is T => !!r);
  /** The ids the bulk bar acts on: the ticked rows, or every matching record (by id alone when Edit and Export, which need each record, aren't the ones asking). */
  async function targetIds(c?: Command<React.ReactNode>): Promise<string[]> {
    if (!every || !more) return ticked.map((r) => r.id);
    if (more.ids && c && c.id !== "edit" && c.id !== "export") return more.ids();
    const list = applyView(await more.all(), columns, v.config);
    for (const r of list) fetched.current.set(r.id, r);
    return list.map((r) => r.id);
  }
  function exportCsv(list: T[]) {
    const out = exportColumns(shown);
    const text = toCsv([out.map((c) => c.label), ...list.map((r) => out.map((c) => c.get(r)))]);
    const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${noun.replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  /** An undo line for a change many rows took at once. */
  const undoLine = (text: string, undo: () => Promise<void>) => notify(text, { label: "Undo", run: () => void undo().catch((e) => onError(messageOf(e), () => void undo())) });
  // The rows hide at once with Undo (the page's onDelete uses deleteLater). The ticks stay, so rows that come back
  // (Undo, or a delete that failed) are still selected.
  async function removeIds(ids: string[]) {
    if (!onDelete || !ids.length || !(await askConfirm(`Delete ${countOf(ids.length, noun)}?`, { body: deleteNote, ok: "Delete", danger: true }))) return;
    try {
      await onDelete(ids);
    } catch (e) {
      onError(messageOf(e), () => void Promise.resolve(onDelete(ids)).catch((x) => onError(messageOf(x))));
    }
  }
  // The rows the Edit dialog sets a field on.
  const [editRows, setEditRows] = useState<T[]>([]);
  // One field set on every row: list saves go out as one bulk_update with one undo; other saves go row by row.
  async function editTicked(col: Column<T>, value: FieldValue) {
    const edit = col.edit;
    if (!edit) return;
    const sent: Promise<void>[] = [];
    const saves = collectSaves(() => editRows.forEach((r) => sent.push(edit.save(r, value))));
    const [done, ...rest] = await Promise.allSettled([saves.length && app ? applyBulk(app.sb, saves) : Promise.resolve(null), ...sent]);
    const failed = [done, ...rest].find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
    if (failed) throw failed.reason instanceof Error ? failed.reason : new Error(String(failed.reason));
    const res = done.status === "fulfilled" ? done.value : null;
    setBulk(false);
    clearPicks();
    if (res?.undo) undoLine(`${col.label} set on ${countOf(res.count, noun)}`, res.undo);
  }

  // One list of actions for a record or several (twenty-lessons 24): the bulk bar, the right-click menu on a row or
  // card, and ⌘K all show these, so each action is written once.
  const commands: Command<React.ReactNode>[] = [
    { id: "open", label: "Open", icon: <Expand size={15} />, scope: "one", run: (ids) => void (rowsOf(ids)[0] && onOpen(rowsOf(ids)[0]!)) },
    ...(columns.some((c) => c.edit && !c.first)
      ? [
          {
            id: "edit",
            label: "Edit",
            icon: <Pencil size={15} />,
            run: (ids: string[]) => {
              setEditRows(rowsOf(ids));
              setBulk(true);
            },
          },
        ]
      : []),
    ...(actions ?? []).map((a) => ({ id: `action:${a.label}`, label: a.label, icon: a.icon, run: a.run })),
    { id: "export", label: "Export to CSV", icon: <Download size={15} />, run: (ids) => exportCsv(rowsOf(ids)) },
    ...(onDelete ? [{ id: "delete", label: "Delete", icon: <Trash size={15} />, danger: true, run: (ids: string[]) => removeIds(ids) }] : []),
  ];
  /** Runs an action from the bulk bar, the right-click menu or ⌘K. What fails after its retries is one line. */
  async function runCommand(c: Command<React.ReactNode>, ids: string[], fromBar = false) {
    setRunning(c.id);
    try {
      await c.run(ids);
      // Actions that finish here clear the ticks; Edit clears them once it's applied, and Delete keeps them for Undo.
      if (fromBar && c.id !== "edit" && c.id !== "delete") clearPicks();
    } catch (e) {
      onError(messageOf(e), () => void runCommand(c, ids, fromBar));
    } finally {
      setRunning(null);
    }
  }
  const [ctx, setCtx] = useState<{ x: number; y: number; ids: string[] } | null>(null);
  /** Right-click on a row or card: its actions, or the ticked rows' when it's one of them. */
  const openMenu = (e: React.MouseEvent, r: T) => {
    e.preventDefault();
    const ids = picked.has(r.id) && ticked.length > 1 ? ticked.map((x) => x.id) : [r.id];
    // From the keyboard (the menu key, Shift+F10) there's no pointer: the menu opens at the row.
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const keyboard = e.clientX === 0 && e.clientY === 0;
    setCtx({ x: keyboard ? box.left + 24 : e.clientX, y: keyboard ? box.top + box.height : e.clientY, ids });
  };
  const menuEl = ctx ? (
    <CommandsAt
      at={ctx}
      label={ctx.ids.length === 1 ? single(noun) : countOf(ctx.ids.length, noun)}
      commands={commandsFor(commands, ctx.ids.length)}
      onPick={(c) => {
        const ids = ctx.ids;
        setCtx(null);
        void runCommand(c, ids);
      }}
      onClose={() => setCtx(null)}
    />
  ) : null;
  async function create(typed = adding) {
    const name = typed?.trim();
    if (!onCreate || !name || busy) return;
    setBusy(true);
    try {
      const id = await onCreate(name);
      if (typeof id === "string") setNewId(id);
      setAdding((a) => (a?.trim() === name ? "" : a));
    } catch (e) {
      // The typed name stays in the box, so Retry or Enter tries it again.
      onError(messageOf(e), () => void create(name));
    } finally {
      setBusy(false);
    }
  }

  // A header click sorts by that column alone (then the other way, then off); several sorts are set in Sort.
  function cycleSort(c: Column<T>) {
    const s = sortsOf(v.config)[0];
    const first = firstDir(c.type);
    const next: Sort | null = s?.key !== c.key ? { key: c.key, dir: first } : s.dir === first ? { key: c.key, dir: first === "asc" ? "desc" : "asc" } : null;
    v.setConfig(withSorts(v.config, next ? [next] : []));
  }

  // Rows split by the group column, in the column's own order, blanks last.
  const groups: { key: string; rows: T[] }[] = [];
  if (groupCol) {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const k = valueKey(groupCol.type, groupCol.get(r));
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    const order = groupCol.options ?? [];
    const rank = (k: string) => (k === "" ? 1e9 : order.includes(k) ? order.indexOf(k) : 1e6);
    groups.push(...[...m.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).map(([key, rows]) => ({ key, rows })));
  }

  // Editing in place. A focused cell has an outline; arrows, Tab and Enter move like a spreadsheet; typing or
  // Enter starts editing; Enter or Tab saves and moves on; Escape steps back without saving.
  const flat = groupCol ? groups.flatMap((g) => (folded.has(g.key) ? [] : g.rows)) : rows;
  // Long lists draw a page of rows at a time as people scroll (twenty-lessons 20); past the loaded rows, the next page
  // loads from the server. Rows wrap, so they keep their natural heights.
  const viewKey = JSON.stringify([v.config.filters, v.config.where, sortsOf(v.config), v.config.search, v.config.group]);
  const [drawn, setDrawn] = useState({ key: viewKey, n: PAGE_ROWS });
  if (drawn.key !== viewKey) setDrawn({ key: viewKey, n: PAGE_ROWS });
  const order = flat.slice(0, drawn.n);
  const drawnIds = new Set(order.map((r) => r.id));
  const moreToDraw = flat.length > drawn.n || !!more;
  const sentinel = useRef<HTMLTableRowElement>(null);
  const grow = useRef(() => {});
  grow.current = () => (flat.length > drawn.n ? setDrawn((d) => ({ ...d, n: d.n + PAGE_ROWS })) : more?.load());
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((seen) => seen.some((x) => x.isIntersecting) && grow.current(), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [moreToDraw, drawn.n, flat.length, more?.loading]);
  // ⌘K offers the same actions for what's picked: the ticked rows, else the row with focus, else the open record.
  const owner = useRef({});
  const shownNow = useContext(PageShown);
  const target = ticked.length ? ticked.map((r) => r.id) : focus?.row && known.has(focus.row) ? [focus.row] : openId && known.has(openId) ? [openId] : [];
  useEffect(() => {
    const el = tableRef.current ?? boardRef.current;
    if (!el || el.closest("[inert]") || !target.length) clearCommands(owner.current);
    else publishCommands({ noun, ids: target, commands: commandsFor(commands, target.length).map((c) => ({ ...c, run: (ids: string[]) => runCommand(c, ids) })) as Command[], live: () => !!(tableRef.current ?? boardRef.current)?.isConnected && !(tableRef.current ?? boardRef.current)?.closest("[inert]") }, owner.current);
  });
  useEffect(() => {
    const me = owner.current;
    return () => clearCommands(me);
  }, []);
  void shownNow;
  const searching = v.config.filters.length > 0 || ruleCount(v.config.where) > 0 || !!v.config.search?.trim() || !!onClear;
  // Empty rows under the records. What's typed in one stays here until its row is left, and is a record from then on.
  const firstKey = (columns.find((c) => c.first) ?? columns[0])?.key ?? "";
  const [drafts, setDrafts] = useState<Record<string, Record<string, FieldValue>>>({});
  const [refused, setRefused] = useState<Set<string>>(new Set());
  const [landed, setLanded] = useState<Map<string, string>>(new Map());
  const [used, setUsed] = useState<Set<string>>(new Set());
  const sending = useRef(new Set<string>());
  const [going, setGoing] = useState<ReadonlySet<string>>(new Set());
  const pasted = useRef(new Set<string>());
  const sendIds = useRef(new Map<string, string>());
  // Rows that were added, known at once: a page being left can still hold them as typed.
  const sent = useRef(new Set<string>());
  const pressed = useRef(false);
  const spare = !!onAdd && !groupCol && !moreToDraw && !searching;
  const here = new Set(base.map((r) => r.id));
  const arrived = [...landed].filter(([, id]) => here.has(id));
  const isUsed = (id: string) => used.has(id) || arrived.some(([b]) => b === id);
  /** The first empty rows, and as many more as it takes to show everything typed so far. */
  const blanks = (least: number) => {
    const last = Math.max(-1, ...Object.keys(drafts).map((id) => Number(id.slice(6))));
    const out: string[] = [];
    for (let n = 0; out.length < least || n <= last; n++) if (!isUsed(blankId(n))) out.push(blankId(n));
    return out;
  };
  const blankRows = spare ? blanks(Math.max(SPARE_ROWS, SHEET_ROWS - rows.length)) : [];
  /** Nothing in the list at all: it still opens as a sheet, ready for its first row. */
  const bare = !rows.length && !searching && !spare && !moreToDraw;
  /** Lines under a short list, so it always reads as a sheet and its totals sit at the bottom of the screen. */
  const lines = searching || spare || moreToDraw || groupCol ? 0 : Math.max(0, SHEET_ROWS - rows.length - (onCreate || onNew ? 1 : 0));
  const draftName = (id: string) => String(drafts[id]?.[firstKey] ?? "").trim();
  const freshOf = (c: Column<T> | undefined): CellLook | null => (c?.fresh ? (c.fresh.edit ?? c.edit ?? null) : null);
  // A row that has become a record gives its place, and the cell in use, to that record.
  const arrivedKey = arrived.map(([b]) => b).join();
  useEffect(() => {
    if (!arrivedKey) return;
    const now = new Map(arrived);
    const moved = <C extends Cell>(c: C | null) => (c && now.has(c.row) ? { ...c, row: now.get(c.row)! } : c);
    setUsed((s) => new Set([...s, ...now.keys()]));
    setLanded((m) => new Map([...m].filter(([b]) => !now.has(b))));
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([b]) => !now.has(b))));
    setFocusRaw(moved);
    setAnchor(moved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrivedKey]);
  async function addRows(ids: string[]) {
    const go = ids.filter((id) => !sending.current.has(id) && !sent.current.has(id) && draftName(id));
    if (!onAdd || !go.length) return;
    go.forEach((id) => sending.current.add(id));
    setGoing(new Set(sending.current));
    const values = go.map((id) =>
      Object.fromEntries(
        Object.entries(drafts[id]!).flatMap(([key, value]) => {
          const f = columns.find((c) => c.key === key)?.fresh;
          return !f || value === null ? [] : f.sends ? Object.entries(f.sends(value)) : [[f.key, f.to ? f.to(value) : value]];
        }),
      ),
    );
    let out: Added[];
    try {
      for (const id of go) if (!sendIds.current.has(id)) sendIds.current.set(id, crypto.randomUUID());
      out = await onAdd(values, go.some((id) => pasted.current.has(id)), go.map((id) => sendIds.current.get(id)!));
    } catch (e) {
      out = go.map(() => ({ id: null, error: messageOf(e) }));
    }
    go.forEach((id, i) => {
      sending.current.delete(id);
      if (out[i]?.id) sent.current.add(id);
    });
    setGoing(new Set(sending.current));
    setLanded((m) => new Map([...m, ...go.flatMap((id, i) => (out[i]?.id ? [[id, out[i]!.id!] as const] : []))]));
    const skipped = new Set(go.filter((_, i) => out[i]?.skipped));
    if (skipped.size) {
      skipped.forEach((id) => sendIds.current.delete(id));
      setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => !skipped.has(id))));
    }
    const failed = go.filter((id, i) => !out[i]?.id && !skipped.has(id));
    if (!failed.length) return;
    setRefused((s) => new Set([...s, ...failed]));
    const why = [...new Set(out.flatMap((x) => (x.error ? [x.error] : [])))];
    onError(failed.length === 1 ? why[0]! : `${countOf(failed.length, noun)} not added: ${why[0]}`, () => setRefused((s) => new Set([...s].filter((id) => !failed.includes(id)))));
  }
  const ready = Object.keys(drafts).filter((id) => id !== focus?.row && id !== editing?.row && draftName(id) && !refused.has(id) && !landed.has(id) && !isUsed(id));
  const readyKey = ready.join();
  const latest = useRef({ addRows, ready: Object.keys(drafts).filter((id) => draftName(id) && !refused.has(id) && !landed.has(id) && !isUsed(id)) });
  useEffect(() => {
    latest.current = { addRows, ready: Object.keys(drafts).filter((id) => draftName(id) && !refused.has(id) && !landed.has(id) && !isUsed(id)) };
  });
  useEffect(() => {
    if (!readyKey) return;
    // Not in the middle of a click: it may land on another cell of the same row.
    let t: ReturnType<typeof setTimeout>;
    const go = () => {
      if (pressed.current) t = setTimeout(go, 150);
      else void latest.current.addRows(readyKey.split(","));
    };
    t = setTimeout(go, 150);
    return () => clearTimeout(t);
  }, [readyKey]);
  const unsaved = Object.keys(drafts).some((id) => draftName(id) && !isUsed(id));
  useEffect(() => {
    const down = () => void (pressed.current = true);
    const up = () => void (pressed.current = false);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      // Leaving the page saves the row being typed.
      void latest.current.addRows(latest.current.ready);
    };
  }, []);
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);
  const rowIds = [...order.map((r) => r.id), ...blankRows];
  // Arrowing down near the last drawn row draws the next page first.
  if (focus && rowIds.indexOf(focus.row) >= drawn.n - 5 && flat.length > drawn.n) setDrawn({ ...drawn, n: drawn.n + PAGE_ROWS });
  const colKeys = shown.map((c) => c.key);
  const byId = new Map(order.map((r) => [r.id, r]));
  /** The next cell over. In an empty row it skips columns that can't be filled yet. */
  const step = (from: Cell, dr: number, dc: number): Cell | null => {
    let next = moveCell(rowIds, colKeys, from, dr, dc);
    while (next && dc && isBlank(next.row) && !freshOf(shown.find((c) => c.key === next!.col))) {
      const on = moveCell(rowIds, colKeys, next, 0, dc);
      if (!on || (on.row === next.row && on.col === next.col)) break;
      next = on;
    }
    return next;
  };
  const setDraft = (id: string, values: Record<string, FieldValue>) => {
    setRefused((s) => new Set([...s].filter((x) => x !== id)));
    setDrafts((d) => {
      const next = Object.fromEntries(Object.entries({ ...d[id], ...values }).filter(([, x]) => x !== null && x !== "" && x !== false));
      const { [id]: _, ...rest } = d;
      void _;
      if (!Object.keys(next).length) sendIds.current.delete(id);
      return Object.keys(next).length ? { ...rest, [id]: next } : rest;
    });
  };
  const beginBlank = (id: string, c: Column<T>, seed?: string) => {
    const edit = freshOf(c);
    setFocus({ row: id, col: c.key });
    if (!edit || sending.current.has(id) || landed.has(id)) return;
    if (edit.type === "checkbox") setDraft(id, { [c.key]: !drafts[id]?.[c.key] });
    else setEditing({ row: id, col: c.key, seed });
  };
  const commitBlank = (id: string, c: Column<T>, value: FieldValue, move?: [number, number]) => {
    const at = { row: id, col: c.key };
    setEditing(null);
    setDraft(id, { [c.key]: value });
    // Typing that ends without Enter or Tab ended with a click somewhere else.
    if (move) setFocus(step(at, move[0], move[1]) ?? at);
    else if (MENUS.has(freshOf(c)!.type)) setFocus(at);
    else setFocus(null);
  };
  const editOf = (c: Column<T>): CellEdit<T> | undefined => c.edit ?? (c.first && onRename ? { type: "text", value: (r) => String(c.get(r) ?? ""), save: async (r, x) => (x ? onRename(r, String(x)) : undefined) } : undefined);
  const begin = (r: T, c: Column<T>, seed?: string) => {
    setFocus({ row: r.id, col: c.key });
    if (c.edit?.type === "checkbox") void commit(r, c, !c.edit.value(r));
    else if (c.edit) setEditing({ row: r.id, col: c.key, seed });
  };
  async function commit(r: T, c: Column<T>, value: FieldValue, move?: [number, number]) {
    const here = { row: r.id, col: c.key };
    setEditing(null);
    setFocus(move ? (moveCell(rowIds, colKeys, here, move[0], move[1]) ?? here) : here);
    const edit = editOf(c);
    if (!edit || JSON.stringify(edit.value(r) ?? null) === JSON.stringify(value ?? null)) return;
    await saveNow(r, c, value);
  }
  /** A save that leaves the cell open, like each tick in a multi-select. What still fails after retrying offers Retry. */
  async function saveNow(r: T, c: Column<T>, value: FieldValue): Promise<void> {
    try {
      await editOf(c)?.save(r, value);
    } catch (e) {
      onError(messageOf(e), () => void saveNow(r, c, value));
    }
  }
  const range = focus && anchor ? cellRange(rowIds, colKeys, anchor, focus) : null;
  const inRange = (row: string, col: string) => Boolean(range && range.rows.length * range.cols.length > 1 && range.rows.includes(row) && range.cols.includes(col));
  /**
   * Save many cells at once (a paste, a fill, a clear): list fields go out in batches of cells with one undo
   * (applyCells, 197), others cell by cell. Cells that still fail after retrying are one line with Retry for them alone.
   */
  async function saveCells(list: { r: T; c: Column<T>; value: FieldValue }[], what: string) {
    const sent: Promise<void>[] = [];
    // Each cell's own gathered save, so the cells that fail can be tried again alone.
    const each = list.map((item) => ({ item, saves: collectSaves(() => sent.push(editOf(item.c)!.save(item.r, item.value))) }));
    const saves = each.flatMap((x) => x.saves);
    const [done, ...rest] = await Promise.allSettled([saves.length && app ? applyCells(app.sb, saves) : Promise.resolve(null), ...sent]);
    const thrown = [done, ...rest].find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
    if (thrown) return onError(messageOf(thrown.reason), () => void saveCells(list, what));
    const res = done.status === "fulfilled" ? done.value : null;
    const failed = new Set(res?.failed ?? []);
    const again = each.filter((x) => x.saves.some((f) => failed.has(f))).map((x) => x.item);
    if (res?.undo && !again.length) undoLine(what, res.undo);
    if (again.length) onError(`${countOf(again.length, "cells")} couldn't be saved${res?.error ? `: ${plainError(res.error)}` : ""}`, () => void saveCells(again, what));
  }
  /** Each cell takes the value of the cell it's filled from (fill down, the fill handle). */
  function fillCells(moves: FillMove[], what: string) {
    const list = moves.flatMap((m) => {
      const r = byId.get(m.row);
      const src = byId.get(m.from.row);
      const c = shown.find((x) => x.key === m.col);
      if (!r || !src || !c?.edit || c.first) return [];
      const value = c.edit.value(src) ?? null;
      return JSON.stringify(c.edit.value(r) ?? null) === JSON.stringify(value) ? [] : [{ r, c, value }];
    });
    if (list.length) void saveCells(list, `${what} ${countOf(list.length, "cells")}`);
  }
  // Copy and paste with the system clipboard as tab-separated text, so cells move to and from Sheets or Excel.
  useEffect(() => {
    if (!focus || editing) return;
    const skip = (e: Event) => Boolean((e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable=true], [role=dialog]"));
    const onCopy = (e: ClipboardEvent) => {
      if (skip(e) || !range) return;
      const grid = range.rows.map((id) => range.cols.map((key) => {
        const r = byId.get(id);
        const c = shown.find((x) => x.key === key);
        return r && c ? valueToText(c.get(r)) : c ? valueToText(drafts[id]?.[key]) : "";
      }));
      e.preventDefault();
      e.clipboardData?.setData("text/plain", toTsv(grid));
    };
    const onPaste = (e: ClipboardEvent) => {
      if (skip(e)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text) return;
      e.preventDefault();
      paste(text);
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  });
  /** Puts copied cells in from the cell in use. Whatever can't go in is said, never dropped quietly. */
  function paste(text: string) {
    if (!focus) return;
    const all = parseTsv(text);
    const empty = isBlank(range?.rows[0] ?? focus.row);
    const open = columns.filter((c) => freshOf(c));
    // A header says where its columns go, hidden ones too, and isn't a record itself.
    const head = empty ? readHeader(all, open.map((c) => ({ label: colLabel(c), fresh: c.fresh!.key, first: c.first }))) : null;
    const body = head ? all.slice(1) : all;
    const grid = body.slice(0, PASTE_ROWS);
    // A paste longer than the empty rows on screen makes as many as it needs.
    const from = rowIds.indexOf(range?.rows[0] ?? focus.row);
    const long = spare && from + grid.length > rowIds.length ? [...order.map((r) => r.id), ...blanks(from + grid.length - order.length)] : rowIds;
    const plan = head
      ? grid.flatMap((line, i) => line.flatMap((t, j) => (head[j]! >= 0 && long[from + i] ? [{ row: long[from + i]!, col: open[head[j]!]!.key, text: t }] : [])))
      : pastePlan(long, colKeys, focus, grid, range ?? undefined);
    const filled = (list: string[]) => list.filter((t) => t.trim()).length;
    const beyond = head ? 0 : Math.max(0, filled(grid.flat()) - filled(plan.map((p) => p.text)));
    const unnamed = head ? all[0]!.filter((t, j) => head[j]! < 0 && grid.some((line) => line[j]?.trim())).map((t) => t.trim() || "A column without a name") : [];
    const locked = new Map<string, number>();
    const list: { r: T; c: Column<T>; value: FieldValue }[] = [];
    const fresh = new Map<string, Record<string, FieldValue>>();
    let misfit = 0;
    for (const p of plan) {
      const r = byId.get(p.row);
      const c = columns.find((x) => x.key === p.col);
      const edit = c && (r ? editOf(c) : sending.current.has(p.row) || landed.has(p.row) ? null : freshOf(c));
      if (c && !edit && p.text.trim()) locked.set(colLabel(c), (locked.get(colLabel(c)) ?? 0) + 1);
      if (!c || !edit) continue;
      const value = textToValue(edit, p.text) ?? (edit.open && p.text.trim() ? p.text.trim() : p.text.trim() ? undefined : null);
      if (value === undefined) {
        misfit++;
        continue;
      }
      if (!r) fresh.set(p.row, { ...fresh.get(p.row), [c.key]: value });
      else if (JSON.stringify(editOf(c)!.value(r) ?? null) !== JSON.stringify(value ?? null)) list.push({ r, c, value });
    }
    for (const [id, values] of fresh) {
      if (fresh.size > 1) pasted.current.add(id);
      setDraft(id, values);
    }
    // Pasted rows are finished: they become records right away.
    if (fresh.size > 1) setFocus(null);
    if (body.length > grid.length) onError(`Only the first ${fmtNum(PASTE_ROWS)} rows were pasted`);
    if (unnamed.length) onError(`Not pasted, because the list has no column with this name: ${unnamed.join(", ")}`);
    const shut = [...locked.values()].reduce((n, x) => n + x, 0);
    if (shut) onError(`${countOf(shut, "cells")} ${shut === 1 ? "wasn't" : "weren't"} pasted: ${[...locked.keys()].join(" and ")} can't be typed in`);
    if (beyond) onError(`${countOf(beyond, "cells")} ${beyond === 1 ? "wasn't" : "weren't"} pasted: outside the table`);
    if (misfit) onError(`${misfit} ${misfit === 1 ? "cell wasn't" : "cells weren't"} pasted: the value doesn't fit the field`);
    if (list.length) void saveCells(list, `Pasted ${list.length} ${list.length === 1 ? "cell" : "cells"}`);
  }
  const shownTick = useContext(PageShown);
  useEffect(() => {
    if (!onNew) return;
    const check = () => {
      const box = tableRef.current ?? boardRef.current;
      if (!pendingNew || pendingNew.noun !== noun || Date.now() - pendingNew.at > 5000 || !box || box.closest("[inert]")) return;
      pendingNew = null;
      onNew();
    };
    check();
    window.addEventListener("app:new", check);
    return () => window.removeEventListener("app:new", check);
  }, [onNew, noun, shownTick]);
  // From the keyboard with no cell picked yet: J or ↓ picks the first row's first cell, like Linear.
  useEffect(() => {
    if (focus || editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !tableRef.current || tableRef.current.closest("[inert]")) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]")) return;
      if ((e.key === "j" || e.key === "ArrowDown") && rowIds[0] && colKeys[0]) {
        e.preventDefault();
        setFocus({ row: rowIds[0], col: colKeys[0] });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    if (!focus || editing) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]")) return;
      const r = byId.get(focus.row);
      const c = shown.find((x) => x.key === focus.col);
      const blank = isBlank(focus.row) && rowIds.includes(focus.row);
      if ((!r && !blank) || !c) return setFocus(null);
      const go = (dr: number, dc: number) => {
        const next = step(focus, dr, dc);
        // Down from the last row of a sheet goes to its new row line.
        if (!next && sheetMode && dr > 0 && onCreate && !moreToDraw) {
          e.preventDefault();
          setFocus(null);
          return setAdding("");
        }
        if (!next) return;
        e.preventDefault();
        setFocus(next, e.shiftKey && e.key.startsWith("Arrow"));
      };
      if (e.key === "ArrowDown") return go(1, 0);
      if (e.key === "ArrowUp") return go(-1, 0);
      if (e.key === "ArrowRight") return go(0, 1);
      if (e.key === "ArrowLeft") return go(0, -1);
      if (e.key === "Tab") return go(0, e.shiftKey ? -1 : 1);
      if (e.key === "Escape") return range && range.rows.length * range.cols.length > 1 ? setFocus(focus) : setFocus(null);
      // Delete clears every editable cell in a selection.
      if ((e.key === "Backspace" || e.key === "Delete") && range && range.rows.length * range.cols.length > 1) {
        e.preventDefault();
        for (const id of range.rows) if (isBlank(id) && drafts[id] && !sending.current.has(id)) setDraft(id, Object.fromEntries(range.cols.map((key) => [key, null])));
        const list = range.rows.flatMap((id) => range.cols.map((key) => ({ r: byId.get(id)!, c: shown.find((x) => x.key === key)! }))).filter(({ r, c }) => r && c?.edit && c.edit.type !== "checkbox" && c.edit.value(r) != null);
        if (!list.length) return;
        return void saveCells(list.map((x) => ({ ...x, value: null })), `Cleared ${list.length} ${list.length === 1 ? "cell" : "cells"}`);
      }
      // Ctrl+D (⌘D) in a sheet fills down: the top row of the picked cells, or the row above one row.
      if (sheetMode && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        return fillCells(fillDownPlan(rowIds, range ?? { rows: [focus.row], cols: [focus.col] }), "Filled");
      }
      if (!r) {
        const edit = freshOf(c);
        const clear = e.key === "Backspace" || e.key === "Delete";
        if (!edit || (e.key !== "Enter" && !clear && !(e.key === " " && edit.type === "checkbox") && !(startsTyping(e) && SEEDS.has(edit.type)))) return;
        e.preventDefault();
        if (clear) return sending.current.has(focus.row) ? undefined : setDraft(focus.row, { [c.key]: null });
        return beginBlank(focus.row, c, e.key.length === 1 && e.key !== " " ? e.key : undefined);
      }
      // ⌘Enter opens the row; Shift+Space ticks it for bulk actions.
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        return onOpen(r);
      }
      if (e.key === " " && e.shiftKey) {
        e.preventDefault();
        return tick(r.id);
      }
      if (e.key === "Enter") {
        e.preventDefault();
        return c.edit ? begin(r, c) : onOpen(r);
      }
      // A name is typed over, or opened for a fix with F2. It's never cleared.
      if (c.first && editOf(c) && (e.key === "F2" || startsTyping(e))) {
        e.preventDefault();
        setFocus({ row: r.id, col: c.key });
        return setEditing({ row: r.id, col: c.key, seed: e.key === "F2" ? undefined : e.key });
      }
      if (!c.edit) return;
      if (e.key === " " && c.edit.type === "checkbox") {
        e.preventDefault();
        return begin(r, c);
      }
      if ((e.key === "Backspace" || e.key === "Delete") && c.edit.type !== "checkbox") {
        e.preventDefault();
        return void commit(r, c, null);
      }
      if (startsTyping(e) && SEEDS.has(c.edit.type)) {
        e.preventDefault();
        begin(r, c, e.key);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    if (!focus) return;
    tableRef.current?.querySelector(`[data-cell="${CSS.escape(`${focus.row}:${focus.col}`)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (tableRef.current && !tableRef.current.contains(t) && !t.closest?.("[role=listbox], [role=dialog]")) {
        setFocusRaw(null);
        setAnchor(null);
        setFrozen(null);
      }
    };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [focus]);

  // Where each row sits, for the first rows' rise; only worked out while they're rising.
  // The fill handle sits on the last picked cell; dragging it marks the rows it will fill with a dashed line.
  const picks = range ?? (focus ? { rows: [focus.row], cols: [focus.col] } : null);
  const handleAt = sheetMode && picks && !editing ? { row: picks.rows[picks.rows.length - 1], col: picks.cols[picks.cols.length - 1] } : null;
  const filling = new Set(picks && fillTo ? fillPlan(rowIds, picks, fillTo).map((m) => `${m.row}\u0000${m.col}`) : []);
  /** Pressing the fill handle: the row under the pointer is where the fill stops; letting go fills. */
  const startFill = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const from = picks;
    if (!from) return;
    dragging.current = true;
    let to: string | null = null;
    const move = (ev: PointerEvent) => {
      const at = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-cell]")?.dataset.cell;
      to = at ? at.slice(0, at.indexOf(":")) : to;
      setFillTo(to);
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      dragging.current = false;
      setFillTo(null);
      if (to) fillCells(fillPlan(rowIds, from, to), "Filled");
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  };
  const row = (r: T) => {
    const on = picked.has(r.id);
    const arrive = r.id === newId ? "row-new" : "";
    return (
      <tr
        key={r.id}
        className={`group ${sheetMode ? "cursor-cell" : "cursor-pointer"} ${arrive} ${openId === r.id ? "row-sel" : ""}`}
        aria-current={openId === r.id || undefined}
        tabIndex={0}
        onPointerEnter={onHover ? () => onHover(r) : undefined}
        onContextMenu={(e) => openMenu(e, r)}
        onClick={sheetMode ? undefined : () => onOpen(r)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target === e.currentTarget) onOpen(r);
        }}
      >
        {shown.map((c, i) => {
          const focused = focus?.row === r.id && focus.col === c.key;
          const open = editing?.row === r.id && editing.col === c.key;
          const handle = handleAt?.row === r.id && handleAt.col === c.key;
          const fillLook = filling.has(`${r.id}\u0000${c.key}`) ? "outline-dashed outline-1 -outline-offset-1 outline-ink" : "";
          const handleRoom = handle && !c.first ? "relative" : "";
          const sheetLook = sheetMode ? `border-r border-line ${fillLook} ${handleRoom}` : "";
          return (
            <Td
              key={c.key}
              data-cell={`${r.id}:${c.key}`}
              onMouseDown={(e) => {
                // Shift+click stretches the selection without selecting text.
                if (e.shiftKey && focus) e.preventDefault();
                // In a sheet, pressing on a cell picks it, and dragging across cells picks them all.
                if (sheetMode && !e.shiftKey && !open && e.button === 0) {
                  e.preventDefault();
                  setFocus({ row: r.id, col: c.key });
                }
              }}
              onMouseEnter={(e) => {
                if (sheetMode && e.buttons === 1 && focus && !editing && !dragging.current) setFocus({ row: r.id, col: c.key }, true);
              }}
              onClick={(e) => {
                if (e.shiftKey && focus && !open) {
                  e.stopPropagation();
                  return setFocus({ row: r.id, col: c.key }, true);
                }
                // In a sheet a click picks the cell; a double click or typing edits it.
                if (sheetMode) {
                  e.stopPropagation();
                  if (!open) setFocus({ row: r.id, col: c.key });
                  return;
                }
                if (!c.edit) return;
                e.stopPropagation();
                if (!open) begin(r, c);
              }}
              className={`!h-10 ${c.first ? `sticky left-0 z-[5] bg-panel group-data-[scrolled]/tbl:shadow-stick ${on ? OVER.hover : ""} ${OVER.rowHover}` : `${on ? "bg-hover" : ""} group-hover:bg-hover group-active:bg-pressed`} ${right(c) ? "text-right tabular-nums" : ""} ${open ? `${c.first ? "" : "relative"} !bg-panel ${EDITING}` : ""} ${
                focused && !open ? "outline outline-1 -outline-offset-1 outline-ink" : open ? "" : inRange(r.id, c.key) ? "!bg-brand-soft" : c.edit ? "cursor-text hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-line-strong" : ""
              } ${i ? "" : "pl-(--gutter)"} ${sheetLook}`}
              onDoubleClick={
                sheetMode
                  ? (e) => {
                      // The name opens the record; other cells edit.
                      e.stopPropagation();
                      if (c.edit && !c.first) begin(r, c);
                      else onOpen(r);
                    }
                  : undefined
              }
            >
              {i === 0 ? (
                <span className="flex items-center gap-3">
                  <Checkbox label="Select row" checked={on} onChange={() => tick(r.id)} />
                  <span className="min-w-0 flex-1">{cell(c.render(r))}</span>
                </span>
              ) : (
                cell(c.render(r))
              )}
              {handle ? <span role="presentation" onPointerDown={startFill} className="absolute -right-1 -bottom-1 z-10 size-2 cursor-crosshair rounded-xs bg-ink" /> : null}
              {open && editOf(c) ? (
                <CellEditor edit={editOf(c)!} value={editOf(c)!.value(r)} seed={editing?.seed} label={c.label} right={right(c)} onCommit={(v, move) => commit(r, c, v, move)} onChange={(v) => void saveNow(r, c, v)} onCancel={() => setEditing(null)} onPaste={paste} />
              ) : null}
            </Td>
          );
        })}
        <td className={`h-10 border-b border-line ${on ? "bg-hover" : ""} group-hover:bg-hover group-active:bg-pressed`} />
      </tr>
    );
  };

  const blankRow = (id: string, n: number) => {
    const draft = drafts[id];
    const saving = landed.has(id) || going.has(id);
    const nameless = !!draft && !draftName(id) && focus?.row !== id && editing?.row !== id;
    return (
      <tr key={id} data-blank className="group">
        {shown.map((c) => {
          const edit = freshOf(c);
          const value = draft?.[c.key] ?? null;
          const focused = focus?.row === id && focus.col === c.key;
          const open = editing?.row === id && editing.col === c.key;
          const look = value === null || !edit ? null : c.first ? <span className="font-medium wrap-anywhere">{String(value)}</span> : c.tones && typeof value === "string" ? <Badge tone={c.tones[value] ?? "gray"}>{value}</Badge> : fieldCell({ key: c.key, label: c.label, type: edit.type, options: null, config: edit.config }, value, (x) => edit.people?.find((p) => p.value === x)?.label);
          return (
            <Td
              key={c.key}
              data-cell={`${id}:${c.key}`}
              onMouseDown={(e) => {
                if (e.shiftKey && focus) e.preventDefault();
                if (sheetMode && !e.shiftKey && !open && !editing && e.button === 0) {
                  e.preventDefault();
                  setFocus({ row: id, col: c.key });
                }
              }}
              onMouseEnter={(e) => {
                if (sheetMode && e.buttons === 1 && focus && !editing && !dragging.current) setFocus({ row: id, col: c.key }, true);
              }}
              onClick={(e) => {
                if (e.shiftKey && focus && !open) return setFocus({ row: id, col: c.key }, true);
                if (open) return;
                if (sheetMode || !edit) return setFocus({ row: id, col: c.key });
                beginBlank(id, c);
              }}
              onDoubleClick={sheetMode && edit ? () => beginBlank(id, c) : undefined}
              className={`!h-10 ${c.first ? "sticky left-0 z-[5] bg-panel pl-(--gutter) group-data-[scrolled]/tbl:shadow-stick" : ""} ${right(c) ? "text-right tabular-nums" : ""} ${open ? `${c.first ? "" : "relative"} !bg-panel ${EDITING}` : ""} ${
                focused && !open ? "outline outline-1 -outline-offset-1 outline-ink" : open ? "" : inRange(id, c.key) ? "!bg-brand-soft" : edit ? "cursor-text hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-line-strong" : ""
              }`}
            >
              {c.first ? (
                <span className="flex items-center gap-3">
                  <span className="flex size-4 shrink-0 items-center justify-center text-faint">{saving ? <Loader size={3} /> : !draft && n === 0 ? <Plus size={13} /> : null}</span>
                  <span className="min-w-0 flex-1">{look ?? (nameless ? <span className="text-danger">Name required</span> : !draft && n === 0 ? <span className="text-faint">Add {single(noun)}</span> : null)}</span>
                </span>
              ) : (
                look
              )}
              {open && edit ? (
                <CellEditor edit={{ ...edit, value: () => value, save: async () => {} }} value={value} seed={editing?.seed} label={c.label} right={right(c)} onCommit={(x, move) => commitBlank(id, c, x, move)} onChange={(x) => setDraft(id, { [c.key]: x })} onCancel={() => setEditing(null)} onPaste={paste} />
              ) : null}
            </Td>
          );
        })}
        <td className="h-10 border-b border-line" />
      </tr>
    );
  };

  // A view can show its rows as a board, a calendar, a list or a timeline instead of the table.
  const layout = (v.config.layout === "kanban" && boardLocked) || (v.config.layout === "timeline" && !timeline) ? "table" : (v.config.layout ?? "table");
  if (layout !== "table" && layout !== "sheet") {
    const lane = (key: string | null | undefined) => laneOf(columns.find((c) => c.key === key && canGroup(c)));
    const boardBy = lane(v.config.board) ?? laneOf(columns.find((c) => !c.first && c.type === "select")) ?? laneOf(columns.find(canGroup));
    const dateBy = columns.find((c) => c.key === v.config.date && c.type === "date") ?? columns.find((c) => c.type === "date") ?? null;
    const make = async (text: string, values: Record<string, unknown>, groups: { lane: NonNullable<ReturnType<typeof laneOf<T>>>; name: string }[]) => {
      const id = await (fills ? quick!(text, values) : quick!(text));
      // Where the group's value can't go along, the new record moves there right after.
      if (!fills && typeof id === "string") for (const g of groups) if (g.name) await g.lane.move?.({ id } as T, "", g.name);
      announceChange();
      return id;
    };
    const add = quick ? (groups: Parameters<typeof make>[2], text: string) => make(text, Object.assign({}, ...groups.map((g) => (g.name || g.lane.many ? g.lane.make?.(g.name) : null))), groups) : undefined;
    const day = dateBy?.fresh?.key;
    // A view saved before these worked differently looks as it did.
    const old = fills && !v.config.v;
    const shared = { columns, shown, onOpen, onError, onContext: openMenu, openId, addLabel: quickLabel, noun: single(noun), card: old && card ? { covers: card.covers, draw: (r: T) => card.draw(r, () => true), few: true } : card, onPlace: board?.place, sorted: fills && !old && sortsOf(v.config).length > 0, laneTotal: laneSum(columns, v.config.total, laneTotal) };
    return (
      <div ref={boardRef} key={`${layout}:${v.activeId}`} className="h-full min-h-0">
        {layout === "kanban" ? (
          <Board {...shared} rows={given} by={boardBy} across={v.config.rows && v.config.rows !== boardBy?.key ? lane(v.config.rows) : null} empty={v.config.empty ?? true} tag={cardTag} positionOf={board?.positionOf} more={more} onAdd={boardBy?.move ? add : undefined} />
        ) : layout === "calendar" ? (
          <CalendarView columns={columns} rows={given} by={dateBy} onOpen={onOpen} onError={onError} openId={openId} noun={single(noun)} look={dayLook} week={!!v.config.week} weekends={v.config.weekends ?? true} onWeek={(on) => v.setConfig({ ...v.config, week: on || undefined })} onAdd={fills && quick && day ? (d, text) => make(text, { [day]: d }, []) : undefined} />
        ) : layout === "timeline" ? (
          <TimelineView columns={columns} rows={given} tools={timeline!} zoom={v.config.zoom ?? "month"} weekends={v.config.weekends ?? true} onZoom={(z) => v.setConfig({ ...v.config, zoom: z === "month" ? undefined : z })} onOpen={onOpen} onContext={openMenu} openId={openId} noun={single(noun)} />
        ) : layout === "gallery" ? (
          <GalleryView rows={given} columns={columns} shown={shown} card={card} onOpen={onOpen} onContext={openMenu} openId={openId} />
        ) : (
          <GroupedList {...shared} rows={given} by={lane(v.config.sections)} empty={v.config.empty ?? false} positionOf={fills && !old ? board?.positionOf : undefined} onAdd={fills ? add : undefined} />
        )}
        {menuEl}
      </div>
    );
  }

  return (
    <div key={`${layout}:${v.activeId}`}>
      {/* Picked rows: the actions take the header row's place, on top where the eye already is (112, like Contracts). */}
      {ticked.length ? (
        <div role="toolbar" aria-label="Selected rows" className="sticky top-0 left-0 z-30 -mb-10 flex h-10 items-center gap-1 border-b border-line bg-signal-pale pr-2 pl-2">
          <Checkbox label="Select all" checked={allTicked} indeterminate={!allTicked} onChange={() => (allTicked ? clearPicks() : setPicked(new Set(rows.map((r) => r.id))))} className="mr-1.5" />
          <span className="text-[13px] font-medium tabular-nums">{every ? `All ${fmtNum(matching!)} selected` : `${fmtNum(ticked.length)} selected`}</span>
          {allTicked && matching !== null && !every ? (
            <button type="button" onClick={() => setEveryone(true)} className="ml-1 h-7 rounded-round px-2.5 text-[13px] font-medium text-ink hover:bg-hover active:bg-pressed">
              Select all {fmtNum(matching)}
            </button>
          ) : null}
          <span className="mr-auto" />
          {commandsFor(commands, every ? matching! : ticked.length)
            .filter((c) => c.id !== "open")
            .map((c) => (
              <IconButton
                key={c.id}
                label={c.label}
                className={c.danger ? "hover:!text-danger" : ""}
                disabled={!!running}
                aria-busy={running === c.id || undefined}
                onClick={async () => {
                  setRunning(c.id);
                  try {
                    await runCommand(c, await targetIds(c), true);
                  } catch (e) {
                    setRunning(null);
                    onError(messageOf(e));
                  }
                }}
              >
                {running === c.id ? <Loader size={3} className="text-faint" /> : c.icon}
              </IconButton>
            ))}
          <IconButton label="Clear selection" align="end" onClick={clearPicks}>
            <X size={15} />
          </IconButton>
        </div>
      ) : null}
      <table ref={tableRef} data-scrolled={sideways || undefined} className="group/tbl w-full border-separate border-spacing-0">
        <thead>
          <tr>
            {shown.map((c, i) => {
              const filtered = v.config.filters.some((f) => f.key === c.key);
              const sorted = sortsOf(v.config).find((x) => x.key === c.key)?.dir ?? null;
              const open = menu?.key === c.key;
              return (
                <Th key={c.key} aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"} style={c.first ? undefined : { minWidth: c.width ?? MIN_COL }} className={`group/h !h-10 !text-[12px] !text-faint ${i ? "" : "pl-(--gutter)"} ${c.first ? "sticky left-0 z-20 min-w-56 md:min-w-80 group-data-[scrolled]/tbl:shadow-stick" : ""} ${right(c) ? "text-right" : ""}`}>
                  {i === 0 ? (
                    <Checkbox
                      label="Select all"
                      checked={allTicked}
                      indeterminate={ticked.length > 0 && !allTicked}
                      onChange={() => (allTicked ? clearPicks() : setPicked(new Set(rows.map((r) => r.id))))}
                      className="mr-1.5"
                    />
                  ) : null}
                  <button type="button" className={`inline-flex items-center gap-1 text-left hover:text-ink ${sorted ? "text-ink" : ""}`} onClick={() => cycleSort(c)} aria-label={`Sort by ${c.label}`}>
                    {c.icon ? <span className="flex shrink-0 text-faint">{c.icon}</span> : null}
                    {c.label}
                    <span className={`flex w-3 justify-center ${sorted ? "text-ink" : "text-faint opacity-0 group-hover/h:opacity-100 group-focus-within/h:opacity-100"}`}>
                      <ArrowUp size={12} className={`transition-transform duration-[var(--duration-fast)] ${sorted === "desc" ? "rotate-180" : ""}`} />
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Filter ${c.label}`}
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    onClick={(e) => {
                      const r = (e.currentTarget.closest("th") ?? e.currentTarget).getBoundingClientRect();
                      setMenu(open ? null : { key: c.key, x: Math.max(8, Math.min(r.left, window.innerWidth - 296)), y: r.bottom + 4 });
                    }}
                    className={`-my-1 rounded-sm p-1 active:bg-pressed ${filtered ? "text-signal-ink" : open ? "text-ink" : "text-faint opacity-0 group-hover/h:opacity-100 group-focus-within/h:opacity-100 hover:text-ink focus-visible:opacity-100"}`}
                  >
                    <FilterIcon size={12} />
                  </button>
                </Th>
              );
            })}
            <th className="sticky top-0 z-10 h-10 w-12 border-b border-line bg-panel px-2 text-left">
              <IconButton
                label="Add a column"
                className="size-7"
                aria-haspopup="menu"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setAddCol(addCol ? null : { x: Math.max(8, Math.min(r.left, window.innerWidth - 248)), y: r.bottom + 4 });
                }}
              >
                <Plus size={14} />
              </IconButton>
            </th>
          </tr>
        </thead>
        <tbody>
          {groupCol
            ? groups.map((g) => {
                const shut = folded.has(g.key);
                return (
                  <Fragment key={`g:${g.key}`}>
                    <tr>
                      {shown.map((c, i) => (
                        <td key={c.key} className={`h-10 border-b border-line bg-canvas text-[13px] text-muted ${i === 0 ? "sticky left-0 z-[5] pr-2 pl-[calc(var(--gutter)-8px)] group-data-[scrolled]/tbl:shadow-stick" : "px-4 whitespace-nowrap"} ${right(c) ? "text-right tabular-nums" : ""}`}>
                          {i === 0 ? (
                            <button
                              type="button"
                              aria-expanded={!shut}
                              onClick={() => {
                                const n = new Set(folded);
                                if (shut) n.delete(g.key);
                                else n.add(g.key);
                                setFolded(n);
                              }}
                              className="flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-left transition-colors duration-[var(--duration-fast)] hover:bg-hover active:bg-pressed"
                            >
                              <ChevronRight size={13} className={`shrink-0 text-faint transition-transform duration-[var(--duration-fast)] ${shut ? "" : "rotate-90"}`} />
                              <span className="min-w-0 font-sans text-[12px] font-medium wrap-anywhere text-ink">{g.key === "" ? `No ${groupCol.label.toLowerCase()}` : valueLabel(groupCol.type, g.key)}</span>
                              <span className="text-faint tabular-nums">{fmtNum(g.rows.length)}</span>
                            </button>
                          ) : (
                            summary(c, g.rows)
                          )}
                        </td>
                      ))}
                      <td className="border-b border-line bg-canvas" />
                    </tr>
                    {shut ? null : g.rows.filter((r) => drawnIds.has(r.id)).map(row)}
                  </Fragment>
                );
              })
            : order.map(row)}
          {moreToDraw ? (
            <tr ref={sentinel} aria-hidden>
              <td colSpan={span} className="h-10 border-b border-line px-4">
                <span className="sticky left-4 flex h-10 items-center">{more?.loading || flat.length > drawn.n ? <Loader size={3} className="text-faint" /> : null}</span>
              </td>
            </tr>
          ) : null}
          {blankRows.map(blankRow)}
          {(onCreate || onNew) && !spare ? (
            <tr>
              <td colSpan={span} className="sticky left-0 h-10 border-b border-line p-0">
                {adding === null ? (
                  <button type="button" onClick={() => (onNew ? onNew() : setAdding(""))} className="flex h-10 w-full items-center gap-3 px-(--gutter) text-left text-[13px] text-muted transition-colors duration-[var(--duration-fast)] hover:bg-hover hover:text-ink active:bg-pressed">
                    <Plus size={13} /> Add {single(noun)}
                  </button>
                ) : (
                  <form
                    className="flex h-10 items-center gap-3 px-(--gutter)"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void create();
                    }}
                  >
                    {busy ? <Loader size={3} className="text-faint" /> : <Plus size={13} className="text-faint" />}
                    <input
                      autoFocus
                      value={adding}
                      disabled={busy}
                      onChange={(e) => setAdding(e.target.value)}
                      onKeyDown={(e) => e.key === "Escape" && setAdding(null)}
                      onBlur={() => !adding.trim() && setAdding(null)}
                      placeholder="Name"
                      aria-label="New record name"
                      className="h-7 w-72 rounded-md border border-ink bg-panel px-2 text-[13px] outline-none"
                    />
                  </form>
                )}
              </td>
            </tr>
          ) : null}
          {lines
            ? Array.from({ length: lines }, (_, n) => (
                <tr key={`bare:${n}`} data-blank>
                  {shown.map((c) => (
                    <Td key={c.key} className={`!h-10 ${c.first ? "sticky left-0 z-[5] bg-panel pl-(--gutter) group-data-[scrolled]/tbl:shadow-stick" : ""}`}>
                      {c.first && !n && bare && !onCreate && !onNew ? <span className="text-faint">No {noun} yet</span> : null}
                    </Td>
                  ))}
                  <td className="border-b border-line" />
                </tr>
              ))
            : null}
          {!rows.length && !spare && !bare ? (
            <tr>
              <td colSpan={span} className="p-0">
                <Empty
                  compact
                  figure="query"
                  title="No matches"
                  action={
                    searching ? (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          v.setConfig({ ...v.config, filters: [], where: null, search: "" });
                          onClear?.();
                        }}
                      >
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              </td>
            </tr>
          ) : null}
        </tbody>
        {foot ? (
          <tfoot>
            <tr>
              {shown.map((c, i) => {
                if (footer)
                  return (
                    <td key={c.key} className={`sticky bottom-0 h-10 border-t border-line bg-canvas px-4 text-[13px] whitespace-nowrap text-muted tabular-nums ${c.first ? "left-0 z-20 pl-(--gutter) group-data-[scrolled]/tbl:shadow-stick" : ""} ${right(c) ? "text-right" : ""}`}>
                      {footer(c, i)}
                    </td>
                  );
                const body = summary(c, rows);
                return (
                  <td key={c.key} className={`group/f sticky bottom-0 h-10 border-t border-line bg-canvas p-0 text-[13px] whitespace-nowrap text-muted tabular-nums ${c.first ? "left-0 z-20 group-data-[scrolled]/tbl:shadow-stick" : ""} ${right(c) ? "text-right" : ""}`}>
                    <button
                      type="button"
                      aria-label={`Calculate ${c.label}`}
                      aria-haspopup="menu"
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setCalcMenu(calcMenu?.key === c.key ? null : { key: c.key, x: Math.max(8, Math.min(r.left, window.innerWidth - 216)), y: r.top - 4 });
                      }}
                      className={`flex h-10 w-full items-center gap-1 px-4 hover:bg-hover active:bg-pressed ${c.first ? "pl-(--gutter)" : ""} ${right(c) ? "justify-end" : ""}`}
                    >
                      {body ?? <span className="text-faint opacity-0 group-hover/f:opacity-100 group-focus-within/f:opacity-100">Calculate</span>}
                    </button>
                  </td>
                );
              })}
              <td className="sticky bottom-0 h-10 border-t border-line bg-canvas" />
            </tr>
          </tfoot>
        ) : null}
      </table>
      {menu && menuCol ? (
        <ColumnMenu
          key={menu.key}
          col={menuCol}
          columns={columns}
          base={base}
          v={v}
          at={menu}
          onClose={() => setMenu(null)}
          calc={calcOf(menuCol) ?? null}
          onCalc={() => (setMenu(null), setCalcMenu({ key: menuCol.key, x: menu.x, y: menu.y, below: true }))}
        />
      ) : null}
      {calcMenu && calcCol ? (
        <CalcMenu
          col={calcCol}
          value={calcOf(calcCol) ?? null}
          at={calcMenu}
          onPick={(k) => {
            const next = { ...v.config.calc };
            if (k) next[calcCol.key] = k;
            else delete next[calcCol.key];
            v.setConfig({ ...v.config, calc: next });
            setCalcMenu(null);
          }}
          onClose={() => setCalcMenu(null)}
        />
      ) : null}
      {addCol ? <HiddenColumns columns={hidden} at={addCol} onShow={(c) => show(c)} onCustomize={onCustomize ? () => (setAddCol(null), onCustomize()) : undefined} onClose={() => setAddCol(null)} /> : null}
      {bulk ? <BulkEditDialog columns={columns} count={editRows.length} noun={editRows.length === 1 ? single(noun) : noun} onApply={editTicked} onClose={() => setBulk(false)} /> : null}
      {menuEl}
    </div>
  );
}

/** The view and state a shared link names, if this page's address has them. Read from the router: while one page opens from another, the window still has the old address. */
function readLink(q: { get: (key: string) => string | null }): { view: string | null; state: UrlView | null } | null {
  const view = q.get("view");
  const state = decodeView(q.get("f"));
  return view || state ? { view, state } : null;
}

/** A view's config with a link's filters, sorts and search on top. */
function withLink(c: ViewConfig, s: UrlView | null | undefined): ViewConfig {
  if (!s) return c;
  let out: ViewConfig = { ...c };
  if (s.filters) out.filters = s.filters;
  if (s.where !== undefined) out.where = s.where;
  if (s.sorts) out = withSorts(out, s.sorts);
  if (s.search) out.search = s.search;
  return out;
}

/** "companies" → "company", "people" → "person". */
const single = (n: string) => (n === "people" ? "person" : n.replace(/ies$/, "y").replace(/s$/, ""));

const place = (order: string[], id: string) => {
  const i = order.indexOf(id);
  return i < 0 ? order.length : i;
};

// Field types where typing a letter on a focused cell starts editing with that letter.
const SEEDS = new Set<EditType>(["text", "long_text", "number", "currency", "percent", "url", "email", "phone"]);

/** The edge a cell shows while it's edited: 1.5px of green inside its square corners. */
const EDITING = "shadow-[inset_0_0_0_1.5px_var(--color-signal)]";

/**
 * The editor for a cell while it's being edited. Choices, teammates and dates open a menu under the cell (the cell
 * keeps showing its value with a green edge); text and numbers are typed right in the cell.
 */
function CellEditor<T>({ edit, value, seed, label, right, onCommit, onChange, onCancel, onPaste }: { /** Several cells were pasted in the box: they go to the sheet. */ onPaste: (text: string) => void; edit: CellEdit<T>; value: FieldValue; seed?: string; label: string; right?: boolean; onCommit: (v: FieldValue, move?: [number, number]) => void; onChange: (v: FieldValue) => void; onCancel: () => void }) {
  const t = edit.type;
  if (t === "select" || t === "user" || t === "multi_select") return <CellChoices edit={edit} value={value} label={label} onCommit={onCommit} onChange={onChange} onCancel={onCancel} />;
  if (t === "date") return <CellDate value={value} label={label} onCommit={onCommit} onCancel={onCancel} />;
  return <CellInput edit={edit} value={value} seed={seed} label={label} right={right} onCommit={onCommit} onCancel={onCancel} onPaste={onPaste} />;
}

const tabMove = (back: boolean): [number, number] => [0, back ? -1 : 1];

function CellChoices<T>({ edit, value, label, onCommit, onChange, onCancel }: { edit: CellEdit<T>; value: FieldValue; label: string; onCommit: (v: FieldValue, move?: [number, number]) => void; onChange: (v: FieldValue) => void; onCancel: () => void }) {
  const { mark, anchor } = useParentAnchor();
  const multi = edit.type === "multi_select";
  const [picked, setPicked] = useState<string[]>(() => (multi ? asList(value) : typeof value === "string" && value ? [value] : []));
  const choices: Choice[] =
    edit.type === "user"
      ? (edit.people ?? []).map((p) => ({
          value: p.value,
          label: p.label,
          look: (
            <span className="flex min-w-0 items-center gap-2">
              <Avatar label={p.label} size={20} />
              <span className="min-w-0 wrap-anywhere">{p.label}</span>
            </span>
          ),
        }))
      : (edit.options ?? []).map((o) => ({ value: o, label: o, look: <ChoiceTag value={o} config={edit.config} /> }));
  // A teammate or choice no longer on the list still shows, so it can be seen and cleared.
  for (const v of picked) if (!choices.some((c) => c.value === v)) choices.push({ value: v, label: v, look: <ChoiceTag value={v} config={edit.config} /> });
  const now = (): FieldValue => (multi ? (picked.length ? picked : null) : (picked[0] ?? null));
  return (
    <>
      <span ref={mark} hidden />
      <ChoiceMenu
        anchor={anchor}
        label={label}
        choices={choices}
        picked={picked}
        multi={multi}
        placeholder={edit.type === "user" ? "Find a teammate" : "Find"}
        onPick={(v) => {
          if (!multi) return onCommit(v);
          // Several: each tick saves at once and the menu stays open.
          const next = picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v];
          setPicked(next);
          onChange(next.length ? next : null);
        }}
        onAdd={edit.open && !multi ? (text) => onCommit(text) : undefined}
        onClear={() => {
          if (!multi) return onCommit(null);
          setPicked([]);
          onChange(null);
        }}
        onClose={onCancel}
        onTab={(back) => onCommit(now(), tabMove(back))}
      />
    </>
  );
}

function CellDate({ value, label, onCommit, onCancel }: { value: FieldValue; label: string; onCommit: (v: FieldValue, move?: [number, number]) => void; onCancel: () => void }) {
  const { mark, anchor } = useParentAnchor();
  const day = typeof value === "string" && value ? value.slice(0, 10) : null;
  return (
    <>
      <span ref={mark} hidden />
      <DateMenu anchor={anchor} label={label} value={day} onPick={(d) => onCommit(d)} onClose={onCancel} onTab={(back) => onCommit(day, tabMove(back))} />
    </>
  );
}

/** Types whose one value can hold line breaks. */
const LINES = new Set<EditType>(["long_text", "rich_text", "address", "json"]);

function CellInput<T>({ edit, value, seed, label, right, onCommit, onCancel, onPaste }: { onPaste: (text: string) => void; edit: CellEdit<T>; value: FieldValue; seed?: string; label: string; right?: boolean; onCommit: (v: FieldValue, move?: [number, number]) => void; onCancel: () => void }) {
  const t = edit.type;
  const [was] = useState(() => (value === null || value === undefined ? "" : t === "datetime" && typeof value === "string" ? toLocalInput(value) : Array.isArray(value) ? value.join(", ") : String(value)));
  const [draft, setDraft] = useState(seed ?? was);
  const [bad, setBad] = useState(false);
  const done = useRef(false); // Enter, Tab and Escape finish once; the blur that follows does nothing
  const save = (move?: [number, number]) => {
    if (done.current) return;
    // What nobody changed isn't read again: 12.345 stays 12.345.
    const parsed = draft === was ? value : edit.read ? edit.read(draft) : t === "text" || t === "long_text" || t === "rich_text" || t === "address" ? (draft.trim() ? draft : null) : parseInput(t, draft, edit.config);
    if (parsed === undefined) return setBad(true);
    done.current = true;
    onCommit(parsed, move);
  };
  return (
    <input
      autoFocus
      type={t === "datetime" ? "datetime-local" : "text"}
      inputMode={t === "number" || t === "currency" || t === "percent" ? "decimal" : t === "email" ? "email" : t === "phone" ? "tel" : undefined}
      value={draft}
      aria-label={label}
      aria-invalid={bad || undefined}
      onFocus={(e) => (seed ? null : e.currentTarget.select())}
      onChange={(e) => {
        setDraft(e.target.value);
        setBad(false);
      }}
      onPaste={(e) => {
        const text = e.clipboardData.getData("text/plain");
        const grid = parseTsv(text);
        const several = (grid[0]?.length ?? 0) > 1 || (grid.length > 1 && !LINES.has(t) && !isListType(t));
        if (!several) return;
        e.preventDefault();
        done.current = true;
        onCancel();
        onPaste(text);
      }}
      onBlur={() => save()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          save([1, 0]);
        } else if (e.key === "Tab") {
          e.preventDefault();
          save(tabMove(e.shiftKey));
        } else if (e.key === "Escape") {
          e.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
      className={`absolute inset-0 z-[1] size-full min-w-0 bg-panel px-2 text-[13px] text-ink outline-none ${right ? "text-right tabular-nums" : ""} ${bad ? "shadow-[inset_0_0_0_1.5px_var(--color-danger)]" : EDITING}`}
    />
  );
}

/** The + at the end of the headers: hidden columns to show, and a way to the object's fields. */
function HiddenColumns<T>({ columns, at, onShow, onCustomize, onClose }: { columns: Column<T>[]; at: { x: number; y: number }; onShow: (c: Column<T>) => void; onCustomize?: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [find, setFind] = useState("");
  useEffect(() => {
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  const needle = find.trim().toLowerCase();
  const list = columns.filter((c) => !needle || colLabel(c).toLowerCase().includes(needle));
  return (
    <OnTop><div ref={ref} role="menu" aria-label="Hidden columns" className="rise fixed z-[60] w-60 rounded-lg bg-panel p-1 shadow-pop" style={{ left: at.x, top: at.y }}>
      {columns.length > 6 ? <input autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search fields" aria-label="Search fields" className={`${field} mb-1 w-full`} /> : null}
      <div className="max-h-72 overflow-y-auto">
        {grouped(list).map((g) => (
          <Fragment key={g.group ?? ""}>
            {g.group ? groupHead(g.group) : null}
            {g.cols.map((c) => (
              <button key={c.key} type="button" role="menuitem" onClick={() => onShow(c)} className={`${MENU_ROW} hover:bg-hover`}>
                <span className="text-faint">{c.icon}</span>
                <span className="min-w-0 flex-1 wrap-anywhere">{c.label}</span>
              </button>
            ))}
          </Fragment>
        ))}
        {!columns.length ? <p className="px-2 py-2 text-[12px] text-faint">All fields are showing</p> : null}
      </div>
      {onCustomize ? (
        <button type="button" role="menuitem" onClick={onCustomize} className="mt-1 flex h-8 w-full items-center gap-2 rounded-md border-t border-line px-2 text-left text-[13px] text-muted hover:bg-hover hover:text-ink active:bg-pressed">
          <Plus size={13} /> New field
        </button>
      ) : null}
    </div></OnTop>
  );
}

/** What a column's footer works out. Opens above the footer cell, or below the header when picked from its menu. */
function CalcMenu<T>({ col, value, at, onPick, onClose }: { col: Column<T>; value: Calc | null; at: { x: number; y: number; below?: boolean }; onPick: (k: Calc | null) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  const item = (k: Calc | null, text: string) => (
    <button key={k ?? "none"} type="button" role="menuitem" onClick={() => onPick(k)} className={`${MENU_ROW} hover:bg-hover`}>
      <span className="min-w-0 flex-1 wrap-anywhere">{text}</span>
      {value === k ? <Check size={13} className="shrink-0 text-signal" /> : null}
    </button>
  );
  return (
    <OnTop><div ref={ref} role="menu" aria-label={`Calculate ${col.label}`} className={`rise fixed z-[60] w-52 rounded-lg bg-panel p-1 shadow-pop ${at.below ? "" : "-translate-y-full"}`} style={{ left: at.x, top: at.y }}>
      {item(null, "None")}
      {calcsFor(col.type).map((k) => item(k, CALC_LABEL[k]))}
    </div></OnTop>
  );
}

/** The filter under a column header: tick the values to keep (applies at once), or add a condition. */
function ColumnMenu<T>({ col, columns, base, v, at, onClose, calc, onCalc }: { col: Column<T>; columns: Column<T>[]; base: T[]; v: ReturnType<typeof useViews>; at: { x: number; y: number }; onClose: () => void; calc?: Calc | null; onCalc?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const mine = v.config.filters.filter((f) => f.key === col.key);
  const inFilter = mine.find((f) => f.op === "in");
  const condFilter = mine.find((f) => f.op !== "in");
  // Values left after the other columns' filters, with how many rows have each.
  const [counts] = useState(() => {
    const others = applyView(base, columns, { ...v.config, filters: v.config.filters.filter((f) => f.key !== col.key), sort: null });
    const m = new Map<string, number>();
    for (const r of others) {
      // A related field counts each of its records' values once per row.
      const keys = col.many ? [...new Set(col.many(r).map((x) => valueKey(col.type, x)))] : [valueKey(col.type, col.get(r))];
      for (const k of keys.length ? keys : [""]) m.set(k, (m.get(k) ?? 0) + 1);
    }
    // A view saved before each choice was counted by itself keeps its ticked "SEO, Content".
    if (col.joined) for (const k of inFilter?.values ?? []) if (!m.has(k)) m.set(k, 0);
    const order = col.options ?? [];
    const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : 1e6);
    return [...m.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : rank(a) - rank(b) || (numeric(col.type) ? Number(a) - Number(b) : a.localeCompare(b))));
  });
  const picked = new Set(inFilter ? inFilter.values : counts.map(([k]) => k));
  // Long text (an email body) can't be ticked value by value: it filters by a condition only.
  const long = !!col.long || counts.some(([k]) => valueLabel(col.type, k).length > LONG_VALUE);
  const [find, setFind] = useState("");
  const ops = OPS[col.type] ?? OPS.text;
  const [cond, setCond] = useState<Filter>(condFilter ?? { key: col.key, op: ops[0]!.op, value: "" });
  const [condOpen, setCondOpen] = useState(!!condFilter || long);
  const [quant, setQuant] = useState<"any" | "all" | "none">(mine[0]?.quant ?? "any");
  const q = col.many && quant !== "any" ? { quant } : {};

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.("[role=listbox]")) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);

  const needle = find.trim().toLowerCase();
  const visible = counts.filter(([k]) => !needle || valueLabel(col.type, k).toLowerCase().includes(needle));
  const rest = v.config.filters.filter((f) => f.key !== col.key);
  // Ticking a box filters right away. All ticked means no value filter.
  const setPicked = (next: Set<string>) => {
    const values = counts.map(([k]) => k).filter((k) => next.has(k));
    v.setConfig({ ...v.config, filters: [...rest, ...(values.length < counts.length ? [{ key: col.key, op: "in" as Op, values, ...q }] : []), ...(condFilter ? [condFilter] : [])] });
  };
  const toggle = (k: string) => {
    const n = new Set(picked);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    setPicked(n);
  };
  const applyCond = () => {
    if (needsValue(cond.op) && !cond.value) return;
    v.setConfig({ ...v.config, filters: [...rest, ...(inFilter ? [inFilter] : []), { ...cond, key: col.key, ...q }] });
  };

  return (
    <OnTop><div ref={ref} role="dialog" aria-label={`${col.label} filter`} className="rise fixed z-[60] w-72 rounded-2xl bg-panel shadow-modal" style={{ left: at.x, top: at.y }}>
      {col.many ? (
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <span className="label-mono">Match</span>
          <div className="ml-auto">
            <Segmented
              value={quant}
              onChange={(x) => {
                setQuant(x);
                if (mine.length) v.setConfig({ ...v.config, filters: [...rest, ...mine.map((f) => ({ ...f, quant: x === "any" ? undefined : x }))] });
              }}
              options={[
                { value: "any", label: "Any" },
                { value: "all", label: "All" },
                { value: "none", label: "None" },
              ]}
            />
          </div>
        </div>
      ) : null}
      {long ? null : <div className="space-y-2 p-3">
        <div className="flex items-center gap-3 text-[12px]">
          <span className="label-mono">Show</span>
          <button type="button" className="ml-auto text-brand hover:underline" onClick={() => setPicked(new Set([...picked, ...visible.map(([k]) => k)]))}>
            All
          </button>
          <button type="button" className="text-brand hover:underline" onClick={() => setPicked(new Set([...picked].filter((k) => !visible.some(([x]) => x === k))))}>
            None
          </button>
        </div>
        {counts.length > 8 ? <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search values" aria-label="Search values" className={`${field} w-full`} autoFocus /> : null}
        <div className="max-h-64 overflow-y-auto border border-line">
          {visible.slice(0, 500).map(([k, n]) => (
            <label key={k} className="flex min-h-8 cursor-pointer items-center gap-2 px-2.5 py-1 text-[13px] hover:bg-hover active:bg-pressed">
              <Checkbox checked={picked.has(k)} onChange={() => toggle(k)} />
              <span className={`min-w-0 flex-1 wrap-anywhere ${k === "" ? "text-muted" : ""}`}>{valueLabel(col.type, k)}</span>
              <span className="text-[12px] text-faint">{n}</span>
            </label>
          ))}
          {!visible.length ? <p className="px-2.5 py-3 text-[12px] text-faint">No values</p> : null}
        </div>
      </div>}

      <div className={long ? "" : "border-t border-line"}>
        <button type="button" onClick={() => setCondOpen(!condOpen)} aria-expanded={condOpen} className="flex h-9 w-full items-center gap-2 px-3 text-left hover:bg-hover active:bg-pressed">
          <ChevronRight size={13} className={`text-faint transition-transform duration-[var(--duration-fast)] ${condOpen ? "rotate-90" : ""}`} />
          <span className="label-mono">Condition</span>
          {condFilter ? <span className="ml-auto text-[12px] text-signal-ink">On</span> : null}
        </button>
        {condOpen ? (
          <form
            className="space-y-2 px-3 pb-3"
            onSubmit={(e) => {
              e.preventDefault();
              applyCond();
            }}
          >
            <Select className={`${field} w-full`} value={cond.op} ariaLabel="Condition" onChange={(op) => setCond({ ...cond, op })} options={ops.map((o) => ({ value: o.op as Op, label: o.label }))} />
            {needsValue(cond.op) ? (
              <input
                className={`${field} w-full`}
                type={col.type === "date" && !DAY_OPS.some((d) => d.op === cond.op) ? "date" : numeric(col.type) || DAY_OPS.some((d) => d.op === cond.op) ? "number" : "text"}
                value={cond.value ?? ""}
                onChange={(e) => setCond({ ...cond, value: e.target.value })}
                placeholder={DAY_OPS.some((d) => d.op === cond.op) ? "Days" : "Value"}
                aria-label="Value"
              />
            ) : null}
            <div className="flex justify-end gap-1">
              {condFilter ? (
                <IconButton label="Remove condition" tip="top" onClick={() => v.setConfig({ ...v.config, filters: [...rest, ...(inFilter ? [inFilter] : [])] })}>
                  <Trash size={14} />
                </IconButton>
              ) : null}
              <IconButton label="Apply condition" tip="top" align="end" type="submit" variant="primary" disabled={needsValue(cond.op) && !cond.value}>
                <FilterIcon size={14} />
              </IconButton>
            </div>
          </form>
        ) : null}
      </div>

      {onCalc ? (
        <div className="border-t border-line">
          <button type="button" aria-haspopup="menu" onClick={onCalc} className="flex h-9 w-full items-center gap-2 px-3 text-left hover:bg-hover active:bg-pressed">
            <ChevronRight size={13} className="text-faint" />
            <span className="label-mono">Calculate</span>
            {calc ? <span className="ml-auto text-[12px] text-signal-ink">{CALC_LABEL[calc]}</span> : null}
          </button>
        </div>
      ) : null}
      {mine.length ? (
        <div className="border-t border-line bg-canvas p-1">
          <button type="button" className="flex h-8 w-full items-center rounded-md px-2.5 text-left text-[12px] text-muted hover:bg-hover hover:text-ink" onClick={() => (v.setConfig({ ...v.config, filters: rest }), onClose())}>
            Clear filter
          </button>
        </div>
      ) : null}
    </div></OnTop>
  );
}

/** Show a custom field's value in a table cell. */
export function formatValue(type: FieldType, v: Value) {
  if (blank(v)) return DASH;
  if (type === "currency") return fmtMoney(Number(v));
  if (type === "number") return fmtNum(Number(v));
  if (type === "date") return fmtDate(`${v}T00:00:00`, { year: true });
  if (type === "checkbox") return v ? "Yes" : "No";
  if (type === "url") return <span className="text-brand">{String(v)}</span>;
  return String(v);
}

