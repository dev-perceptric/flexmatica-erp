// The tree of pages: what a list shows, and where a page can go. Pure, for the screens and the tests.

export const WIKI_TABS = ["pages", "private", "templates", "archive", "trash"] as const;
export type WikiTab = (typeof WIKI_TABS)[number];
export type PageRow = { id: string; project_id: string | null; collection_id: string | null; parent_id: string | null; root_id: string; position: number; title: string; owner_id: string | null; private: boolean; template: boolean; is_on: boolean; locked_at: string | null; archived_at: string | null; edited_at: string; edited_by: string | null };
export const pageTitle = (p: { title: string } | null | undefined) => p?.title.trim() || "Untitled";
export const byPlace = (a: PageRow, b: PageRow) => a.position - b.position || (a.id < b.id ? -1 : 1);

export type Branch = { p: PageRow; depth: number; kids: number };
/** Rows of a tree as they're drawn. A page whose parent isn't in the list stands on top. With words, all that fit, flat. */
export function treeOf(all: PageRow[], open: (id: string) => boolean, words = ""): Branch[] {
  const q = words.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (q.length) return all.filter((p) => q.every((w) => pageTitle(p).toLowerCase().includes(w))).sort((a, b) => pageTitle(a).localeCompare(pageTitle(b))).map((p) => ({ p, depth: 0, kids: 0 }));
  const ids = new Set(all.map((p) => p.id)), under = new Map<string, PageRow[]>();
  for (const p of all) { const k = p.parent_id && ids.has(p.parent_id) ? p.parent_id : ""; under.set(k, [...(under.get(k) ?? []), p]); }
  const out: Branch[] = [];
  const walk = (k: string, depth: number) => { for (const p of (under.get(k) ?? []).sort(byPlace)) { out.push({ p, depth, kids: under.get(p.id)?.length ?? 0 }); if (open(p.id)) walk(p.id, depth + 1); } };
  walk("", 0);
  return out;
}
/** A page and everything inside it, in order. */
export const inside = (all: PageRow[], id: string): PageRow[] => { const p = all.find((x) => x.id === id); return p ? [p, ...all.filter((x) => x.parent_id === id).sort(byPlace).flatMap((x) => inside(all, x.id))] : []; };
/** The pages of others inside one of mine, each with what's in it. They move up when mine goes private. */
export const ofOthers = (all: PageRow[], id: string, me: string): PageRow[] => all.filter((x) => x.parent_id === id).flatMap((x) => (x.owner_id === me ? ofOthers(all, x.id, me) : [x]));
/** The pages a page is inside of, from the top. */
export function above(all: PageRow[], p: PageRow): PageRow[] { const up = p.parent_id ? all.find((x) => x.id === p.parent_id) : null; return up ? [...above(all, up), up] : []; }
/** The position that swaps a page with the one before or after it, or null at the end. */
export function nudge(all: PageRow[], p: PageRow, by: -1 | 1): number | null {
  // Only what the same list shows counts.
  const same = all.filter((x) => (x.id === p.id || !x.archived_at) && x.template === p.template && x.parent_id === p.parent_id && (p.parent_id || (x.project_id === p.project_id && x.collection_id === p.collection_id && x.private === p.private))).sort(byPlace);
  const to = same.findIndex((x) => x.id === p.id) + by;
  if (to < 0 || to >= same.length) return null;
  const at = same[to]!.position, next = same[to + by]?.position;
  return next == null ? at + by * 1024 : (at + next) / 2;
}
