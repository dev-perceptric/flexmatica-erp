// The file another app exports, read into projects and tasks (docs/logic.md, section 44). Pure, so tests load it
// directly. The database checks every row again (import_tasks in db/045_moving_in.sql).
import { orderOf, readDay, readText } from "./moves.ts";
import { parseDay } from "./calendarGrid.ts";
import { nameFromEmail } from "./names.ts";
import type { Doc, Rich } from "./rich.ts";
import type { Priority, StateKind } from "./projects.ts";

export type Source = "clickup" | "asana" | "jira" | "linear" | "notion";
export const SOURCE: Record<Source, string> = { clickup: "ClickUp", asana: "Asana", jira: "Jira", linear: "Linear", notion: "Notion" };
/** At most this many tasks in one file, the same as in the database. */
export const MOST_TASKS = 20_000;
export const MAX_MOVE_FILE = 30_000_000;
export const BATCH = 200;
const MOST_FIELDS = 50, MOST_STATES = 20, MOST_TAGS = 300, TASK_TAGS = 12, TASK_SAID = 200, TASK_LINKS = 50;

type Said = { text: string; by: string; at: string | null };
type Check = { name: string; items: { text: string; done: boolean }[] };
export type Task = {
  key: string; project: string; up: string | null; title: string; text: string; status: string; /** Finished in the other app. */ closed: boolean; /** Ticked off there, whatever its column is called. */ ticked?: boolean; done: string | null; created: string | null; start: string | null; due: string | null;
  people: string[]; labels: string[]; priority: Priority; /** Hours. */ estimate: number | null; said: Said[]; checks: Check[]; links: { url: string; title: string }[]; extra: Record<string, string>; /** What the other app itself says its status is. */ kind?: StateKind; /** What has to be done before it. */ after: string[];
};
export type Found = {
  source: Source;
  projects: { key: string; name: string; /** The folder and space it was in. */ place: string; tasks: number }[];
  people: { key: string; name: string; email: string; tasks: number }[];
  statuses: { name: string; kind: StateKind; tasks: number }[];
  fields: { name: string; hint: string }[];
  tasks: Task[];
  /** Tables of the same export that aren't in here. */ others?: string[];
  /** Tasks whose page can't be told apart from another one with the same name. */ unclear?: number;
};

// Cells --------------------------------------------------------------------------------------------------------------------

const clean = (s: string | undefined) => { const v = (s ?? "").trim(); return v === "null" || v === "NaN" || v === "undefined" || v === "[]" || v === "{}" ? "" : v; };
/** Without what a database can't hold: the sign with number 0, and emojis that were cut in half. */
const sound = (s: string) => s.replace(/\0/g, "").replace(/\p{Surrogate}/gu, "");
const soundAll = <T,>(x: T): T => JSON.parse(JSON.stringify(x), (_, v: unknown) => (typeof v === "string" ? sound(v) : v)) as T;
/** Only a day there is: February 30 isn't one. */
const realDay = (s: string | null) => { const t = s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00Z`) : null; return t && Number.isFinite(t.getTime()) && t.toISOString().slice(0, 10) === s && s! >= "1900-01-01" ? s : null; };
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
function momentOf(cell: string, dayFirst = false): string | null {
  const s = clean(cell);
  if (/^\d{12,13}$/.test(s)) return new Date(Number(s)).toISOString();
  // "Tue Jan 02 2024 12:00:00 GMT+0000 (Coordinated Universal Time)"
  if (/\bGMT[+-]\d{4}/.test(s) && Number.isFinite(Date.parse(s.replace(/\s*\(.*$/, "")))) return new Date(Date.parse(s.replace(/\s*\(.*$/, ""))).toISOString();
  // "12/Jan/26 3:04 PM"
  const clock = jiraDay(s) ? / (\d{1,2}):(\d{2})(?::\d{2})?(?: ?([ap])m)?$/i.exec(s) : null, hour = clock ? (clock[3] ? (Number(clock[1]) % 12) + (/p/i.test(clock[3]) ? 12 : 0) : Number(clock[1])) : 0;
  const then = clock && realDay(jiraDay(s)) ? Date.parse(`${jiraDay(s)}T${String(hour).padStart(2, "0")}:${clock[2]}:00`) : NaN;
  if (Number.isFinite(then)) return new Date(then).toISOString();
  // A day without a time is written at noon, so it's the same day everywhere.
  const t = /^\d{4}-\d{2}-\d{2}./.test(s) && realDay(s.slice(0, 10)) ? Date.parse(s.replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2").replace(/ UTC$/, "Z")) : NaN;
  if (Number.isFinite(t)) return new Date(t).toISOString();
  const day = s ? writtenDay(s, dayFirst) : null;
  return day ? `${day}T12:00:00.000Z` : null;
}
/** The words around a date, like the weekday and the time, are left out. */
const dayText = (s: string) => parseDay(s.replace(/^[a-z]+day,?\s+/i, "").replace(/(\d)(st|nd|rd|th)\b/gi, "$1").replace(/[, ]+(at )?\d{1,2}:\d{2}.*$/i, ""));
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "12/Jan/26 3:04 PM", the way Jira writes a date. */
const jiraDay = (s: string) => { const m = /^(\d{1,2})[/ -]([a-z]{3})[a-z]*[/ -](\d{4}|\d{2})\b/i.exec(s), n = m ? MONTHS.indexOf(m[2]!.toLowerCase()) + 1 : 0; return n ? `${m![3]!.padStart(4, "20")}-${String(n).padStart(2, "0")}-${m![1]!.padStart(2, "0")}` : null; };
/** A comment in Jira's export: when, who and what. */
const SAID = /^([^;]*);([^;]*);([\s\S]+)$/;
const writtenDay = (s: string, dayFirst: boolean) => realDay(jiraDay(s) ?? (/^\d{1,2}[/.-]/.test(s) || /^\d{5}(\.\d+)?$/.test(s) ? readDay(s.replace(/[, ].*$/, ""), { today: "2000-01-01", dayFirst }) : /^\d{4}([-/])\d{2}\1\d{2}/.test(s) ? s.slice(0, 10).replace(/\//g, "-") : dayText(s)));
/** A day in the agency's own time zone. */
function dayOf(cell: string, zone: string, dayFirst: boolean): string | null {
  const s = clean(cell);
  if (!s) return null;
  if (/\bGMT[+-]\d{4}/.test(s)) return momentOf(s)?.slice(0, 10) ?? null;
  if (/^\d{12,13}$/.test(s)) return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Number(s)));
  return writtenDay(s, dayFirst);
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
  // "🔴 High" too.
  const s = clean(cell).toLowerCase().replace(/^[^\p{L}\p{N}]+/u, "");
  return /^(1|urgent|critical|blocker|highest|asap|p0)$/.test(s) ? "urgent" : /^(2|high|major|p1)$/.test(s) ? "high" : /^(3|normal|medium|med|p2)$/.test(s) ? "medium" : /^(4|low|lowest|minor|trivial|p3)$/.test(s) ? "low" : "none";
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
  if (has.has("issue key") && has.has("summary")) return "jira";
  if (has.has("id") && has.has("team") && has.has("title") && has.has("status")) return "linear";
  // A Notion table can have any columns. One with a status or a tick has tasks.
  return head.length > 1 && word(head[0]!) && head.some((h) => NOTION.status.test(word(h)) || NOTION.tick.test(word(h))) ? "notion" : null;
}
const NOTION = {
  status: /^(task )?(status|state|stage)$/, tick: /^(done|completed?|finished|checkbox)\??$/, people: /^(assign(ee|ees|ed|ed to)?|owners?|persons?|people|who|responsible)$/, due: /^(due( date| on)?|deadline|date|dates|when|end date)$/, start: /^start( date| on)?$/,
  tags: /^(tags?|labels?)$/, text: /^(description|notes?|details|summary)$/, project: /^projects?$/, up: /^parent([ -](item|task))?$/, sub: /^sub-?[ -]?(items?|tasks?)$/, after: /^blocked by$/, before: /^(blocking|is blocking|blocks)$/, made: /^(created( time| at| on)?|date created)$/, closed: /^(completed( on| at)|completion date|done (on|date))$/, priority: /^priority$/, skip: /^(last edited( time| by)?|created by|id)$/,
};
// ClickUp says what a column of an agency's own holds behind its name: "Budget (currency)".
const HINT = /\s*\((short text|text|long text|text area|drop ?down|labels?|number|currency|money|date|checkbox|url|website|email|phone|users?|people|rating|emoji|progress|manual progress|auto progress|formula|location|tasks?|relationship|list relationship|attachment|files?|button|voting|signature)\)$/i;
const CLICKUP = new Set(["task type", "task id", "task custom id", "custom id", "task name", "task content", "description", "status", "date created", "date created text", "date updated", "date updated text", "date closed", "date closed text", "date done", "date done text", "due date", "due date text", "start date", "start date text", "parent id", "parent name", "attachments", "assignees", "assignee", "tags", "priority", "list name", "list id", "folder name", "folder name/path", "project name", "folder id", "space name", "space id", "time estimated", "time estimated text", "time estimate", "checklists", "comments", "assigned comments", "comment count", "assigned comment count", "time spent", "time spent text", "time logged", "time logged rolled up", "rolled up time", "rolled up time text", "time estimate rolled up", "points estimate rolled up", "latest comment", "linked docs", "subtask ids", "url", "task link", "created by", "dependencies", "linked tasks", "lists", "time in status", "total time in status", "position", "comment", "sprint points"]);
const ASANA = new Set(["task id", "created at", "completed at", "last modified", "name", "section/column", "assignee", "assignee email", "start date", "due date", "tags", "notes", "projects", "parent task", "blocked by (dependencies)", "blocking (dependencies)", "blocked by", "blocking", "priority", "completed", "followers", "likes"]);

const JIRA = new Set(["summary", "issue key", "issue id", "work item key", "status", "project key", "project name", "project type", "project lead", "project lead id", "project description", "project url", "priority", "resolution", "assignee", "assignee id", "reporter", "reporter id", "creator", "creator id", "created", "updated", "last viewed", "resolved", "due date", "due", "votes", "labels", "description", "environment", "watchers", "watchers id", "original estimate", "remaining estimate", "time spent", "work ratio", "σ original estimate", "σ remaining estimate", "σ time spent", "security level", "attachment", "comment", "parent", "parent id", "parent key", "parent summary", "status category", "status category changed", "components", "component/s", "component s", "log work", "sprint", "custom field (epic link)", "custom field (rank)", "custom field (development)", "custom field (issue color)", "custom field (epic color)", "custom field (epic status)", "custom field (epic name)", "team id", "team name"]);
const LINEAR = new Set(["id", "team", "title", "description", "status", "priority", "project id", "project", "creator", "assignee", "labels", "cycle number", "cycle start", "cycle end", "created", "updated", "started", "triaged", "completed", "canceled", "archived", "due date", "parent issue", "project milestone id", "sla status", "blocked by", "blocks", "blocking", "related to", "duplicate of", "uuid", "url"]);
const isKnown = (source: Source, n: string) => (source === "clickup" ? CLICKUP.has(n) : source === "asana" ? ASANA.has(n) : source === "jira" ? JIRA.has(n) || /issue link|^custom field \(\[chart\]|^satisfaction|^inward|^outward/.test(n) : source === "linear" ? LINEAR.has(n) : Object.values(NOTION).some((r) => r.test(n)));

type Row = { /** Every cell of columns with this name: Jira writes one for each label and comment. */ all: (name: string) => string[]; get: (...names: string[]) => string; at: number; cells: string[] };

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
export function readMove(grid: string[][], { zone, dayFirst, file, pages }: { zone: string; dayFirst: boolean; file: string; /** What Notion's pages say, by title. Null when two have it. */ pages?: Map<string, string | null> }): Found {
  const at = grid.slice(0, 6).findIndex((r) => sourceOf(r));
  if (at < 0) throw new Error("This isn't a task export from ClickUp, Asana, Jira, Linear or Notion");
  const head = grid[at]!, source = sourceOf(head)!, names = head.map(word);
  const rows = grid.slice(at + 1).map((cells, i): Row => ({ cells, at: i, all: (n) => names.flatMap((x, c) => (x === n && clean(cells[c]) ? [clean(cells[c])] : [])), get: (...all) => { for (const n of all) { const c = names.indexOf(n), v = c < 0 ? "" : clean(cells[c]); if (v) return v; } return ""; } }))
    .filter((r) => (source === "notion" ? clean(r.cells[0]) : r.get("task name", "name", "summary", "title")));
  if (!rows.length) throw new Error("No tasks found in this file");
  if (rows.length > MOST_TASKS) throw new Error(`Up to ${MOST_TASKS.toLocaleString("en-US")} tasks at a time`);
  // An agency's own words for a priority stay too, as a field.
  const odd = rows.some((r) => { const v = r.get("priority"); return v && !/^(none|no priority|-)$/i.test(v) && priorityFrom(v) === "none"; });
  const own = head.map((h, i) => ({ i, name: h.trim().replace(/^custom field \((.*)\)$/i, "$1").replace(HINT, "").replace(/[{}]/g, "").trim().slice(0, 60), hint: HINT.exec(h.trim())?.[1]?.toLowerCase() ?? "" })).filter((c) => c.name && (source !== "notion" || c.i > 0) && (!isKnown(source, names[c.i]!) || (source !== "clickup" && source !== "linear" && names[c.i] === "priority" && odd)) && names.indexOf(names[c.i]!) === c.i);
  const fields = own.filter((c) => rows.some((r) => clean(r.cells[c.i]))), called = new Set<string>();
  // Two columns can end up with one name without the part between brackets.
  for (const c of fields) c.name = free(called, c.name);
  // Notion writes a tick as Yes or No.
  const ticks = new Set(source === "notion" ? fields.filter((c) => rows.every((r) => /^(yes|no|)$/i.test(clean(r.cells[c.i])))).map((c) => c.i) : []);
  const cellOf = (r: Row, i: number) => { const v = clean(r.cells[i]); return ticks.has(i) ? (v ? String(/^yes$/i.test(v)) : "") : source === "notion" ? titles(v) : v; };
  const extraOf = (r: Row) => Object.fromEntries(fields.map((c) => [c.name, cellOf(r, c.i)] as const).filter(([, v]) => v));
  // 3/4 is March or April, unless one date in the file settles it.
  const days = names.flatMap((n, i) => (/date|deadline|when|created|resolved/.test(n) ? rows.map((x) => clean(x.cells[i])).filter(Boolean) : source === "jira" && n === "comment" ? rows.flatMap((x) => SAID.exec(clean(x.cells[i]))?.[1] ?? []) : []));
  const read = { zone, dayFirst: orderOf(days, dayFirst), file, extraOf };
  const { tasks, projects, unclear }: Read = source === "clickup" ? fromClickUp(rows, read) : source === "asana" ? fromAsana(rows, read) : source === "jira" ? fromJira(rows, read) : source === "linear" ? fromLinear(rows, read) : fromNotion(rows, names, read, pages);
  const people = new Map<string, Found["people"][number]>(), statuses = new Map<string, { name: string; tasks: number; closed: number; kind?: StateKind }>();
  for (const t of tasks) {
    for (const p of t.people) {
      const [name, email] = p.split("\n") as [string, string?];
      const key = p, was = people.get(key);
      if (was) was.tasks++; else people.set(key, { key, name: name || nameFromEmail(email ?? ""), email: email ?? (/@/.test(name) ? name : ""), tasks: 1 });
    }
    const s = statuses.get(word(t.status)) ?? { name: t.status, tasks: 0, closed: 0, kind: t.kind };
    s.tasks++; if (t.closed) s.closed++;
    statuses.set(word(t.status), s);
  }
  return {
    source, tasks, ...(unclear ? { unclear } : {}), fields: fields.map(({ name, hint }) => ({ name, hint })),
    projects: projects.map((p) => ({ ...p, tasks: tasks.filter((t) => t.project === p.key).length })).filter((p) => p.tasks),
    people: [...people.values()].sort((a, b) => b.tasks - a.tasks),
    statuses: [...statuses.values()].map((s) => ({ name: s.name, tasks: s.tasks, kind: s.kind ?? (s.name === DONE && s.closed === s.tasks ? ("done" as const) : source === "asana" && kindOf(s.name) === "done" && s.closed < s.tasks && !FINISHED.test(s.name) ? ("doing" as const) : kindOf(s.name)) })),
  };
}
/** A name nobody in `used` has yet, 60 letters at most. */
function free(used: Set<string>, name: string) {
  let out = sound(name.slice(0, 60)).trim() || "Untitled";
  for (let n = 2; used.has(word(out)); n++) out = `${sound(name.slice(0, 56 - String(n).length)).trim()} ${n}`;
  used.add(word(out));
  return out;
}
type How = { zone: string; dayFirst: boolean; file: string; extraOf: (r: Row) => Record<string, string> };
type Read = { unclear?: number; tasks: Task[]; projects: { key: string; name: string; place: string }[] };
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
      key: r.get("task id") || `row ${r.at}`, project: key, up: r.get("parent id") || null, title: r.get("task name"), text: lines(r.get("task content", "description")), status, closed: kindOf(status) === "done", done: momentOf(closed, how.dayFirst),
      created: momentOf(r.get("date created", "date created text"), how.dayFirst), start: dayOf(r.get("start date", "start date text"), how.zone, how.dayFirst), due: dayOf(r.get("due date", "due date text"), how.zone, how.dayFirst),
      people: listOf(r.get("assignees", "assignee")), labels: listOf(r.get("tags")), priority: priorityFrom(r.get("priority")), estimate: hoursOf(r.get("time estimated", "time estimate")),
      said: saidIn(r.get("comments")), checks: checksIn(r.get("checklists")), links: linksIn(r.get("attachments")), extra: how.extraOf(r), after: [],
    };
  });
  return { tasks: once(tasks), projects: [...projects.values()] };
}

/** The column finished tasks go to when the other app had none for them. */
const DONE = "Done";
/** A section that says so itself is for finished tasks, ticked or not. Others, like "Live sites", can hold both. */
const FINISHED = /^(all )?(done|completed?|finished|closed)\W*$/i;
function fromAsana(rows: Row[], how: How): Read {
  const cells = rows.map((r) => r.get("projects")).filter(Boolean), alone = new Set(cells.filter((c) => !c.includes(",")));
  // The export of one project has that project on every row, sometimes with others behind it.
  const shortest = cells.reduce((a, b) => (b.length < a.length ? b : a), cells[0] ?? ""), all = shortest && cells.every((c) => c === shortest || `, ${c},`.replace(/,\s*/g, ",").includes(`,${shortest.replace(/,\s*/g, ",")},`)) ? shortest : "";
  const inside = (cell: string) => all || cell.split(/,\s*/).find((x) => alone.has(x)) || cell.split(/,\s*/)[0] || "";
  const byName = new Map<string, number[]>();
  rows.forEach((r, i) => { const n = r.get("name"), was = byName.get(n); if (was) was.push(i); else byName.set(n, [i]); });
  const keys = rows.map((r) => r.get("task id") || `row ${r.at}`);
  // A parent is only written by its name. The nearest one above is it, because subtasks come after it.
  const upOf = rows.map((r, i) => { const n = r.get("parent task"); if (!n) return -1; const at = byName.get(n) ?? []; return at.findLast((x) => x < i) ?? at.find((x) => x !== i) ?? -1; });
  const nameFor = (i: number, deep = 0): string => inside(rows[i]!.get("projects")) || (upOf[i]! >= 0 && deep < 20 ? nameFor(upOf[i]!, deep + 1) : all) || fileName(how.file);
  const only = (names: string) => { const whole = byName.get(names); return (whole ? [names] : names.split(/,\s*/)).map((n) => byName.get(n)).filter((x) => x?.length === 1).map((x) => keys[x![0]!]!); };
  const inIt = (x: Row) => { const v = x.get("section/column"); return /^\((no|untitled) section\)$|^untitled section$/i.test(v) ? "" : v; };
  const sections = rows.map((r, i) => inIt(r) || (upOf[i]! >= 0 ? inIt(rows[upOf[i]!]!) : "") || "To do");
  const ticked = rows.map((r) => !!momentOf(r.get("completed at"), how.dayFirst) || /^(true|yes)$/i.test(r.get("completed")));
  const mixed = new Set(sections.filter((_, i) => !ticked[i]).map(word));
  const ends = (s: string) => kindOf(s) === "cancelled" || (kindOf(s) === "done" && (FINISHED.test(s) || !mixed.has(word(s))));
  const tasks = rows.map((r, i): Task => {
    const done = momentOf(r.get("completed at"), how.dayFirst), closed = ticked[i]!, section = sections[i]!, email = r.get("assignee email"), who = r.get("assignee");
    const extra = how.extraOf(r);
    return {
      key: keys[i]!, project: nameFor(i), up: upOf[i]! >= 0 ? keys[upOf[i]!]! : null, title: r.get("name"), text: r.get("notes"), status: closed && !ends(section) ? DONE : section, closed, ticked: closed, done, created: momentOf(r.get("created at"), how.dayFirst),
      start: dayOf(r.get("start date"), how.zone, how.dayFirst), due: dayOf(r.get("due date"), how.zone, how.dayFirst), people: email || who ? [email ? `${who === email ? "" : who}\n${email}` : who] : [], labels: listOf(r.get("tags")),
      priority: priorityFrom(r.get("priority")), estimate: null, said: [], checks: [], links: [], extra, after: only(r.get("blocked by (dependencies)", "blocked by")),
    };
  });
  // What one says it blocks is the other way around.
  const at = new Map(tasks.map((t) => [t.key, t]));
  rows.forEach((r, i) => { for (const k of only(r.get("blocking (dependencies)", "blocking"))) { const t = at.get(k); if (t && !t.after.includes(keys[i]!)) t.after.push(keys[i]!); } });
  return { tasks: once(tasks), projects: [...new Set(tasks.map((t) => t.project))].map((name) => ({ key: name, name, place: "" })) };
}

/** One line of Jira's own marks as the plain text docOf reads. */
const jiraText = (s: string) => lines(s).replace(/\{(code|noformat|quote|panel|color)[^}]*\}/g, "").split("\n").map((l) => l.replace(/^h([1-6])\.\s+/, (_, n: string) => `${"#".repeat(Math.min(Number(n), 3))} `).replace(/^\s*#+\s+(?=\S)/, (m) => (/^h/.test(l) ? m : "1. ")).replace(/^\s*\*+\s+/, "- ").replace(/\[([^|\]]+)\|(https?:[^\]|]+)[^\]]*\]/g, "$1 ($2)").replace(/(^|\s)\*(\S(?:[^*]*\S)?)\*(?=\s|[.,;:!?)]|$)/g, "$1$2")).join("\n");
function fromJira(rows: Row[], how: How): Read {
  const projects = new Map<string, { key: string; name: string; place: string }>(), idOf = new Map<string, string>(), names = new Map<string, string>();
  for (const r of rows) {
    const key = r.get("issue key");
    for (const x of [key, r.get("issue id")]) if (x) idOf.set(x, key);
    for (const who of ["assignee", "reporter", "creator"]) if (r.get(`${who} id`) && r.get(who)) names.set(r.get(`${who} id`), r.get(who));
  }
  const tasks = rows.map((r): Task => {
    const key = r.get("issue key") || `row ${r.at}`, code = r.get("project key") || key.replace(/-\d+$/, ""), name = r.get("project name") || code;
    if (!projects.has(code)) projects.set(code, { key: code, name, place: code === name ? "" : code });
    const status = r.get("status") || "To Do", group = r.get("status category").toLowerCase(), resolution = r.get("resolution"), named = kindOf(status);
    const kind: StateKind | undefined = group === "done" || group === "complete" ? (named === "cancelled" ? "cancelled" : "done") : group === "in progress" ? "doing" : group === "to do" || group === "new" ? (named === "backlog" ? "backlog" : "todo") : undefined;
    const closed = (kind ?? named) === "done", over = closed || (kind ?? named) === "cancelled", up = [r.get("parent key"), r.get("parent"), r.get("parent id"), r.get("custom field (epic link)")].map((x) => idOf.get(x)).find((x) => x && x !== key);
    const said = r.all("comment").flatMap((c): Said[] => { const m = SAID.exec(c), at = m ? momentOf(m[1]!, how.dayFirst) : null; return m && at ? [{ text: jiraText(m[3]!.trim()), by: names.get(m[2]!) ?? (/[@ ]/.test(m[2]!) ? m[2]! : ""), at }] : [{ text: jiraText(c), by: "", at: null }]; });
    const files = r.all("attachment").flatMap((a) => { const url = /https?:\/\/[^\s;]+$/.exec(a)?.[0]; return url ? [{ url, title: a.split(";").at(-2) ?? "" }] : []; });
    const secs = Number(r.get("original estimate"));
    return {
      key, project: code, up: up ?? null, title: r.get("summary"), text: jiraText(r.get("description")), status, kind, closed, done: over ? (momentOf(r.get("resolved"), how.dayFirst) ?? momentOf(r.get("status category changed"), how.dayFirst) ?? (resolution ? momentOf(r.get("updated"), how.dayFirst) : null)) : null,
      created: momentOf(r.get("created"), how.dayFirst), start: dayOf(r.get("start date", "custom field (start date)"), how.zone, how.dayFirst), due: dayOf(r.get("due date", "due"), how.zone, how.dayFirst), people: r.get("assignee") ? [r.get("assignee")] : [],
      labels: [...new Set([...r.all("labels").flatMap((l) => l.split(/[\s,]+/)), ...r.all("components"), ...r.all("component/s"), ...r.all("component s")].filter(Boolean))], priority: priorityFrom(r.get("priority")), estimate: secs > 0 ? Math.round(secs / 36) / 100 || null : null,
      said, checks: [], links: files, extra: how.extraOf(r), after: r.all("inward issue link (blocks)"),
    };
  });
  return { tasks: before(once(tasks), (_, i) => rows[i]!.all("outward issue link (blocks)"), rows.map((r) => r.get("issue key") || `row ${r.at}`)), projects: [...projects.values()] };
}
/** What one task says it blocks is the other way around on the other one. */
function before(tasks: Task[], of: (key: string, i: number) => string[], keys: string[]) {
  const at = new Map(tasks.map((t) => [t.key, t]));
  keys.forEach((k, i) => { for (const other of of(k, i)) { const t = at.get(other); if (t && other !== k && !t.after.includes(k)) t.after.push(k); } });
  return tasks;
}

function fromLinear(rows: Row[], how: How): Read {
  const projects = new Map<string, { key: string; name: string; place: string }>();
  const tasks = rows.map((r): Task => {
    const team = r.get("team"), name = r.get("project") || team || fileName(how.file), project = [team, r.get("project")].join("\n");
    if (!projects.has(project)) projects.set(project, { key: project, name, place: r.get("project") ? team : "" });
    const status = r.get("status") || "Todo", finished = momentOf(r.get("completed"), how.dayFirst), done = finished ?? momentOf(r.get("canceled"), how.dayFirst), kind: StateKind | undefined = finished ? "done" : r.get("canceled") ? "cancelled" : /^triage$/i.test(status) ? "backlog" : undefined;
    return {
      key: r.get("id") || `row ${r.at}`, project, up: r.get("parent issue") || null, title: r.get("title"), text: lines(r.get("description")), status, kind, closed: (kind ?? kindOf(status)) === "done", done, created: momentOf(r.get("created"), how.dayFirst),
      start: null, due: dayOf(r.get("due date"), how.zone, how.dayFirst), people: r.get("assignee") ? [r.get("assignee")] : [], labels: listOf(r.get("labels")), priority: priorityFrom(r.get("priority")), estimate: null, said: [], checks: [], links: [], extra: how.extraOf(r), after: listOf(r.get("blocked by")),
    };
  });
  return { tasks: before(once(tasks), (_, i) => listOf(rows[i]!.get("blocks", "blocking")), rows.map((r) => r.get("id") || `row ${r.at}`)), projects: [...projects.values()] };
}

/** "Homepage (https://www.notion.so/…)", or with the name of a file: a page Notion links to, by its title. */
const PAGE = /\s*\((?:https?:\/\/(?:www\.|app\.)?notion\.(?:so|com|site)[^()\s]*|[^()]*\.(?:md|csv))\)/g;
const titles = (s: string) => s.replace(PAGE, "");
const pagesIn = (s: string) => { const all = [...s.matchAll(new RegExp(`(.+?)${PAGE.source}(?:,\\s*|$)`, "g"))].map((m) => m[1]!.trim()); return all.length ? all : listOf(s); };
function fromNotion(rows: Row[], names: string[], how: How, pages?: Map<string, string | null>): Read {
  const cell = (r: Row, what: keyof typeof NOTION) => { for (let i = 1; i < names.length; i++) if (NOTION[what].test(names[i]!) && clean(r.cells[i])) return clean(r.cells[i]); return ""; };
  const title = (r: Row) => clean(r.cells[0]), at = new Map<string, number[]>(), whole = how.file.replace(/\.[a-z]+$/i, "").replace(/_all$/, "").replace(/\s+[0-9a-f]{32}$/i, "").trim() || "Moved tasks";
  rows.forEach((r, i) => { const was = at.get(title(r)); if (was) was.push(i); else at.set(title(r), [i]); });
  const only = (cell_: string) => pagesIn(cell_).map((n) => at.get(n)).filter((x) => x?.length === 1).map((x) => `row ${rows[x![0]!]!.at}`);
  // A page only says its title, so one that two tasks have can't be given to either.
  const twin = (r: Row) => pages?.get(title(r)) === null || (!!pages?.get(title(r)) && at.get(title(r))!.length > 1), said = (r: Row) => (twin(r) ? "" : pages?.get(title(r)) ?? "");
  const tasks = rows.map((r): Task => {
    const key = `row ${r.at}`, ticked = /^yes$/i.test(cell(r, "tick")), status = cell(r, "status") || (ticked ? DONE : "To do"), closed = kindOf(status) === "done" || ticked;
    // A range has the first and the last day.
    const [first, last] = cell(r, "due").split(/\s*→\s*/), own = cell(r, "start").split(/\s*→\s*/)[0];
    const project = pagesIn(cell(r, "project"))[0] || whole, up = only(cell(r, "up"))[0];
    return {
      key, project, up: up && up !== key ? up : null, title: title(r), text: [titles(cell(r, "text")), said(r)].filter(Boolean).join("\n\n"), status: ticked && kindOf(status) !== "cancelled" && kindOf(status) !== "done" ? DONE : status, closed, ticked, done: momentOf(cell(r, "closed"), how.dayFirst),
      created: momentOf(cell(r, "made"), how.dayFirst), start: dayOf(own || (last ? first! : ""), how.zone, how.dayFirst), due: dayOf(last || first || "", how.zone, how.dayFirst), people: listOf(cell(r, "people")), labels: listOf(cell(r, "tags")), priority: priorityFrom(cell(r, "priority")), estimate: null,
      said: [], checks: [], links: [], extra: how.extraOf(r), after: only(cell(r, "after")),
    };
  });
  return { unclear: rows.filter(twin).length, tasks: before(tasks, (_, i) => only(cell(rows[i]!, "before")), tasks.map((t) => t.key)), projects: [...new Set(tasks.map((t) => t.project))].map((name) => ({ key: name, name, place: name === whole ? "" : whole })) };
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
  if (!content.length) return null;
  const doc: Doc = { type: "doc", content };
  // Thousands of short lines weigh more than a task can hold. They stay whole as one block of plain text.
  if (JSON.stringify(doc).length < 280_000) return doc;
  return { type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: [text.slice(0, 60_000), ...checks.flatMap((c) => [c.name || "Checklist", ...c.items.map((i) => `[${i.done ? "x" : " "}] ${i.text}`)])].join("\n").slice(0, 150_000) }] }] };
}

export type Choices = {
  /** Only these projects, with what they're called here and for which client. */ projects: Record<string, { on: boolean; name: string; company: string | null }>;
  /** Who's who on the team, or nobody. */ people: Record<string, string | null>;
  kinds: Record<string, StateKind>; fields: boolean;
  /** Everyone on the team, for who wrote a comment. */ team?: { id: string; email: string }[];
};
type Field = { key: string; name: string; kind: string; options?: { id: string; name: string }[] };
export type Plan = { projects: { key: string; name: string; company: string | null; states: { key: string; name: string; kind: StateKind }[]; fields: Field[]; people: string[] }[]; rows: Record<string, unknown>[]; ties: [string, string][] };

const ORDER: StateKind[] = ["backlog", "todo", "doing", "done", "cancelled"];
/** The columns of one project: the statuses its tasks have, 20 at most, with one for open and one for finished tasks. */
export function statesOf(tasks: Task[], kinds: Record<string, StateKind>) {
  const seen = new Map<string, { key: string; name: string; kind: StateKind; n: number }>();
  for (const t of tasks) { const key = word(t.status), was = seen.get(key); if (was) was.n++; else seen.set(key, { key, name: t.status, kind: kinds[key] ?? kindOf(t.status), n: 1 }); }
  let all = [...seen.values()];
  // The ones with the most tasks stay. The rest of the tasks go to the first of their kind.
  const busy = [...all].sort((a, b) => b.n - a.n), isOpen = (s: { kind: StateKind }) => ["backlog", "todo", "doing"].includes(s.kind), must = [busy.find(isOpen), busy.find((s) => s.kind === "done")];
  const kept = new Set([...must.flatMap((s) => (s ? [s] : [])), ...busy].map((s) => s.key).filter((k, i, l) => l.indexOf(k) === i).slice(0, MOST_STATES - must.filter((s) => !s).length));
  all = all.filter((s) => kept.has(s.key));
  const extra = (key: string, name: string, kind: StateKind) => all.push({ key, name, kind, n: 0 });
  if (!all.some(isOpen)) extra("+open", "To do", "todo");
  if (!all.some((s) => s.kind === "done")) extra("+done", DONE, "done");
  all.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  // Two long names can be the same once they're cut.
  const names = new Set<string>();
  for (const s of all) s.name = free(names, s.name);
  const place = (t: Task) => {
    // A task that was ticked off stays finished, also when its section is for open tasks.
    if (t.ticked && !["done", "cancelled"].includes(kinds[word(t.status)] ?? kindOf(t.status))) return all.find((s) => s.kind === "done")!.key;
    const key = word(t.status), kind = kinds[key] ?? kindOf(t.status); return (all.find((s) => s.key === key) ?? all.find((s) => s.kind === kind) ?? all.find((s) => (s.kind === "done") === (kind === "done")) ?? all[0]!).key;
  };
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
    if (every((s) => numberOf(s, hint) !== null)) return { key: name, name, kind: /date/.test(hint) ? "date" : "number" };
    if (every(isDay)) return { key: name, name, kind: "date" };
    if (every((s) => /^https?:\/\/[^\s/]+\.\S+$/.test(s) && s.length <= 2000)) return { key: name, name, kind: "link" };
  }
  return { key: name, name, kind: "text" };
}
/** Only what's surely a number: "Q1", a phone number and a long ID aren't, and 1.200 is 1,200 in half the world. */
const numberOf = (s: string, hint = "") => {
  const money = /currency|money/.test(hint), v = s.replace(money ? /^(-?)[^\d.-]{0,4}/ : /^(-?)\p{Sc}?\s?/u, "$1").replace(/,(?=\d{3}(\D|$))/g, "");
  return /^-?\d+(\.\d+)?$/.test(v) && !/^-?0\d/.test(v) && v.replace(/\D/g, "").length <= 15 && (hint || !/^-?\d{1,3}\.\d{3}$/.test(v)) ? Number(v) : null;
};
const valueOf = (f: Field, s: string, zone: string, hint: string): unknown =>
  f.kind === "yes" ? /^true$/i.test(s) || undefined : f.kind === "choice" ? f.options!.find((o) => o.name === s)?.id : f.kind === "number" ? numberOf(s, hint) : f.kind === "date" ? dayOf(s, zone, false) : s;

/** What goes to the database: projects first, then tasks with every parent before what's inside it. */
export function planOf(found: Found, c: Choices, zone: string): Plan {
  const hints = new Map(found.fields.map((f) => [f.name, f.hint])), tagsOf = new Map<string, Set<string>>();
  const projects: Plan["projects"] = [], rows: Plan["rows"] = [], at = new Map(found.tasks.map((t) => [t.key, t]));
  const on = found.projects.filter((p) => c.projects[p.key]?.on), kept = new Set(on.map((p) => p.key));
  const place = new Map<string, (t: Task) => string>(), fields = new Map<string, Field[]>(), of = new Map<string, Task[]>();
  for (const t of found.tasks) if (kept.has(t.project)) of.set(t.project, [...(of.get(t.project) ?? []), t]);
  on.forEach((p, i) => {
    const tasks = of.get(p.key) ?? [], s = statesOf(tasks, c.kinds), key = `p${i}`;
    const own = c.fields ? found.fields.map((f) => [f, tasks.map((t) => t.extra[f.name] ?? "")] as const).filter(([, v]) => v.some(Boolean)).slice(0, MOST_FIELDS).map(([f, v]) => fieldOf(f.name, f.hint, v)) : [];
    tagsOf.set(p.key, new Set(topTags(tasks))); place.set(p.key, s.place); fields.set(p.key, own);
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
    const own = fields.get(t.project)!, fieldValues: Record<string, unknown> = {}, over: string[] = [];
    let room = 30_000;
    own.forEach((f, k) => {
      const v = t.extra[f.name] ? valueOf(f, t.extra[f.name]!, zone, hints.get(f.name) ?? "") : undefined;
      if (v === undefined || v === null) return;
      // What's too long for a field goes in the description.
      const size = JSON.stringify(v).length;
      if (typeof v === "string" && (v.length > 5000 || size > room)) return void over.push(`${f.name}: ${v}`);
      room -= size;
      fieldValues[`f${k}`] = v;
    });
    const long = [t.title.length > 300 ? t.title : "", t.text, ...over].filter(Boolean).join("\n"), tags = tagsOn(t).filter((l) => tagsOf.get(t.project)!.has(l));
    rows.push(JSON.parse(JSON.stringify({
      key: t.key, project: keyOf.get(t.project), up: n ? t.up : undefined, state: place.get(t.project)!(t), title: t.title.replace(/\s+/g, " ").slice(0, 300), doc: docOf(long, t.checks) ?? undefined, priority: t.priority === "none" ? undefined : t.priority,
      assignees: [...new Set(t.people.map((p) => c.people[p]).filter(Boolean))], labels: tags.length ? tags : undefined, estimate: t.estimate ?? undefined, start_on: t.start ?? undefined, due_at: t.due ?? undefined, created_at: t.created ?? undefined, done_at: t.done ?? undefined,
      fields: Object.keys(fieldValues).length ? fieldValues : undefined, links: t.links.length ? t.links : undefined, comments: t.said.length ? t.said.map((s) => sayer(s, found, c)) : undefined,
    })) as Record<string, unknown>);
  }
  const sent = new Set(tasks.map(({ t }) => t.key));
  return soundAll({ projects, rows, ties: tasks.flatMap(({ t }) => t.after.filter((k) => sent.has(k) && k !== t.key).map((k): [string, string] => [k, t.key])).slice(0, 20_000) });
}
const tagsOn = (t: Task) => [...new Set(t.labels.map((l) => sound(l.slice(0, 60)).trim()).filter(Boolean))].slice(0, TASK_TAGS);
/** The labels a project gets: the ones used most when there are more than it can have. */
function topTags(tasks: Task[]) {
  const n = new Map<string, number>();
  for (const t of tasks) for (const l of tagsOn(t)) n.set(l, (n.get(l) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, MOST_TAGS).map(([l]) => l);
}
/** What doesn't fit, in plain sentences, so nobody finds out afterwards. */
export function leftOut(found: Found): string[] {
  const out: string[] = found.others?.length ? [`This export has more tables: ${found.others.slice(0, 5).join(", ")}${found.others.length > 5 ? ` and ${found.others.length - 5} more` : ""}. Export those one by one to move them in too.`] : [], of = new Map<string, Task[]>(), many = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n.toLocaleString("en-US")} ${more}`);
  for (const t of found.tasks) { const was = of.get(t.project); if (was) was.push(t); else of.set(t.project, [t]); }
  for (const p of found.projects) {
    const tasks = of.get(p.key) ?? [], states = new Set(tasks.map((t) => word(t.status))).size, fields = found.fields.filter((f) => tasks.some((t) => t.extra[f.name])).length, tags = new Set(tasks.flatMap(tagsOn)).size;
    if (states > MOST_STATES) out.push(`${p.name} has ${states} statuses and a project holds ${MOST_STATES}. Tasks in the least used ones move to another status of the same type.`);
    if (fields > MOST_FIELDS) out.push(`${p.name} has ${fields} custom fields. The first ${MOST_FIELDS} come in.`);
    if (tags > MOST_TAGS) out.push(`${p.name} has ${tags} labels. The ${MOST_TAGS} used most come in.`);
  }
  const n = (ok: (t: Task) => boolean) => found.tasks.filter(ok).length;
  const tags = n((t) => new Set(t.labels).size > TASK_TAGS), said = n((t) => t.said.length > TASK_SAID), links = n((t) => t.links.length > TASK_LINKS), undated = n((t) => (t.closed || (t.kind ?? kindOf(t.status)) === "cancelled") && !t.done);
  if (found.unclear) out.push(`${many(found.unclear, "task has", "tasks have")} the same name as another one, so the text of their pages stays out. You can copy it over from Notion.`);
  if (tags) out.push(`${many(tags, "task has", "tasks have")} more than ${TASK_TAGS} labels. The first ${TASK_TAGS} come in.`);
  if (said) out.push(`${many(said, "task has", "tasks have")} more than ${TASK_SAID} comments. The first ${TASK_SAID} come in.`);
  if (links) out.push(`${many(links, "task has", "tasks have")} more than ${TASK_LINKS} files. The first ${TASK_LINKS} come in as links.`);
  if (undated) out.push(`${many(undated, "finished task has", "finished tasks have")} no finish date in the file, so today is used.`);
  return out;
}
/** A comment by someone on the team is theirs. Anyone else's says who wrote it. */
function sayer(s: Said, found: Found, c: Choices) {
  const p = s.by ? found.people.find((x) => [x.name, x.email].some((v) => v && v.toLowerCase() === s.by.toLowerCase())) : undefined;
  // ClickUp names who has a task, and writes an email address on a comment.
  const by = (p ? c.people[p.key] : null) ?? c.team?.find((m) => s.by && m.email.toLowerCase() === s.by.toLowerCase())?.id;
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

