// Reports on work: facts about tasks turned into numbers, charts and lists. Pure, so a page, a dashboard and its shared link can't
// tell different stories. Cancelled tasks count nowhere.
import { nameFromEmail } from "./names.ts";
import { PRIORITIES } from "./projects.ts";
import { addDays } from "./quotes.ts";
import { median, monthLong, monthShort } from "./reports.ts";
import { timeText } from "./time.ts";

/** A task as `work_load` tells it. What's empty is left out. Days are the agency's. */
export type Fact = {
  id: string; code: string; title: string; project: string; state: string; kind: string; priority?: string; who?: string[]; labels?: string[]; by?: string; type?: string; /** Ids. */ cycle?: string; milestone?: string; modules?: string[];
  made: string; done?: string; /** Days from added to finished. */ took?: number; start?: string; due?: string; estimate?: number; /** Minutes logged so far, on open tasks with an estimate. */ logged?: number; /** Finished before the facts start, and only here for its time. */ past?: boolean;
};
type Named = [id: string, name: string, project: string];
export type Facts = {
  today: string; since: string; projects: { id: string; name: string; client?: string; in: string; archived?: boolean }[]; /** The team, and whoever else is in the facts. */ people: Record<string, string>; states: [name: string, kind: string][]; tasks: Fact[];
  labels: string[]; types: string[]; cycles: Named[]; milestones: Named[]; modules: Named[];
  time: { project: string; task?: string; who?: string; /** The address of someone without an account now. */ left?: string; day: string; minutes: number }[];
};

export type Span = "7" | "30" | "90" | "365" | "month" | "last_month" | "quarter" | "year";
export const SPANS: { value: Span; label: string }[] = [
  { value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "365", label: "Last 12 months" },
  { value: "month", label: "This month" }, { value: "last_month", label: "Last month" }, { value: "quarter", label: "This quarter" }, { value: "year", label: "This year" },
];
export const isSpan = (v: unknown): v is Span => SPANS.some((s) => s.value === v);
export type Dates = { from: string; to: string };
const monthOf = (day: string, by: number) => { const [y, m] = day.split("-").map(Number) as [number, number]; const n = y * 12 + m - 1 + by; return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}-01`; };
/** The days of a period up to today, and the same stretch before it to compare with. */
export function datesOf(p: Span, today: string): Dates & { before: Dates } {
  const long = Number(p);
  if (long) { const from = addDays(today, 1 - long); return { from, to: today, before: { from: addDays(from, -long), to: addDays(from, -1) } }; }
  const month = Number(today.slice(5, 7));
  if (p === "last_month") return { from: monthOf(today, -1), to: addDays(monthOf(today, 0), -1), before: { from: monthOf(today, -2), to: addDays(monthOf(today, -1), -1) } };
  const back = p === "month" ? 1 : p === "quarter" ? 3 : 12;
  const from = monthOf(today, p === "month" ? 0 : p === "quarter" ? -((month - 1) % 3) : 1 - month);
  // As many days of the month, quarter or year before, so a week in isn't compared with all of it.
  const start = monthOf(from, -back), days = Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000), end = addDays(start, days);
  return { from, to: today, before: { from: start, to: end < from ? end : addDays(from, -1) } };
}

export type Dim = "state" | "project" | "client" | "who" | "priority" | "labels" | "type" | "by" | "cycle" | "milestone" | "modules";
export const DIMS: { value: Dim; label: string; none: string }[] = [
  { value: "state", label: "Status", none: "No task" }, { value: "who", label: "Assignee", none: "Nobody" }, { value: "project", label: "Project", none: "" }, { value: "client", label: "Client", none: "No client" }, { value: "priority", label: "Priority", none: "No task" },
  { value: "labels", label: "Label", none: "No label" }, { value: "type", label: "Type", none: "No type" }, { value: "by", label: "Created by", none: "Nobody" }, { value: "cycle", label: "Cycle", none: "No cycle" }, { value: "milestone", label: "Milestone", none: "No milestone" }, { value: "modules", label: "Module", none: "No module" },
];
export const dimOf = (d: string | undefined) => DIMS.find((x) => x.value === d);

export type Measure = "made" | "done" | "open" | "late" | "hours" | "logged" | "took";
export const MEASURES: { value: Measure; label: string; hint: string; /** Counts what happened on days, so it has a period. */ dated: boolean }[] = [
  { value: "made", label: "Created tasks", hint: "In the period", dated: true }, { value: "done", label: "Finished tasks", hint: "In the period", dated: true },
  { value: "open", label: "Open tasks", hint: "Right now", dated: false }, { value: "late", label: "Overdue tasks", hint: "Right now", dated: false },
  { value: "hours", label: "Estimated hours", hint: "Of open tasks", dated: false }, { value: "logged", label: "Logged time", hint: "In the period", dated: true },
  { value: "took", label: "Time to finish", hint: "Median, finished in the period", dated: true },
];
export const measureOf = (m: string | undefined) => MEASURES.find((x) => x.value === m);
export function amount(m: Measure, n: number | null): string {
  if (n == null) return "—";
  if (m === "logged") return timeText(n);
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 1 });
  return m === "took" ? `${text} ${text === "1" ? "day" : "days"}` : m === "hours" ? `${text} h` : text;
}

export type Filter = { field: Dim; not: boolean; /** Names, or ids of people, projects, cycles, milestones and modules. "" is empty. */ values: string[] };
/** One thing that's counted: a task, or time logged on one. */
type Item = { t?: Fact; project: string; who?: string[]; day?: string; n: number };
export type Key = { key: string; label: string };

const SORT = new Intl.Collator("en", { numeric: true });

export function engine(f: Facts) {
  const projects = new Map(f.projects.map((p) => [p.id, p]));
  const tasks = f.tasks.filter((t) => t.kind !== "cancelled" && !t.past);
  const byId = new Map(f.tasks.map((t) => [t.id, t]));
  const person = (id: string) => (f.people[id] ? nameFromEmail(f.people[id]) : id.includes("@") ? nameFromEmail(id) : "Someone who left");
  // Every project can have a "Cycle 1", so those with the same name say which project they're of.
  const named = (list: Named[]) => { const n = new Map<string, number>(); for (const [, name] of list) n.set(name, (n.get(name) ?? 0) + 1); return new Map(list.map(([id, name, p]) => [id, n.get(name)! > 1 ? `${name}, ${projects.get(p)?.name ?? ""}` : name])); };
  const names = { cycle: named(f.cycles), milestone: named(f.milestones), modules: named(f.modules) };
  const one = (key: string | undefined, label = key): Key[] => (key ? [{ key, label: label ?? key }] : []);
  function keysOf(d: Dim, i: Item): Key[] {
    const t = i.t, p = projects.get(i.project);
    const own = (): Key[] => {
      switch (d) {
        case "project": return one(i.project, p?.name ?? "");
        case "client": return one(p?.client);
        case "who": return (i.who ?? []).map((id) => ({ key: id, label: person(id) }));
        case "by": return t?.by ? one(t.by, person(t.by)) : [];
        case "priority": return one(t ? (t.priority ?? "none") : undefined, PRIORITIES.find((x) => x.value === (t?.priority ?? "none"))?.label);
        case "labels": return (t?.labels ?? []).map((l) => ({ key: l, label: l }));
        case "modules": return (t?.modules ?? []).flatMap((id) => one(names.modules.has(id) ? id : undefined, names.modules.get(id)));
        case "cycle": case "milestone": { const id = t?.[d]; return one(id && names[d].has(id) ? id : undefined, names[d].get(id ?? "")); }
        default: return one(t?.[d]);
      }
    };
    const keys = own();
    return keys.length ? keys : [{ key: "", label: dimOf(d)!.none || "None" }];
  }
  const fits = (i: Item, filters: Filter[]) => filters.every((c) => !c.values.length || keysOf(c.field, i).some((k) => c.values.includes(k.key)) !== c.not);
  const inside = (day: string | undefined, r: Dates) => !!day && day >= r.from && day <= r.to;
  const isOpen = (t: Fact) => !t.done && t.kind !== "done";
  /** Still to do. What's open in an archived project isn't. */
  const isLive = (t: Fact) => isOpen(t) && !projects.get(t.project)?.archived;
  const isLate = (t: Fact) => isLive(t) && !!t.due && t.due < f.today;
  const as = (t: Fact, n: number, day?: string): Item => ({ t, project: t.project, who: t.who, day, n });
  function items(m: Measure, r: Dates, filters: Filter[] = []): Item[] {
    const all: Item[] = m === "logged" ? f.time.filter((e) => inside(e.day, r)).map((e) => ({ t: e.task ? byId.get(e.task) : undefined, project: e.project, who: e.who ? [e.who] : e.left ? [e.left] : [], day: e.day, n: e.minutes }))
      : m === "made" ? tasks.filter((t) => inside(t.made, r)).map((t) => as(t, 1, t.made))
      : m === "done" ? tasks.filter((t) => t.kind === "done" && inside(t.done, r)).map((t) => as(t, 1, t.done))
      : m === "took" ? tasks.filter((t) => t.kind === "done" && inside(t.done, r) && t.took != null).map((t) => as(t, t.took!, t.done))
      : m === "hours" ? tasks.filter((t) => isLive(t) && t.estimate && projects.get(t.project)?.in === "hours").map((t) => as(t, t.estimate!))
      : tasks.filter(m === "late" ? isLate : isLive).map((t) => as(t, 1));
    const some = filters.length ? all.filter((i) => fits(i, filters)) : all;
    const only = m === "hours" ? filters.filter((c) => c.field === "who" && !c.not && c.values.length) : [];
    // Hours are shared between the people on a task, so asking for some of them gives their part.
    return only.length ? some.map((i) => { const who = (i.who ?? []).filter((id) => only.every((c) => c.values.includes(id))); return who.length ? { ...i, who, n: (i.n * who.length) / i.who!.length } : i; }) : some;
  }
  const total = (m: Measure, list: number[]) => (m === "took" ? median(list) : list.reduce((n, x) => n + x, 0));
  /** What each value of a field has. A task of several people counts for each; its hours are shared between them. */
  function groups(m: Measure, list: Item[], d: Dim): (Key & { value: number; count: number })[] {
    const all = new Map<string, Key & { list: number[] }>();
    for (const i of list) {
      const keys = keysOf(d, i);
      for (const k of keys) {
        const at = all.get(k.key) ?? { ...k, list: [] };
        at.list.push(m === "hours" && d === "who" ? i.n / keys.length : i.n);
        all.set(k.key, at);
      }
    }
    const out = [...all.values()].map(({ list: l, ...k }) => ({ ...k, value: total(m, l) ?? 0, count: l.length }));
    return d === "state" || d === "priority" ? out.sort((a, b) => order(d, a.key) - order(d, b.key)) : out.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  }
  /** Columns and priorities have an order of their own. */
  const order = (d: Dim, key: string) => (d === "state" ? f.states.findIndex(([n]) => n === key) : PRIORITIES.findIndex((p) => p.value === key));
  /** Everything a filter on this field can look for, whether a task has it or not. */
  function choices(d: Dim): Key[] {
    const all = new Map<string, Key>();
    const none = { key: "", label: dimOf(d)!.none };
    if (d === "state") return f.states.map(([n]) => ({ key: n, label: n }));
    if (d === "project") return f.projects.map((p) => ({ key: p.id, label: p.name }));
    if (d === "priority") return PRIORITIES.map((p) => ({ key: p.value, label: p.label }));
    if (d === "labels" || d === "type") return [none, ...(d === "type" ? f.types : f.labels).map((n) => ({ key: n, label: n }))];
    for (const [key, label] of d === "who" || d === "by" ? Object.keys(f.people).map((id) => [id, person(id)] as const) : d === "client" ? f.projects.flatMap((p) => (p.client ? [[p.client, p.client] as const] : [])) : names[d]) all.set(key, { key, label });
    return [none, ...[...all.values()].sort((a, b) => SORT.compare(a.label, b.label))];
  }
  /** Whether a filter looks for something that's deleted, or that this person can't open. */
  const lost = (filters: Filter[]) => filters.some((c) => { const has = new Set(choices(c.field).map((k) => k.key)); return c.values.some((v) => !has.has(v)); });
  return { f, lost, cycle: (t: Fact) => names.cycle.get(t.cycle ?? "") ?? null, tasks, items, total, groups, choices, keysOf, fits, isOpen, isLate, person, project: (id: string) => projects.get(id)?.name ?? "", value: (m: Measure, r: Dates, filters?: Filter[]) => { const l = items(m, r, filters); return m === "took" && !l.length ? null : total(m, l.map((i) => i.n)); } };
}
export type Engine = ReturnType<typeof engine>;

export type Every = "auto" | "day" | "week" | "month";
export type Slot = { key: string; label: string; title: string; from: string; to: string };
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dayText = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));
/** The columns of a chart over time. Weeks start on Monday, and the first and last can be shorter. */
export function slots({ from, to }: Dates, every: Every = "auto"): Slot[] {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  // Too many columns can't be read, so days become weeks and weeks become months.
  const by = every === "month" || (every !== "day" && days > 120) || days > 370 ? "month" : every === "week" || days > 45 ? "week" : "day";
  const out: Slot[] = [];
  for (let at = from; at <= to; ) {
    const next = by === "day" ? addDays(at, 1) : by === "week" ? addDays(at, 7 - ((new Date(`${at}T12:00:00Z`).getUTCDay() + 6) % 7)) : monthOf(at, 1);
    const last = next <= to ? addDays(next, -1) : to;
    out.push({ key: at, from: at, to: last, label: by === "month" ? monthShort(at) : dayText(at), title: by === "month" ? monthLong(at) : at === last ? dayText(at) : `${dayText(at)} to ${dayText(last)}` });
    at = next;
  }
  return out;
}

export type WidgetKind = "number" | "over" | "ranking" | "progress" | "table" | "tasks" | "text";
export const KINDS: { value: WidgetKind; label: string; hint: string }[] = [
  { value: "number", label: "Number", hint: "One figure, next to the period before" }, { value: "over", label: "Over time", hint: "Columns by day, week or month" }, { value: "ranking", label: "Ranking", hint: "Bars by person, status, project and more" },
  { value: "progress", label: "Progress", hint: "How much is finished" }, { value: "table", label: "Table", hint: "Several figures side by side" }, { value: "tasks", label: "Task list", hint: "The tasks themselves" }, { value: "text", label: "Text", hint: "A heading or a note" },
];
export type Which = "open" | "late" | "done" | "made";
export const WHICH: { value: Which; label: string }[] = [{ value: "open", label: "Open tasks" }, { value: "late", label: "Overdue tasks" }, { value: "done", label: "Finished tasks" }, { value: "made", label: "Created tasks" }];
export type Widget = {
  id: string; kind: WidgetKind; title: string; /** Of the 4 columns of the grid. */ wide: 1 | 2 | 3 | 4; measure: Measure; /** Over time: created next to finished. */ flow: boolean; by: Dim; /** Over time: a color for each value of a field. */ split: Dim | null; every: Every;
  measures: Measure[]; which: Which; most: number; filters: Filter[]; text: string;
};
const pick = <T extends string>(v: unknown, list: readonly { value: T }[], or: T): T => list.find((x) => x.value === v)?.value ?? or;
const WIDE: Record<WidgetKind, 1 | 2 | 4> = { number: 1, over: 2, ranking: 2, progress: 2, table: 2, tasks: 4, text: 4 };
/** A widget as it's kept, made whole. One written by an older version, or by hand, still opens. */
export function readWidget(raw: unknown): Widget {
  const w = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = pick(w.kind, KINDS, "number");
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const measures = strings(w.measures).filter((m): m is Measure => !!measureOf(m));
  return {
    id: String(w.id ?? ""), kind, title: typeof w.title === "string" ? w.title.slice(0, 80) : "", wide: [1, 2, 3, 4].includes(w.wide as number) ? (w.wide as 1 | 2 | 3 | 4) : WIDE[kind],
    measure: kind === "over" ? pick(w.measure, MEASURES.filter((m) => m.dated), "done") : pick(w.measure, MEASURES, "open"), flow: w.flow === true, by: pick(w.by, DIMS, "who"), split: dimOf(w.split as string)?.value ?? null, every: ["day", "week", "month"].includes(w.every as string) ? (w.every as Every) : "auto",
    measures: measures.length ? [...new Set(measures)].slice(0, 5) : ["open", "late", "done"], which: pick(w.which, WHICH, "open"), most: typeof w.most === "number" ? Math.min(50, Math.max(1, Math.round(w.most) || 10)) : 10,
    filters: (Array.isArray(w.filters) ? w.filters : []).flatMap((c: Record<string, unknown>) => { const d = dimOf(c?.field as string); return d ? [{ field: d.value, not: c.not === true, values: strings(c.values) }] : []; }).slice(0, 10),
    text: typeof w.text === "string" ? w.text.slice(0, 2000) : "",
  };
}
/** What it's called when nobody named it. */
export function titleOf(w: Widget): string {
  if (w.title.trim()) return w.title.trim();
  const m = measureOf(w.measure)!.label, by = dimOf(w.by)!.label.toLowerCase();
  if (w.kind === "over") return w.flow ? "Created and finished" : w.split ? `${m} by ${dimOf(w.split)!.label.toLowerCase()}` : m;
  return w.kind === "number" ? m : w.kind === "ranking" ? `${m} by ${by}` : w.kind === "progress" ? `Progress by ${by}` : w.kind === "table" ? `Figures by ${by}` : w.kind === "tasks" ? WHICH.find((x) => x.value === w.which)!.label : "";
}

/** What a new dashboard can start with. */
export const STARTER: Partial<Widget>[] = [
  { kind: "number", measure: "done" }, { kind: "number", measure: "open" }, { kind: "number", measure: "late" }, { kind: "number", measure: "took" },
  { kind: "over", flow: true, wide: 2 }, { kind: "ranking", measure: "open", by: "who", wide: 2 }, { kind: "progress", by: "project", wide: 2 }, { kind: "tasks", which: "late", wide: 2 },
];
export const newWidget = (w: Partial<Widget>): Widget => readWidget({ ...w, id: crypto.randomUUID() });
/** The first day a dashboard needs facts from. Progress looks at all that's finished, two years back. */
export const sinceOf = (widgets: Widget[], span: Span, today: string): string => (widgets.some((w) => w.kind === "progress") ? addDays(today, -800) : datesOf(span, today).before.from);

export type Listed = { id: string; code: string; title: string; project: string; state: string; kind: string; who: string; due: string | null; done: string | null; late: boolean };
/** What a widget shows. Only this leaves the server for a shared link. */
export type Shown = { id: string; kind: WidgetKind; title: string; wide: 1 | 2 | 3 | 4; /** What it filters on isn't there. */ lost?: boolean } & (
  | { kind: "number"; value: string; sub: string }
  | { kind: "over"; measure: Measure; /** Created next to finished. */ flow: boolean; series: string[]; columns: { key: string; label: string; title: string; values: number[] }[]; empty: boolean }
  | { kind: "ranking"; rows: { label: string; value: number; text: string }[]; rest: number }
  | { kind: "progress"; rows: { label: string; done: number; all: number }[]; rest: number }
  | { kind: "table"; by: string; heads: string[]; rows: { label: string; cells: string[] }[]; rest: number }
  | { kind: "tasks"; rows: Listed[]; rest: number }
  | { kind: "text"; text: string }
);

/** The five series a chart has colors for. The rest is one gray one. */
const MOST = 5;
export function overTime(e: Engine, m: Measure | "flow", r: Dates, o: { filters?: Filter[]; split?: Dim | null; every?: Every } = {}) {
  const cols = slots(r, o.every);
  const at = (day: string) => { let i = cols.length - 1; while (i > 0 && cols[i]!.from > day) i--; return i; };
  let series: { name: string; measure: Measure; lists: number[][] }[];
  const empty = () => cols.map((): number[] => []);
  if (m === "flow") {
    series = (["made", "done"] as const).map((x) => { const lists = empty(); for (const i of e.items(x, r, o.filters)) lists[at(i.day!)]!.push(1); return { name: x === "made" ? "Created" : "Finished", measure: x, lists }; });
  } else {
    const list = e.items(m, r, o.filters);
    // A median can't be stacked, so time to finish has no colors.
    const split = m === "took" ? null : o.split;
    if (!split) { const lists = empty(); for (const i of list) lists[at(i.day!)]!.push(i.n); series = [{ name: measureOf(m)!.label, measure: m, lists }]; }
    else {
      const names = e.groups(m, list, split);
      const top = [...names].sort((a, b) => b.value - a.value).slice(0, names.length > MOST + 1 ? MOST : MOST + 1).map((g) => g.key);
      const shown = names.filter((g) => top.includes(g.key));
      series = shown.map((g) => ({ name: g.label, measure: m, lists: empty() }));
      if (shown.length < names.length) series.push({ name: "The rest", measure: m, lists: empty() });
      for (const i of list) for (const k of e.keysOf(split, i)) { const n = shown.findIndex((g) => g.key === k.key); (series[n < 0 ? series.length - 1 : n]!).lists[at(i.day!)]!.push(i.n); }
    }
  }
  return { series: series.map((s) => s.name), columns: cols.map((c, i) => ({ key: c.key, label: c.label, title: c.title, values: series.map((s) => e.total(s.measure, s.lists[i]!) ?? 0) })), empty: series.every((s) => s.lists.every((l) => !l.length)) };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function listed(e: Engine, which: Which, r: Dates, filters: Filter[] = []): Listed[] {
  const rows = e.items(which, r, filters).map((i) => i.t!);
  const day = (t: Fact) => (which === "done" ? t.done! : which === "made" ? t.made : (t.due ?? "9999"));
  rows.sort((a, b) => (which === "done" || which === "made" ? cmp(day(b), day(a)) : cmp(day(a), day(b))) || SORT.compare(a.code, b.code));
  return rows.map((t) => ({ id: t.id, code: t.code, title: t.title, project: e.project(t.project), state: t.state, kind: t.kind, who: (t.who ?? []).map(e.person).join(", "), due: t.due ?? null, done: t.done ?? null, late: e.isLate(t) }));
}

export function show(e: Engine, w: Widget, span: Span): Shown {
  const s = shown(e, w, span);
  return w.kind !== "text" && e.lost(w.filters) ? { ...s, lost: true } : s;
}
function shown(e: Engine, w: Widget, span: Span): Shown {
  const r = datesOf(span, e.f.today);
  const head = { id: w.id, title: titleOf(w), wide: w.wide };
  const cut = <T>(rows: T[]) => ({ rows: rows.slice(0, w.most), rest: Math.max(0, rows.length - w.most) });
  switch (w.kind) {
    case "number": {
      const m = measureOf(w.measure)!;
      const before = m.dated ? amount(w.measure, e.value(w.measure, r.before, w.filters)) : "";
      return { ...head, kind: "number", value: amount(w.measure, e.value(w.measure, r, w.filters)), sub: before === "—" ? "Nothing in the period before" : before ? `${before} in the period before` : "Right now" };
    }
    case "over": {
      return { ...head, kind: "over", flow: w.flow, measure: w.flow ? "done" : w.measure, ...overTime(e, w.flow ? "flow" : w.measure, r, w) };
    }
    case "ranking": return { ...head, kind: "ranking", ...cut(e.groups(w.measure, e.items(w.measure, r, w.filters), w.by).map((g) => ({ label: g.label, value: g.value, text: amount(w.measure, g.value) }))) };
    case "progress": {
      const all = new Map<string, { label: string; done: number; all: number }>();
      for (const t of e.tasks) {
        const i: Item = { t, project: t.project, who: t.who, n: 1 };
        if (!e.fits(i, w.filters)) continue;
        for (const k of e.keysOf(w.by, i)) { const at = all.get(k.key) ?? { label: k.label, done: 0, all: 0 }; at.all++; if (!e.isOpen(t)) at.done++; all.set(k.key, at); }
      }
      return { ...head, kind: "progress", ...cut([...all.values()].sort((a, b) => b.all - a.all || a.label.localeCompare(b.label))) };
    }
    case "table": {
      const parts = w.measures.map((m) => new Map(e.groups(m, e.items(m, r, w.filters), w.by).map((g) => [g.key, g])));
      const keys = new Map(parts.flatMap((p) => [...p.values()].map((g) => [g.key, g.label] as const)));
      const rows = [...keys].map(([key, label]) => ({ label, first: parts[0]!.get(key)?.value ?? 0, cells: w.measures.map((m, i) => { const g = parts[i]!.get(key); return g ? amount(m, g.value) : m === "took" ? "—" : amount(m, 0); }) })).sort((a, b) => b.first - a.first || a.label.localeCompare(b.label));
      return { ...head, kind: "table", by: dimOf(w.by)!.label, heads: w.measures.map((m) => measureOf(m)!.label), ...cut(rows.map(({ label, cells }) => ({ label, cells }))) };
    }
    case "tasks": return { ...head, kind: "tasks", ...cut(listed(e, w.which, r, w.filters)) };
    case "text": return { ...head, kind: "text", text: w.text };
  }
}

/** Hours of an estimate that aren't logged yet: below zero when more was logged than planned. Null for a task without an estimate. */
export const hoursLeft = (t: Fact) => (t.estimate ? t.estimate - (t.logged ?? 0) / 60 : null);
/** What an open task still asks for: itself, or the part of its hours that's left. */
export const stillTo = (i: Item, unit: "tasks" | "hours") => (unit === "hours" ? (i.n * Math.max(0, hoursLeft(i.t!)!)) / i.t!.estimate! : i.n);

export type LoadRow = Key & { late: number; week: number; next: number; later: number; none: number; total: number };
/** Open work for each person by when it's due: overdue, until Sunday, the two weeks after, later and without a date. */
export function workload(e: Engine, unit: "tasks" | "hours", filters: Filter[] = []): LoadRow[] {
  const sunday = addDays(e.f.today, (7 - new Date(`${e.f.today}T12:00:00Z`).getUTCDay()) % 7), then = addDays(sunday, 14);
  const all = new Map<string, LoadRow>();
  for (const i of e.items(unit === "hours" ? "hours" : "open", { from: "", to: "" }, filters)) {
    const due = i.t!.due, at = !due ? "none" : due < e.f.today ? "late" : due <= sunday ? "week" : due <= then ? "next" : "later";
    const keys = e.keysOf("who", i);
    for (const k of keys) {
      const row = all.get(k.key) ?? { ...k, late: 0, week: 0, next: 0, later: 0, none: 0, total: 0 };
      const n = unit === "hours" ? stillTo(i, unit) / keys.length : 1;
      row[at] += n; row.total += n;
      all.set(k.key, row);
    }
  }
  return [...all.values()].sort((a, b) => Number(!a.key) - Number(!b.key) || b.total - a.total || a.label.localeCompare(b.label));
}
