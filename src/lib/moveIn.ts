// The file ClickUp or Asana exports, read into projects and tasks (docs/logic.md, section 44). Pure, so tests load it
// directly. The database checks every row again (import_tasks in db/045_moving_in.sql).
import { orderOf, readDay, readText } from "./moves.ts";
import { parseDay } from "./calendarGrid.ts";
import { nameFromEmail } from "./names.ts";
import type { Doc, Rich } from "./rich.ts";
import type { Priority, StateKind } from "./projects.ts";

export type Source = "clickup" | "asana";
export const SOURCE: Record<Source, string> = { clickup: "ClickUp", asana: "Asana" };
/** At most this many tasks in one file, the same as in the database. */
export const MOST_TASKS = 20_000;
export const MAX_MOVE_FILE = 30_000_000;
export const BATCH = 200;
const MOST_FIELDS = 50, MOST_STATES = 20;

type Said = { text: string; by: string; at: string | null };
type Check = { name: string; items: { text: string; done: boolean }[] };
export type Task = {
  key: string; project: string; up: string | null; title: string; text: string; status: string; /** Finished in the other app. */ closed: boolean; done: string | null; created: string | null; start: string | null; due: string | null;
  people: string[]; labels: string[]; priority: Priority; /** Hours. */ estimate: number | null; said: Said[]; checks: Check[]; links: { url: string; title: string }[]; extra: Record<string, string>; /** What has to be done before it. */ after: string[];
};
export type Found = {
  source: Source;
  projects: { key: string; name: string; /** The folder and space it was in. */ place: string; tasks: number }[];
  people: { key: string; name: string; email: string; tasks: number }[];
  statuses: { name: string; kind: StateKind; tasks: number }[];
  fields: { name: string; hint: string }[];
  tasks: Task[];
};

// Cells --------------------------------------------------------------------------------------------------------------------

const clean = (s: string | undefined) => { const v = (s ?? "").trim(); return v === "null" || v === "NaN" || v === "undefined" || v === "[]" || v === "{}" ? "" : v; };
const json = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };
/** "[a, b]", '["a","b"]' or "a, b". */
export function listOf(cell: string): string[] {
  const s = clean(cell);
  if (!s) return [];
  const all = json(s);
  const parts = Array.isArray(all) ? all.map((x) => (x && typeof x === "object" ? String((x as { name?: unknown }).name ?? "") : String(x))) : s.replace(/^\[([\s\S]*)\]$/, "$1").split(",");
  return [...new Set(parts.map((x) => x.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean))];
}
/** A moment as ISO, from milliseconds since 1970 or a written date. */
function momentOf(cell: string): string | null {
  const s = clean(cell);
  if (/^\d{12,13}$/.test(s)) return new Date(Number(s)).toISOString();
  const t = /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s.replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2").replace(/ UTC$/, "Z")) : NaN;
  if (Number.isFinite(t)) return new Date(t).toISOString();
  const day = /^\d{5}(\.\d+)?$/.test(s) ? readDay(s, { today: "2000-01-01", dayFirst: false }) : s ? dayText(s) : null;
  return day ? `${day}T12:00:00.000Z` : null;
}
/** The words around a date, like the weekday and the time, are left out. */
const dayText = (s: string) => parseDay(s.replace(/^[a-z]+day,?\s+/i, "").replace(/(\d)(st|nd|rd|th)\b/gi, "$1").replace(/[, ]+(at )?\d{1,2}:\d{2}.*$/i, ""));
/** A day in the agency's own time zone. */
function dayOf(cell: string, zone: string, dayFirst: boolean): string | null {
  const s = clean(cell);
  if (!s) return null;
  if (/^\d{12,13}$/.test(s)) return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Number(s)));
  return /^\d{1,2}[/.-]/.test(s) || /^\d{5}(\.\d+)?$/.test(s) ? readDay(s.replace(/,.*$/, ""), { today: "2000-01-01", dayFirst }) : /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : dayText(s);
}
/** Hours, from milliseconds, "10h 5m" or "10:05". */
export function hoursOf(cell: string): number | null {
  const s = clean(cell).toLowerCase(), clock = /^(\d+):(\d{2})(?::\d{2})?$/.exec(s), said = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(w|d|h|m)/g)];
  const n = /^\d+$/.test(s) ? Number(s) / 3_600_000 : clock ? Number(clock[1]) + Number(clock[2]) / 60 : said.reduce((sum, [, v, u]) => sum + Number(v) * { w: 40, d: 8, h: 1, m: 1 / 60 }[u as "w" | "d" | "h" | "m"], 0);
  return Math.round(n * 100) / 100 || null;
}
/** Line breaks that were written as the two signs \\n. */
const lines = (s: string) => (s.includes("\n") ? s : s.replace(/\\r?\\n|\\n/g, "\n"));
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(s);
export function priorityFrom(cell: string): Priority {
  const s = clean(cell).toLowerCase();
  return /^(1|urgent|critical|highest|asap|p0)$/.test(s) ? "urgent" : /^(2|high|p1)$/.test(s) ? "high" : /^(3|normal|medium|med|p2)$/.test(s) ? "medium" : /^(4|low|lowest|p3)$/.test(s) ? "low" : "none";
}
/** What kind a status is, by its name. The person can still change it. */
export function kindOf(name: string): StateKind {
  const s = name.trim().toLowerCase();
  if (/cancel|won'?t|abandon|rejected|duplicate/.test(s)) return "cancelled";
  if (/^(not|to be|ready|waiting) /.test(s) && !/review|progress/.test(s)) return /not|to be|ready/.test(s) ? "todo" : "doing";
  if (/\b(done|complete|completed|closed|finished|live|published|launched|shipped|delivered|resolved|approved)\b/.test(s)) return "done";
  if (/backlog|idea|someday|later|icebox|parked/.test(s)) return "backlog";
  if (/progress|doing|review|active|working|started|feedback|testing|hold|block|wait|qa\b|client/.test(s)) return "doing";
  return "todo";
}

// Columns ------------------------------------------------------------------------------------------------------------------

const word = (h: string) => h.trim().toLowerCase().replace(/\s+/g, " ");
/** Which app a file is from, by the names of its columns. */
export function sourceOf(head: string[]): Source | null {
  const has = new Set(head.map(word));
  if (has.has("task name") && (has.has("task id") || has.has("list name") || has.has("status"))) return "clickup";
  if (has.has("name") && (has.has("section/column") || has.has("task id") && has.has("created at") || has.has("assignee email") && has.has("projects"))) return "asana";
  return null;
}
// ClickUp says what a column of an agency's own holds behind its name: "Budget (currency)".
const HINT = /\s*\((short text|text|long text|text area|drop ?down|labels?|number|currency|money|date|checkbox|url|website|email|phone|users?|people|rating|emoji|progress|manual progress|auto progress|formula|location|tasks?|relationship|list relationship|attachment|files?|button|voting|signature)\)$/i;
const CLICKUP = new Set(["task type", "task id", "task custom id", "custom id", "task name", "task content", "description", "status", "date created", "date created text", "date updated", "date updated text", "date closed", "date closed text", "date done", "date done text", "due date", "due date text", "start date", "start date text", "parent id", "parent name", "attachments", "assignees", "assignee", "tags", "priority", "list name", "list id", "folder name", "folder name/path", "project name", "folder id", "space name", "space id", "time estimated", "time estimated text", "time estimate", "checklists", "comments", "assigned comments", "comment count", "assigned comment count", "time spent", "time spent text", "time logged", "time logged rolled up", "rolled up time", "rolled up time text", "time estimate rolled up", "points estimate rolled up", "latest comment", "linked docs", "subtask ids", "url", "task link", "created by", "dependencies", "linked tasks", "lists", "time in status", "total time in status", "position", "comment", "sprint points"]);
const ASANA = new Set(["task id", "created at", "completed at", "last modified", "name", "section/column", "assignee", "assignee email", "start date", "due date", "tags", "notes", "projects", "parent task", "blocked by (dependencies)", "blocking (dependencies)", "blocked by", "blocking", "priority", "completed", "followers", "likes"]);

type Row = { get: (...names: string[]) => string; at: number; cells: string[] };

function saidIn(cell: string): Said[] {
  const all = json(clean(cell));
  if (!Array.isArray(all)) return [];
  return all.flatMap((c) => {
    if (typeof c === "string") return c.trim() ? [{ text: c.trim(), by: "", at: null }] : [];
    const o = (c ?? {}) as Record<string, unknown>, who = o.by ?? o.user ?? o.author;
    const text = String(o.text ?? o.comment ?? o.comment_text ?? "").trim();
    return text ? [{ text: lines(text), by: String((who && typeof who === "object" ? ((who as Record<string, unknown>).email ?? (who as Record<string, unknown>).username) : who) ?? "").trim(), at: momentOf(String(o.date ?? "")) }] : [];
  });
}
function checksIn(cell: string): Check[] {
  const all = json(clean(cell));
  if (!all || typeof all !== "object") return [];
  const one = (name: string, items: unknown): Check => ({ name, items: (Array.isArray(items) ? items : []).map((i) => (i && typeof i === "object" ? { text: String((i as { name?: unknown }).name ?? "").trim(), done: !!(i as { resolved?: unknown }).resolved } : { text: String(i ?? "").trim(), done: false })).filter((i) => i.text) });
  const lists = Array.isArray(all) ? all.map((x) => one(String((x as { name?: unknown } | null)?.name ?? "Checklist"), (x as { items?: unknown } | null)?.items)) : Object.entries(all).map(([k, v]) => one(k, v));
  return lists.filter((c) => c.items.length);
}
function linksIn(cell: string): { url: string; title: string }[] {
  const s = clean(cell), all = json(s);
  const list = Array.isArray(all) ? all.map((x) => (typeof x === "string" ? { url: x, title: "" } : { url: String((x as { url?: unknown } | null)?.url ?? ""), title: String((x as { title?: unknown } | null)?.title ?? "") })) : (s.match(/https?:\/\/[^\s,\]"<>]+/g) ?? []).map((url) => ({ url, title: "" }));
  return list.filter((l) => /^https?:\/\/[^\s<>"]+$/i.test(l.url));
}

/** Reads a file's rows. Throws a plain sentence when it's from neither app or has no tasks. */
export function readMove(grid: string[][], { zone, dayFirst, file }: { zone: string; dayFirst: boolean; file: string }): Found {
  const at = grid.slice(0, 6).findIndex((r) => sourceOf(r));
  if (at < 0) throw new Error("This isn't a task export from ClickUp or Asana");
  const head = grid[at]!, source = sourceOf(head)!, names = head.map(word);
  const rows = grid.slice(at + 1).map((cells, i): Row => ({ cells, at: i, get: (...all) => { for (const n of all) { const c = names.indexOf(n), v = c < 0 ? "" : clean(cells[c]); if (v) return v; } return ""; } }))
    .filter((r) => r.get("task name", "name"));
  if (!rows.length) throw new Error("No tasks found in this file");
  if (rows.length > MOST_TASKS) throw new Error(`Up to ${MOST_TASKS.toLocaleString("en-US")} tasks at a time`);
  const known = source === "clickup" ? CLICKUP : ASANA;
  const own = head.map((h, i) => ({ i, name: h.trim().replace(HINT, "").replace(/[{}]/g, "").trim().slice(0, 60), hint: HINT.exec(h.trim())?.[1]?.toLowerCase() ?? "" })).filter((c) => c.name && !known.has(names[c.i]!) && names.indexOf(names[c.i]!) === c.i);
  // Two columns can end up with one name without the part between brackets.
  const fields = own.filter((c, i) => own.findIndex((o) => word(o.name) === word(c.name)) === i && rows.some((r) => clean(r.cells[c.i])));
  const extraOf = (r: Row) => Object.fromEntries(fields.map((c) => [c.name, clean(r.cells[c.i])] as const).filter(([, v]) => v));
  // 3/4 is March or April, unless one date in the file settles it.
  const days = names.flatMap((n, i) => (/date/.test(n) ? rows.map((x) => clean(x.cells[i])).filter(Boolean) : []));
  const read = { zone, dayFirst: orderOf(days, dayFirst), file, extraOf };
  const { tasks, projects } = source === "clickup" ? fromClickUp(rows, read) : fromAsana(rows, read);
  const people = new Map<string, Found["people"][number]>(), statuses = new Map<string, { name: string; tasks: number; closed: number }>();
  for (const t of tasks) {
    for (const p of t.people) {
      const [name, email] = p.split("\n") as [string, string?];
      const key = p, was = people.get(key);
      if (was) was.tasks++; else people.set(key, { key, name: name || nameFromEmail(email ?? ""), email: email ?? (/@/.test(name) ? name : ""), tasks: 1 });
    }
    const s = statuses.get(word(t.status)) ?? { name: t.status, tasks: 0, closed: 0 };
    s.tasks++; if (t.closed) s.closed++;
    statuses.set(word(t.status), s);
  }
  return {
    source, tasks, fields: fields.map(({ name, hint }) => ({ name, hint })),
    projects: projects.map((p) => ({ ...p, tasks: tasks.filter((t) => t.project === p.key).length })).filter((p) => p.tasks),
    people: [...people.values()].sort((a, b) => b.tasks - a.tasks),
    statuses: [...statuses.values()].map((s) => ({ name: s.name, tasks: s.tasks, kind: s.name === DONE && s.closed === s.tasks ? ("done" as const) : kindOf(s.name) })),
  };
}
type How = { zone: string; dayFirst: boolean; file: string; extraOf: (r: Row) => Record<string, string> };
type Read = { tasks: Task[]; projects: { key: string; name: string; place: string }[] };
const fileName = (file: string) => file.replace(/\.[a-z]+$/i, "").replace(/[_-]+/g, " ").replace(/\s*\(\d+\)$/, "").trim() || "Moved tasks";
/** Two rows can say the same id when a task was in two lists. The first one is it. */
const once = (tasks: Task[]) => { const seen = new Set<string>(); return tasks.filter((t) => !seen.has(t.key) && !!seen.add(t.key)); };

function fromClickUp(rows: Row[], how: How): Read {
  const projects = new Map<string, { key: string; name: string; place: string }>();
  const tasks = rows.map((r): Task => {
    const name = r.get("list name") || fileName(how.file), folder = r.get("folder name", "folder name/path", "project name"), space = r.get("space name");
    const place = [space, /^(hidden|none)$/i.test(folder) ? "" : folder].filter(Boolean).join(" / "), key = [space, folder, name].join("\n");
    if (!projects.has(key)) projects.set(key, { key, name, place });
    const status = r.get("status") || "To do", closed = r.get("date closed", "date done", "date closed text", "date done text");
    return {
      key: r.get("task id") || `row ${r.at}`, project: key, up: r.get("parent id") || null, title: r.get("task name"), text: lines(r.get("task content", "description")), status, closed: kindOf(status) === "done", done: momentOf(closed),
      created: momentOf(r.get("date created", "date created text")), start: dayOf(r.get("start date", "start date text"), how.zone, how.dayFirst), due: dayOf(r.get("due date", "due date text"), how.zone, how.dayFirst),
      people: listOf(r.get("assignees", "assignee")), labels: listOf(r.get("tags")), priority: priorityFrom(r.get("priority")), estimate: hoursOf(r.get("time estimated", "time estimate")),
      said: saidIn(r.get("comments")), checks: checksIn(r.get("checklists")), links: linksIn(r.get("attachments")), extra: how.extraOf(r), after: [],
    };
  });
  return { tasks: once(tasks), projects: [...projects.values()] };
}

/** The column finished tasks go to when the other app had none for them. */
const DONE = "Done";
function fromAsana(rows: Row[], how: How): Read {
  const cells = rows.map((r) => r.get("projects")).filter(Boolean), alone = new Set(cells.filter((c) => !c.includes(",")));
  // The export of one project has that project on every row, sometimes with others behind it.
  const shortest = cells.reduce((a, b) => (b.length < a.length ? b : a), cells[0] ?? ""), all = shortest && cells.every((c) => c === shortest || `, ${c},`.replace(/,\s*/g, ",").includes(`,${shortest.replace(/,\s*/g, ",")},`)) ? shortest : "";
  const inside = (cell: string) => all || cell.split(/,\s*/).find((x) => alone.has(x)) || cell.split(/,\s*/)[0] || "";
  const byName = new Map<string, number[]>();
  rows.forEach((r, i) => byName.set(r.get("name"), [...(byName.get(r.get("name")) ?? []), i]));
  const keys = rows.map((r) => r.get("task id") || `row ${r.at}`);
  // A parent is only written by its name. The nearest one above is it, because subtasks come after it.
  const upOf = rows.map((r, i) => { const n = r.get("parent task"); if (!n) return -1; const at = (byName.get(n) ?? []).filter((x) => x !== i); return at.filter((x) => x < i).at(-1) ?? at[0] ?? -1; });
  const nameFor = (i: number, deep = 0): string => inside(rows[i]!.get("projects")) || (upOf[i]! >= 0 && deep < 20 ? nameFor(upOf[i]!, deep + 1) : all) || fileName(how.file);
  const only = (names: string) => { const whole = byName.get(names); return (whole ? [names] : names.split(/,\s*/)).map((n) => byName.get(n)).filter((x) => x?.length === 1).map((x) => keys[x![0]!]!); };
  const tasks = rows.map((r, i): Task => {
    const done = momentOf(r.get("completed at")), closed = !!done || /^(true|yes)$/i.test(r.get("completed")), inIt = (x: Row) => { const v = x.get("section/column"); return /^\((no|untitled) section\)$|^untitled section$/i.test(v) ? "" : v; }, section = inIt(r) || (upOf[i]! >= 0 ? inIt(rows[upOf[i]!]!) : "") || "To do", email = r.get("assignee email"), who = r.get("assignee");
    const extra = how.extraOf(r);
    return {
      key: keys[i]!, project: nameFor(i), up: upOf[i]! >= 0 ? keys[upOf[i]!]! : null, title: r.get("name"), text: r.get("notes"), status: closed && kindOf(section) !== "done" && kindOf(section) !== "cancelled" ? DONE : section, closed, done, created: momentOf(r.get("created at")),
      start: dayOf(r.get("start date"), how.zone, how.dayFirst), due: dayOf(r.get("due date"), how.zone, how.dayFirst), people: email || who ? [email ? `${who === email ? "" : who}\n${email}` : who] : [], labels: listOf(r.get("tags")),
      priority: priorityFrom(r.get("priority")), estimate: null, said: [], checks: [], links: [], extra, after: only(r.get("blocked by (dependencies)", "blocked by")),
    };
  });
  // What one says it blocks is the other way around.
  const at = new Map(tasks.map((t) => [t.key, t]));
  rows.forEach((r, i) => { for (const k of only(r.get("blocking (dependencies)", "blocking"))) { const t = at.get(k); if (t && !t.after.includes(keys[i]!)) t.after.push(keys[i]!); } });
  return { tasks: once(tasks), projects: [...new Set(tasks.map((t) => t.project))].map((name) => ({ key: name, name, place: "" })) };
}

// People -------------------------------------------------------------------------------------------------------------------

const letters = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Who each person in the file is on the team: by email, then by a name only one of them has. */
export function matchPeople(people: Found["people"], team: { id: string; email: string }[]): Record<string, string | null> {
  const names = team.map((m) => ({ id: m.id, full: letters(nameFromEmail(m.email)), first: letters(nameFromEmail(m.email)).split(" ")[0]! }));
  const one = (all: { id: string }[]) => (all.length === 1 ? all[0]!.id : null);
  return Object.fromEntries(people.map((p) => {
    const full = letters(p.name), first = full.split(" ")[0]!;
    return [p.key, team.find((m) => p.email && m.email.toLowerCase() === p.email.toLowerCase())?.id ?? (p.email ? null : one(names.filter((n) => n.full === full || n.full === full.replace(/ /g, ""))) ?? (one(people.filter((x) => letters(x.name).split(" ")[0] === first).map((x) => ({ id: x.key }))) ? one(names.filter((n) => n.full === first)) : null))];
  }));
}

// What's sent --------------------------------------------------------------------------------------------------------------

/** The text of a task as the editor holds it: headings, lists and ticks, from the plain text both apps write. */
export function docOf(text: string, checks: Check[] = []): Doc | null {
  const content: Rich[] = [], words = (t: string): Rich => (t.trim() ? { type: "paragraph", content: [{ type: "text", text: t.trim() }] } : { type: "paragraph" });
  const add = (list: string, item: Rich) => { const last = content.at(-1); if (last?.type === list) last.content!.push(item); else content.push({ type: list, content: [item] }); };
  for (const line of text.slice(0, 60_000).replace(/\r\n?/g, "\n").split("\n")) {
    const tick = /^\s*(?:[-*]\s+)?\[([ xX]?)\]\s+(.+)$/.exec(line), dot = /^\s*[-*•]\s+(.+)$/.exec(line), num = /^\s*\d{1,3}[.)]\s+(.+)$/.exec(line), top = /^(#{1,3})\s+(.+)$/.exec(line);
    if (tick) add("taskList", { type: "taskItem", attrs: { checked: /x/i.test(tick[1]!) }, content: [words(tick[2]!)] });
    else if (dot) add("bulletList", { type: "listItem", content: [words(dot[1]!)] });
    else if (num) add("orderedList", { type: "listItem", content: [words(num[1]!)] });
    else if (top) content.push({ type: "heading", attrs: { level: top[1]!.length }, content: [{ type: "text", text: top[2]!.trim() }] });
    else content.push(words(line));
  }
  while (content.length && content.at(-1)!.type === "paragraph" && !content.at(-1)!.content) content.pop();
  for (const c of checks) content.push({ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: c.name || "Checklist" }] }, { type: "taskList", content: c.items.map((i) => ({ type: "taskItem", attrs: { checked: i.done }, content: [words(i.text)] })) });
  return content.length ? { type: "doc", content } : null;
}

export type Choices = {
  /** Only these projects, with what they're called here and for which client. */ projects: Record<string, { on: boolean; name: string; company: string | null }>;
  /** Who's who on the team, or nobody. */ people: Record<string, string | null>;
  kinds: Record<string, StateKind>; fields: boolean;
};
type Field = { key: string; name: string; kind: string; options?: { id: string; name: string }[] };
export type Plan = { projects: { key: string; name: string; company: string | null; states: { key: string; name: string; kind: StateKind }[]; fields: Field[]; people: string[] }[]; rows: Record<string, unknown>[]; ties: [string, string][] };

const ORDER: StateKind[] = ["backlog", "todo", "doing", "done", "cancelled"];
/** The columns of one project: the statuses its tasks have, 20 at most, with one for open and one for finished tasks. */
export function statesOf(tasks: Task[], kinds: Record<string, StateKind>) {
  const seen = new Map<string, { key: string; name: string; kind: StateKind; n: number }>();
  for (const t of tasks) { const key = word(t.status), was = seen.get(key); if (was) was.n++; else seen.set(key, { key, name: t.status.slice(0, 60), kind: kinds[key] ?? kindOf(t.status), n: 1 }); }
  let all = [...seen.values()];
  // The ones with the most tasks stay. The rest of the tasks go to the first of their kind.
  if (all.length > MOST_STATES - 2) { const kept = new Set([...all].sort((a, b) => b.n - a.n).slice(0, MOST_STATES - 2).map((s) => s.key)); all = all.filter((s) => kept.has(s.key)); }
  const used = new Set(all.map((s) => word(s.name)));
  const extra = (key: string, name: string, kind: StateKind) => all.push({ key, name: used.has(word(name)) ? `${name} 2` : name, kind, n: 0 });
  if (!all.some((s) => ["backlog", "todo", "doing"].includes(s.kind))) extra("+open", "To do", "todo");
  if (!all.some((s) => s.kind === "done")) extra("+done", DONE, "done");
  all.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  // Two long names can be the same once they're cut.
  const names = new Set<string>();
  for (const s of all) { while (names.has(word(s.name))) s.name = `${s.name.slice(0, 56)} 2`; names.add(word(s.name)); }
  const place = (t: Task) => { const key = word(t.status), kind = kinds[key] ?? kindOf(t.status); return (all.find((s) => s.key === key) ?? all.find((s) => s.kind === kind) ?? all.find((s) => (s.kind === "done") === (kind === "done")) ?? all[0]!).key; };
  return { states: all.map(({ key, name, kind }) => ({ key, name, kind })), place };
}
/** What a field of the agency's own holds, by its values. */
export function fieldOf(name: string, hint: string, values: string[]): Field {
  const full = values.filter(Boolean), every = (ok: (s: string) => boolean) => full.every(ok);
  if (every((s) => /^(true|false)$/i.test(s))) return { key: name, name, kind: "yes" };
  if (/drop/.test(hint) || !hint) {
    const kinds = [...new Set(full)];
    if (!every((s) => numberOf(s) !== null) && !every(isDay) && !every((s) => /^https?:\/\/\S+$/.test(s)) && kinds.length <= (hint ? 100 : 20) && every((s) => s.length <= 60) && (hint || kinds.length <= Math.max(3, full.length / 2)) && new Set(kinds.map(word)).size === kinds.length)
      return { key: name, name, kind: "choice", options: kinds.map((x, i) => ({ id: `opt-${String(i).padStart(3, "0")}`, name: x })) };
  }
  if (!/text|phone/.test(hint)) {
    if (every((s) => numberOf(s) !== null)) return { key: name, name, kind: /date/.test(hint) ? "date" : "number" };
    if (every(isDay)) return { key: name, name, kind: "date" };
    if (every((s) => /^https?:\/\/[^\s/]+\.\S+$/.test(s) && s.length <= 2000)) return { key: name, name, kind: "link" };
  }
  return { key: name, name, kind: "text" };
}
const numberOf = (s: string) => { if (/^0\d/.test(s)) return null; const v = s.replace(/^[^\d.-]{0,3}\s?/, "").replace(/,(?=\d{3}(\D|$))/g, ""); return /^-?\d+(\.\d+)?$/.test(v) && !/^0\d/.test(v) ? Number(v) : null; };
const valueOf = (f: Field, s: string, zone: string): unknown =>
  f.kind === "yes" ? /^true$/i.test(s) || undefined : f.kind === "choice" ? f.options!.find((o) => o.name === s)?.id : f.kind === "number" ? numberOf(s) : f.kind === "date" ? dayOf(s, zone, false) : s.slice(0, 5000);

/** What goes to the database: projects first, then tasks with every parent before what's inside it. */
export function planOf(found: Found, c: Choices, zone: string): Plan {
  const projects: Plan["projects"] = [], rows: Plan["rows"] = [], at = new Map(found.tasks.map((t) => [t.key, t]));
  const on = found.projects.filter((p) => c.projects[p.key]?.on), kept = new Set(on.map((p) => p.key));
  const place = new Map<string, (t: Task) => string>(), fields = new Map<string, Field[]>(), of = new Map<string, Task[]>();
  for (const t of found.tasks) if (kept.has(t.project)) of.set(t.project, [...(of.get(t.project) ?? []), t]);
  on.forEach((p, i) => {
    const tasks = of.get(p.key) ?? [], s = statesOf(tasks, c.kinds), key = `p${i}`;
    const own = c.fields ? found.fields.map((f) => [f, tasks.map((t) => t.extra[f.name] ?? "")] as const).filter(([, v]) => v.some(Boolean)).slice(0, MOST_FIELDS).map(([f, v]) => fieldOf(f.name, f.hint, v)) : [];
    place.set(p.key, s.place); fields.set(p.key, own);
    projects.push({ key, name: c.projects[p.key]!.name.trim() || p.name, company: c.projects[p.key]!.company, states: s.states, fields: own.map((f, n) => ({ ...f, key: `f${n}` })), people: [...new Set(tasks.flatMap((t) => t.people.map((x) => c.people[x]).filter((x): x is string => !!x)))] });
  });
  const keyOf = new Map(on.map((p, i) => [p.key, `p${i}`])), deep = new Map<string, number>();
  // How far down a task is. One that's inside itself, or more than 20 down, is taken out.
  const depth = (t: Task): number => {
    const was = deep.get(t.key);
    if (was !== undefined) return was;
    const trail: Task[] = [];
    let x: Task | undefined = t;
    const seen = new Set<string>();
    while (x && !deep.has(x.key) && !seen.has(x.key)) { seen.add(x.key); trail.push(x); const up: Task | undefined = x.up ? at.get(x.up) : undefined; x = up && kept.has(up.project) ? up : undefined; }
    let n = x && deep.has(x.key) ? deep.get(x.key)! + 1 : 0;
    for (const y of trail.reverse()) { if (n > 19) n = 0; deep.set(y.key, n++); }
    return deep.get(t.key)!;
  };
  const tasks = found.tasks.filter((t) => kept.has(t.project)).map((t, i) => ({ t, i, n: depth(t) })).sort((a, b) => a.n - b.n || a.i - b.i);
  for (const { t, n } of tasks) {
    const own = fields.get(t.project)!, fieldValues = Object.fromEntries(own.flatMap((f, k) => { const v = t.extra[f.name] ? valueOf(f, t.extra[f.name]!, zone) : undefined; return v === undefined || v === null ? [] : [[`f${k}`, v]]; }));
    const long = t.title.length > 300 ? `${t.title}\n${t.text}` : t.text;
    rows.push(JSON.parse(JSON.stringify({
      key: t.key, project: keyOf.get(t.project), up: n ? t.up : undefined, state: place.get(t.project)!(t), title: t.title.replace(/\s+/g, " ").slice(0, 300), doc: docOf(long, t.checks) ?? undefined, priority: t.priority === "none" ? undefined : t.priority,
      assignees: [...new Set(t.people.map((p) => c.people[p]).filter(Boolean))], labels: t.labels.length ? t.labels : undefined, estimate: t.estimate ?? undefined, start_on: t.start ?? undefined, due_at: t.due ?? undefined, created_at: t.created ?? undefined, done_at: t.done ?? undefined,
      fields: Object.keys(fieldValues).length ? fieldValues : undefined, links: t.links.length ? t.links : undefined, comments: t.said.length ? t.said.map((s) => sayer(s, found, c)) : undefined,
    })) as Record<string, unknown>);
  }
  const sent = new Set(tasks.map(({ t }) => t.key));
  return { projects, rows, ties: tasks.flatMap(({ t }) => t.after.filter((k) => sent.has(k) && k !== t.key).map((k): [string, string] => [k, t.key])) };
}
/** A comment by someone on the team is theirs. Anyone else's says who wrote it. */
function sayer(s: Said, found: Found, c: Choices) {
  const p = s.by ? found.people.find((x) => [x.name, x.email].some((v) => v && v.toLowerCase() === s.by.toLowerCase())) : undefined, by = p ? c.people[p.key] : null;
  return { text: by || !s.by ? s.text : `${/@/.test(s.by) ? nameFromEmail(s.by) : s.by}: ${s.text}`, by: by ?? undefined, at: s.at ?? undefined };
}
/** The rows in batches of at most 200, and of a size a request can have. */
export function batchesOf(rows: Plan["rows"], most = BATCH, bytes = 1_500_000): Plan["rows"][] {
  const out: Plan["rows"][] = [];
  let size = 0;
  for (const r of rows) { const n = JSON.stringify(r).length; if (!out.length || out.at(-1)!.length >= most || size + n > bytes) { out.push([]); size = 0; } out.at(-1)!.push(r); size += n; }
  return out;
}
export { readText };

