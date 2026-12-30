import type { SupabaseClient } from "@supabase/supabase-js";
import { pagesToMarkdown } from "@/lib/markdown";
import type { Mate } from "@/lib/projects";
import type { Doc, Rich } from "@/lib/rich";
import { must } from "../ui";

/** Pages as one Markdown text. Links to tasks and pages get the titles that whoever exports can see. */
export async function markdownOf(sb: SupabaseClient, pages: { title: string; doc: Doc | null }[], team: Mate[]): Promise<string> {
  const ids = { task: new Set<string>(), page: new Set<string>() }, title = new Map<string, string>();
  const look = (n: Rich) => { if (n.type === "ref") ids[n.attrs?.kind === "page" ? "page" : "task"].add(String(n.attrs?.id)); n.content?.forEach(look); };
  pages.forEach((p) => p.doc && look(p.doc));
  for (const [kind, all] of Object.entries(ids)) for (let i = 0; i < all.size; i += 100) {
    for (const x of must(await sb.from(`${kind}s`).select("id, title").in("id", [...all].slice(i, i + 100))) as { id: string; title: string }[]) title.set(x.id, x.title || "Untitled");
  }
  return pagesToMarkdown(pages, { ref: (_, id) => title.get(id) ?? null, person: (id) => team.find((m) => m.value === id)?.label ?? null });
}
/** The texts of pages, in the order asked for. */
export async function docsOf(sb: SupabaseClient, ids: string[]): Promise<{ title: string; doc: Doc | null }[]> {
  const got = new Map<string, { title: string; doc: Doc | null }>();
  for (let i = 0; i < ids.length; i += 20) for (const p of must(await sb.from("pages").select("id, title, doc").in("id", ids.slice(i, i + 20))) as { id: string; title: string; doc: Doc | null }[]) got.set(p.id, p);
  return ids.flatMap((id) => got.get(id) ?? []);
}
export const fileNameOf = (title: string) => `${title.replace(/[\\/:*?"<>|\p{Cc}]/gu, " ").trim().slice(0, 80) || "Page"}.md`;
