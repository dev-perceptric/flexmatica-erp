// Projects and tasks: what the screens and tests share (docs/logic.md, section 35). The database keeps the rules (db/035_projects.sql).

import { nameFromEmail } from "./names.ts";
import { healthOf } from "./planning.ts";

export type Tone = "gray" | "brand" | "violet" | "green" | "amber" | "red" | "turquoise" | "sky" | "pink" | "yellow";
export type StateKind = "backlog" | "todo" | "doing" | "done" | "cancelled";
export type State = { id: string; name: string; kind: StateKind; position: number };
export type Priority = "none" | "low" | "medium" | "high" | "urgent";
export type ProjectStatus = "planned" | "active" | "hold" | "done";

export const KINDS: { value: StateKind; label: string; tone: Tone }[] = [
  { value: "backlog", label: "Backlog", tone: "gray" },
  { value: "todo", label: "To do", tone: "sky" },
  { value: "doing", label: "In progress", tone: "amber" },
  { value: "done", label: "Done", tone: "green" },
  { value: "cancelled", label: "Cancelled", tone: "red" },
];
export const PRIORITIES: { value: Priority; label: string; tone: Tone }[] = [
  { value: "urgent", label: "Urgent", tone: "red" },
  { value: "high", label: "High", tone: "amber" },
  { value: "medium", label: "Medium", tone: "yellow" },
  { value: "low", label: "Low", tone: "sky" },
  { value: "none", label: "None", tone: "gray" },
];
export const PROJECT_STATUSES: { value: ProjectStatus; label: string; tone: Tone }[] = [
  { value: "planned", label: "Planned", tone: "sky" },
  { value: "active", label: "Active", tone: "green" },
  { value: "hold", label: "On hold", tone: "amber" },
  { value: "done", label: "Completed", tone: "gray" },
];
export const isClosed = (k: StateKind) => k === "done" || k === "cancelled";
export const priorityOf = (v: string) => PRIORITIES.find((p) => p.value === v) ?? PRIORITIES.at(-1)!;
export const projectStatusOf = (v: string) => PROJECT_STATUSES.find((s) => s.value === v) ?? PROJECT_STATUSES[1]!;

// Several columns in progress each get their own color, so the board reads at a glance.
const DOING: Tone[] = ["amber", "violet", "pink", "turquoise", "yellow"];
/** Each column's color, by its name. */
export function stateTones(states: State[]): Record<string, Tone> {
  let n = 0;
  return Object.fromEntries(states.map((s) => [s.name, s.kind === "doing" ? DOING[n++ % DOING.length]! : KINDS.find((k) => k.value === s.kind)!.tone]));
}

/** "3 of 8", as a share. Nothing to do yet is 0. */
export const share = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0);

export type StateDraft = { id?: string; name: string; kind: StateKind };
/** Why these columns can't be saved, in one line. The database checks the same. */
export function statesProblem(rows: StateDraft[]): string | null {
  const names = rows.map((r) => r.name.trim().toLowerCase());
  if (names.some((n) => !n)) return "Every column needs a name";
  if (new Set(names).size < names.length) return "Give each column its own name";
  if (!rows.some((r) => !isClosed(r.kind))) return "Keep a column for open tasks";
  if (!rows.some((r) => r.kind === "done")) return "Keep a column for done tasks";
  return null;
}

export type Mate = { value: string; label: string };
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A comment cut into plain text and the teammates it names. The longest name wins, so "@Sam Lee" is never "@Sam". */
export function mentionParts(text: string, team: Mate[]): { text: string; who?: string }[] {
  const names = [...team].filter((m) => m.label).sort((a, b) => b.label.length - a.label.length);
  if (!names.length) return text ? [{ text }] : [];
  const at = new RegExp(`(?<![\\p{L}\\p{N}@.])@(${names.map((m) => escaped(m.label)).join("|")})(?![\\p{L}\\p{N}])`, "giu");
  const out: { text: string; who?: string }[] = [];
  let from = 0;
  for (const m of text.matchAll(at)) {
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    out.push({ text: m[0], who: names.find((x) => x.label.toLowerCase() === m[1]!.toLowerCase())!.value });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}
export const mentioned = (text: string, team: Mate[]) => [...new Set(mentionParts(text, team).flatMap((p) => (p.who ? [p.who] : [])))];

export const fileSize = (bytes: number) => (bytes < 1000 ? `${bytes} B` : bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

export type Relation = "blocked" | "blocks" | "related" | "duplicate" | "duplicated" | "starts" | "started" | "finishes" | "finished";
/** How a task stands to another, in the order they're shown. */
export const RELATIONS: { value: Relation; label: string }[] = [
  { value: "blocked", label: "Blocked by" },
  { value: "blocks", label: "Blocks" },
  { value: "related", label: "Related to" },
  { value: "duplicate", label: "Duplicate of" },
  { value: "duplicated", label: "Duplicated by" },
  { value: "started", label: "Starts after" },
  { value: "starts", label: "Starts before" },
  { value: "finished", label: "Finishes after" },
  { value: "finishes", label: "Finishes before" },
];
export const EMOJI = ["👍", "👎", "🎉", "❤️", "😄", "👀", "🚀", "✅"] as const;
/** The number on a task and its project's key, like WEB-12. */
export const codeOf = (t: { number: number | null; projects?: { key: string } | null }) => (t.projects && t.number ? `${t.projects.key}-${t.number}` : null);

export type NoticeKind = "assigned" | "mentioned" | "comment" | "state" | "change" | "created" | "due" | "update" | "request" | "approval" | "failed" | "repeat";
const FIELD: Record<string, string> = {
  title: "title", description: "description", priority: "priority", assignees: "assignees", labels: "labels", start_on: "start date", due_at: "due date", private: "who can see it", estimate: "estimate", project: "project", parent: "parent task", relation: "related tasks", file: "files", link: "links", cycle: "cycle", milestone: "milestone", modules: "modules", shared: "visibility to the client", type: "type", field: "fields",
};
const listed = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
/** What one line of the Inbox says after the name of who did it. A due date has nobody behind it. */
export function noticeText(kind: NoticeKind, data: Record<string, unknown>, count: number, due: (day: string) => string): string {
  if (kind === "assigned") return "assigned this to you";
  if (kind === "mentioned") return data.comment ? "mentioned you in a comment" : data.page ? "mentioned you on this page" : "mentioned you in the description";
  if (kind === "approval") return "waits for your approval";
  if (kind === "failed") return "couldn't run";
  if (kind === "request" && data.full) return `more than 200 emails came in today, so later ones weren't added. The first one left out is from ${String(data.by ?? "a client")}`;
  if (kind === "repeat") return data.gone ? `${nameFromEmail(String(data.gone))} left the team, and ${data.n === 1 ? "a repeating task was" : `${Number(data.n)} repeating tasks were`} theirs` : `couldn't make a repeating task: ${String(data.title)}`;
  if (kind === "request") return `new request from ${String(data.by ?? "the client")}`;
  if (kind === "comment" && data.by) return `${String(data.by)} (client) ${count > 1 ? `left the latest of ${count} new comments` : "commented"}`;
  if (kind === "comment") return count > 1 ? `left the latest of ${count} new comments` : "commented";
  if (kind === "state") return `moved this from ${String(data.was)} to ${String(data.now)}`;
  if (kind === "update") return `posted an update: ${healthOf(String(data.health)).label.toLowerCase()}`;
  if (kind === "created") return "created this task";
  if (kind === "due") return `Due ${due(String(data.due))}`;
  const all = (data.fields as string[] | undefined) ?? [];
  if (all.length === 1 && all[0] === "archived") return "archived this task";
  if (all.length === 1 && (all[0] === "unarchived" || all[0] === "restored")) return "restored this task";
  const known = all.flatMap((f) => FIELD[f] ?? []);
  return known.length ? `changed the ${listed(known)}` : "changed this task";
}

/** What to say after showing tasks to the client. Hidden ones stay hidden. */
export function sharedText(shared: boolean[]): string {
  const seen = shared.filter(Boolean).length, kept = shared.length - seen, tasks = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;
  return `The client sees ${seen ? tasks(seen) : "none of them"}${kept ? `. ${kept} ${kept === 1 ? "is" : "are"} hidden, and ${kept === 1 ? "stays" : "stay"} that way` : ""}`;
}

/** The lists beside My tasks, each at /tasks/ and its name. */
export type Place = "all" | "drafts" | "archived" | "trash";
export const isPlace = (v: string | undefined): v is Place => v === "all" || v === "drafts" || v === "archived" || v === "trash";
