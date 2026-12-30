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
export const isBlank = (d: Doc | null | undefined) => !d || !some(d, (n) => n.type === "picture" || n.type === "mention" || n.type === "ref" || n.type === "file" || (n.type === "text" && !!n.text?.trim()));

export function picturesIn(d: Rich | null | undefined): string[] {
  if (!d) return [];
  return [...(d.type === "picture" && typeof d.attrs?.file === "string" ? [d.attrs.file] : []), ...(d.content ?? []).flatMap(picturesIn)];
}
/** The same text without its pictures, for a draft that has nowhere to keep them. */
export function withoutPictures(d: Doc | null): Doc | null {
  const strip = (n: Rich): Rich => (n.content ? { ...n, content: n.content.filter((c) => c.type !== "picture").map(strip) } : n);
  return d ? (strip(d) as Doc) : null;
}

/** The task or page an address of ours is about. */
export function refFrom(typed: string, origin: string): { kind: "task" | "page"; id: string } | null {
  if (!typed.startsWith(`${origin}/`)) return null;
  const m = /^\/(tasks|wiki)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/.exec(typed.slice(origin.length));
  return m ? { kind: m[1] === "tasks" ? "task" : "page", id: m[2]! } : null;
}
/** The words of a text, without its formatting. */
export const wordsOf = (n: Rich): string => (n.type === "text" ? (n.text ?? "") : n.type === "mention" ? `@${String(n.attrs?.label ?? "")}` : (n.content ?? []).map(wordsOf).join(""));
/** The headings of a text, for its outline. */
export const headingsOf = (d: Doc | null): { level: number; text: string }[] => (d?.content ?? []).filter((n) => n.type === "heading").map((n) => ({ level: Number(n.attrs?.level) || 1, text: wordsOf(n) }));

export type Block = { n: Rich; how: "same" | "added" | "gone" };
/** What changed between two texts, block by block. */
export function changesIn(was: Doc | null, now: Doc | null): Block[] {
  const plain = (n: Rich): Rich => ({ ...n, ...(n.marks ? { marks: n.marks.filter((m) => m.type !== "comment") } : {}), ...(n.content ? { content: n.content.map(plain) } : {}) });
  const key = (n: Rich) => JSON.stringify(plain(n), (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => !(Array.isArray(x) && !x.length)).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
  let a = was?.content ?? [], b = now?.content ?? [];
  const [ka, kb] = [a.map(key), b.map(key)];
  // What's the same at both ends needs no looking.
  let top = 0, end = 0;
  while (top < a.length && top < b.length && ka[top] === kb[top]) top++;
  while (end < a.length - top && end < b.length - top && ka[a.length - 1 - end] === kb[b.length - 1 - end]) end++;
  const head = b.slice(0, top), tail = b.slice(b.length - end);
  a = a.slice(top, a.length - end); b = b.slice(top, b.length - end);
  const [xa, xb] = [ka.slice(top, top + a.length), kb.slice(top, top + b.length)];
  const out: Block[] = [];
  // Two long texts with nothing in common: one after the other.
  if (a.length * b.length > 4_000_000) out.push(...a.map((n) => ({ n, how: "gone" as const })), ...b.map((n) => ({ n, how: "added" as const })));
  else {
    const m = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) m[i]![j] = xa[i] === xb[j] ? m[i + 1]![j + 1]! + 1 : Math.max(m[i + 1]![j]!, m[i]![j + 1]!);
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && xa[i] === xb[j]) { out.push({ n: b[j]!, how: "same" }); i++; j++; }
      else if (i < a.length && (j === b.length || m[i + 1]![j]! >= m[i]![j + 1]!)) out.push({ n: a[i++]!, how: "gone" });
      else out.push({ n: b[j++]!, how: "added" });
    }
  }
  return [...head.map((n) => ({ n, how: "same" as const })), ...out, ...tail.map((n) => ({ n, how: "same" as const }))];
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
