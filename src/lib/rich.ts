// Formatted text: what the editor, the screens and the tests share. The database rebuilds every text from its own list of what's
// allowed (rich_clean in db/036_better_tasks.sql), so this only has to be right for people, never safe against them.

export type Mark = { type: string; attrs?: Record<string, unknown> };
export type Rich = { type: string; attrs?: Record<string, unknown>; content?: Rich[]; text?: string; marks?: Mark[] };
export type Doc = Rich & { type: "doc" };

/** Plain text as the editor holds it: a paragraph for each line. */
export function plainDoc(text: string): Doc | null {
  if (!text.trim()) return null;
  return { type: "doc", content: text.replace(/\r/g, "").split("\n").map((l) => (l ? { type: "paragraph", content: [{ type: "text", text: l }] } : { type: "paragraph" })) };
}

const some = (n: Rich, test: (n: Rich) => boolean): boolean => test(n) || !!n.content?.some((c) => some(c, test));
/** Nothing in it to keep. */
export const isBlank = (d: Doc | null | undefined) => !d || !some(d, (n) => n.type === "picture" || n.type === "mention" || (n.type === "text" && !!n.text?.trim()));

export function picturesIn(d: Rich | null | undefined): string[] {
  if (!d) return [];
  return [...(d.type === "picture" && typeof d.attrs?.file === "string" ? [d.attrs.file] : []), ...(d.content ?? []).flatMap(picturesIn)];
}
/** The same text without its pictures, for a draft that has nowhere to keep them. */
export function withoutPictures(d: Doc | null): Doc | null {
  const strip = (n: Rich): Rich => (n.content ? { ...n, content: n.content.filter((c) => c.type !== "picture").map(strip) } : n);
  return d ? (strip(d) as Doc) : null;
}

/** An address a link may open, with https in front when it's left out. Null for anything else. */
export function linkTo(typed: string): string | null {
  const t = typed.trim();
  if (!t || /[\s<>"]/.test(t)) return null;
  if (/^(https?:\/\/|mailto:)./i.test(t)) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[\w.-]+:\d+(\/|$)/.test(t)) return null;
  if (/^[^@/]+@[^@/]+\.[a-z]{2,}$/i.test(t)) return `mailto:${t}`;
  return /^[^/]+\.[^/.]+/.test(t) ? `https://${t}` : null;
}

export type NewTaskValues = { title?: string; description?: string; priority?: string; assignee?: string; start_on?: string; due_at?: string };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (v: string | null) => (v && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v) ? v : undefined);
/** What a link like /projects/…?new=task&title=… fills in. Whatever isn't valid is left out. */
export function taskFromLink(p: URLSearchParams, me: string, priorities: readonly string[]): NewTaskValues | null {
  if (p.get("new") !== "task") return null;
  const [start, due, priority] = [realDay(p.get("start_date")), realDay(p.get("due_date")), p.get("priority")?.toLowerCase()];
  const out: NewTaskValues = {
    title: p.get("title")?.trim().slice(0, 300) || undefined,
    description: p.get("description")?.trim().slice(0, 20000) || undefined,
    priority: priority && priorities.includes(priority) ? priority : undefined,
    assignee: p.get("assignee") === "me" ? me : undefined,
    start_on: start && due && start > due ? undefined : start,
    due_at: due,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as NewTaskValues;
}
