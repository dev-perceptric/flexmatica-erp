"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { askConfirm, askText } from "../Dialogs";
import { Archive, Book, Folder, FolderPlus, Lock, MoreHorizontal, Pencil, Plus, Templates, Trash, Undo, Users } from "../Icons";
import { countOf } from "../ListTools";
import { Menu } from "../RecordBits";
import { useTeamChoices } from "../FieldColumns";
import { Button, Empty, ErrorNote, IconButton, Input, Loading, must, Notice, Page, TabNav, timeAgo, useApp, useLoad } from "../ui";
import { notify, useHidden } from "../Undo";
import { plainError } from "@/lib/retry";
import { treeOf, type WikiTab } from "@/lib/pages";
import { loadCollections, loadPages, NewPageButton, PageTree, usePageDeeds, type Collection } from "./pageBits";
import type { Project } from "./projectBits";
import { nameIn } from "./taskBits";


/** What the agency writes down for itself, in collections. */
export function WikiScreen({ tab }: { tab: WikiTab }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const [q, setQ] = useState("");
  const list = useLoad(async () => { const [pages, collections] = await Promise.all([loadPages(sb, ws.id), loadCollections(sb, ws.id)]); return { pages, collections }; }, `wiki:${ws.id}`, `scr:${ws.id}:wiki`);
  const all = list.data?.pages.filter((p) => !hidden.has(p.id)) ?? [];
  const deeds = usePageDeeds(list.reload);
  const known = new Set(list.data?.collections.filter((c) => !c.team_id || ws.above?.includes("teams")).map((c) => c.id));
  const shown = all.filter((p) => tab === "templates" ? p.template && !p.archived_at : tab === "archive" ? !!p.archived_at : !p.template && !p.archived_at && (tab === "private" ? p.private : !p.private && !p.project_id));
  const found = q.trim() ? treeOf(shown, () => false, q).map((b) => b.p) : null;
  const saved = async (work: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await work; if (error) notify(plainError(error.message, "Couldn't save")); list.reload(); };
  async function addCollection() { const name = await askText("New collection", { placeholder: "How we work", ok: "Add collection" }); if (name?.trim()) void saved(sb.from("page_collections").insert({ workspace_id: ws.id, name: name.trim().slice(0, 80) })); }
  async function rename(c: Collection) { const name = await askText("Rename collection", { initial: c.name, ok: "Save" }); if (name?.trim()) void saved(sb.from("page_collections").update({ name: name.trim().slice(0, 80) }).eq("id", c.id)); }
  async function drop(c: Collection) { if (await askConfirm(`Delete “${c.name}”?`, { body: "Its pages stay in the wiki, without a collection.", ok: "Delete", danger: true })) void saved(sb.from("page_collections").delete().eq("id", c.id)); }
  const empty = tab === "private" ? <Empty figure="padlock" title="No private pages" action={<NewPageButton at={{ p_private: true }} />}>Only you and the people you pick can open a private page.</Empty>
    : tab === "templates" ? <Empty figure="format" title="No templates yet" action={<Button onClick={() => void deeds.add({ p_template: true })}><Plus size={14} /> New template</Button>}>Write a page once, then start others from it. You can also choose Save as template from a page&apos;s menu.</Empty>
    : tab === "archive" ? <Empty figure="format" title="Nothing archived">Pages you archive wait here.</Empty>
    : <Empty figure="format" title="No pages yet" action={<NewPageButton at={{}} />}>Write down how your agency works, so everyone can find it.</Empty>;
  return (
    <Page
      icon={<Book size={14} />}
      title="Wiki"
      flush
      actions={tab === "trash" || tab === "archive" || !list.data ? undefined : tab === "templates" ? <Button onClick={() => void deeds.add({ p_template: true })}><Plus size={14} /> New template</Button> : <>{tab === "pages" ? <Button variant="ghost" onClick={() => void addCollection()}><FolderPlus size={14} /> New collection</Button> : null}<NewPageButton at={{ p_private: tab === "private" }} /></>}
      tabs={<TabNav look="line" label="Wiki" value={tab} onChange={(v) => router.push(v === "pages" ? "/wiki" : `/wiki/${v}`)} tabs={[{ value: "pages", label: "Pages", icon: <Book /> }, { value: "private", label: "Private", icon: <Lock /> }, { value: "templates", label: "Templates", icon: <Templates /> }, { value: "archive", label: "Archive", icon: <Archive /> }, { value: "trash", label: "Trash", icon: <Trash /> }]} />}
      toolbar={tab === "trash" || !shown.length ? undefined : <div className="w-64 max-w-full px-1"><Input type="search" aria-label="Find by title" placeholder="Find by title" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
    >
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : tab === "trash" ? <PageTrash /> : !list.data ? <Loading shape="table" /> : found ? (
        found.length ? <PageTree pages={found.map((p) => ({ ...p, parent_id: null }))} all={all} onChanged={list.reload} /> : <Empty compact figure="query" title="No page has these words in its title">Search looks inside the pages too.</Empty>
      ) : !shown.length && !(tab === "pages" && list.data.collections.length) ? empty : tab !== "pages" ? <PageTree pages={shown} all={all} onChanged={list.reload} /> : (
        <>
          {[...list.data.collections.filter((c) => !c.team_id), null, ...list.data.collections.filter((c) => c.team_id && ws.above?.includes("teams"))].map((c) => {
            const rows = shown.filter((p) => (c ? p.collection_id === c.id : !p.collection_id || !known.has(p.collection_id)));
            if ((!c || c.team_id) && !rows.length) return null;
            return (
              <section key={c?.id ?? "none"} aria-label={c?.name ?? "Other pages"} className="border-b border-line-light">
                {c || list.data!.collections.length ? (
                  <div className="flex min-h-10 items-center gap-2 bg-canvas px-(--gutter) text-[13px]">
                    {c?.team_id ? <Users size={14} className="text-faint" /> : <Folder size={14} className="text-faint" />}
                    <h2 className="min-w-0 font-medium wrap-anywhere">{c?.name ?? "Other pages"}</h2>
                    <span className="text-faint tabular-nums">{rows.length || ""}</span>
                    {c ? (
                      <span className="ml-auto flex">
                        <IconButton label={`New page in ${c.name}`} align="end" onClick={() => void deeds.add({ p_collection: c.id })}><Plus size={15} /></IconButton>
                        {!c.team_id && (c.created_by === session.user.id || ws.role !== "member") ? <Menu label={`Actions for ${c.name}`} icon={<MoreHorizontal size={16} />} items={[{ label: "Rename", icon: <Pencil size={14} />, onClick: () => void rename(c) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void drop(c) }]} /> : null}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {rows.length ? <PageTree pages={rows} all={all} onChanged={list.reload} /> : <p className="px-(--gutter) py-3 text-[13px] text-muted">No pages in this collection yet.</p>}
              </section>
            );
          })}
        </>
      )}
    </Page>
  );
}

type Gone = { id: string; title: string; place: string; trashed_at: string; trashed_by: string | null; more: number };
function PageTrash() {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const list = useLoad(async () => must(await sb.rpc("page_trash_list", { p_ws: ws.id })) as Gone[], `page-trash:${ws.id}`);
  const run = async (fn: "page_restore" | "page_delete", g: Gone) => {
    if (fn === "page_delete" && !(await askConfirm(`Delete “${g.title || "Untitled"}” for good?`, { body: `${g.more ? `${countOf(g.more, "pages")} inside it, and all` : "Its"} files and comments go too. This can't be undone.`, ok: "Delete for good", danger: true }))) return;
    const { error } = await sb.rpc(fn, { p_page: g.id });
    notify(error ? plainError(error.message, "Couldn't save") : fn === "page_restore" ? "Page restored" : "Deleted for good");
    list.reload();
  };
  if (list.error) return <div className="p-4"><ErrorNote message={list.error} /></div>;
  if (!list.data) return <Loading shape="table" />;
  if (!list.data.length) return <Empty figure="format" title="The trash is empty">Pages you delete wait here for 60 days.</Empty>;
  return (
    <>
      <div className="px-(--gutter) pt-3"><Notice message="Pages are deleted for good after 60 days in the trash." /></div>
      <ul className="divide-y divide-line-light">
        {list.data.map((g) => (
          <li key={g.id} className="flex min-h-12 flex-wrap items-center gap-2 px-(--gutter) py-2 text-[13px]">
            <span className="min-w-0 flex-1 basis-56"><span className="block font-medium wrap-anywhere">{g.title || "Untitled"}</span><span className="block text-[12px] text-muted wrap-anywhere">{g.place}, deleted {timeAgo(g.trashed_at)} by {nameIn(team, g.trashed_by)}{g.more ? `, with ${countOf(g.more, "pages")} inside it` : ""}</span></span>
            <Button variant="ghost" onClick={() => void run("page_restore", g)}><Undo size={13} /> Restore</Button>
            <IconButton label={`Delete ${g.title || "Untitled"} for good`} align="end" className="hover:!text-danger" onClick={() => void run("page_delete", g)}><Trash size={14} /></IconButton>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The pages of one project. */
export const ProjectPages = ({ project }: { project: Project }) => <PagesOf of={{ project: project.id }} lead={project.lead_id} closed={!!project.archived_at} />;

/** The pages of a project or a team. */
export function PagesOf({ of, lead, closed = false }: { of: { project: string } | { collection: string }; lead: string | null; closed?: boolean }) {
  const { sb, ws } = useApp();
  const id = "project" in of ? of.project : of.collection;
  const hidden = useHidden();
  const [q, setQ] = useState("");
  const list = useLoad(async () => ("project" in of ? loadPages(sb, ws.id, id) : (await loadPages(sb, ws.id)).filter((p) => p.collection_id === id)), `pages:${id}`, `scr:${ws.id}:pages:${id}`);
  const all = list.data?.filter((p) => !hidden.has(p.id)) ?? null;
  const shown = all?.filter((p) => !p.archived_at && !p.template) ?? null;
  const add = closed ? null : <NewPageButton at={"project" in of ? { p_project: id } : { p_collection: id }} />;
  if (list.error) return <div className="p-4"><ErrorNote message={list.error} /></div>;
  if (!shown || !all) return <Loading shape="table" />;
  if (!shown.length) return <Empty figure="format" title="No pages yet" action={add}>Keep the brief, the notes and the decisions next to the tasks.</Empty>;
  const found = q.trim() ? treeOf(shown, () => false, q).map((b) => ({ ...b.p, parent_id: null })) : shown;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 px-(--gutter) py-3"><div className="w-64 max-w-full"><Input type="search" aria-label="Find by title" placeholder="Find by title" value={q} onChange={(e) => setQ(e.target.value)} /></div>{add}</div>
      {found.length ? <PageTree pages={found} all={all} lead={lead} onChanged={list.reload} /> : <Empty compact figure="query" title="No page has these words in its title" />}
    </>
  );
}
