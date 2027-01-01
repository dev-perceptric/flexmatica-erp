"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { MENU_ROW } from "../CellPicker";
import { useTeamChoices } from "../FieldColumns";
import { Floating } from "../Floating";
import { Archive, ChevronDown, ChevronRight, Copy, ExternalLink, Globe, LinkIcon, Lock, MoreHorizontal, PageText, Plus, Refresh, Templates, Trash, ArrowDown, ArrowRight, ArrowUp } from "../Icons";
import { Modal } from "../Overlay";
import { Menu } from "../RecordBits";
import { allRows } from "../Records";
import { Select } from "../Select";
import { askConfirm } from "../Dialogs";
import { Avatar, Button, ErrorNote, Field, IconButton, Input, Loading, must, Segmented, Switch, timeAgo, useApp, useLoad } from "../ui";
import { deleteLater, notify } from "../Undo";
import { inside, nudge, ofOthers, pageTitle, treeOf, type PageRow } from "@/lib/pages";
import { plainError, withRetry } from "@/lib/retry";
import { copyLink } from "./quoteBits";
import { nameIn } from "./taskBits";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";

// What the wiki, a project's pages and an open page share.

export const PAGE = "id, project_id, collection_id, parent_id, root_id, position, title, owner_id, private, template, is_on, locked_at, archived_at, edited_at, edited_by";
export type Collection = { id: string; name: string; position: number; created_by: string | null; /** Whose pages these are, when only a team opens them. */ team_id: string | null };
export type Place = { p_project?: string | null; p_collection?: string | null; p_parent?: string | null; p_private?: boolean; p_template?: boolean; p_from?: string; p_title?: string };

export async function addPage(sb: SupabaseClient, ws: string, at: Place): Promise<string> {
  // Not tried again after a lost answer: the page could be there twice.
  const { data, error } = await sb.rpc("page_add", { p_ws: ws, ...at });
  if (error) throw new Error(error.message);
  return data as string;
}
export async function setPage(sb: SupabaseClient, id: string, d: object): Promise<string | null> {
  const { data, error } = await withRetry(() => sb.rpc("page_set", { p_page: id, d }));
  if (error) throw new Error(error.message);
  return data as string | null;
}
export const loadPages = (sb: SupabaseClient, ws: string, project?: string) => allRows<PageRow>((a, b) => { const q = sb.from("pages").select(PAGE).eq("workspace_id", ws); return (project ? q.eq("project_id", project) : q).order("position").order("id").range(a, b); });
export const loadCollections = async (sb: SupabaseClient, ws: string) => must(await sb.from("page_collections").select("id, name, position, created_by, team_id").eq("workspace_id", ws).order("position").order("id")) as Collection[];

/** Whether someone may lock, move, share, archive and delete it. The database has the last word. */
export function managesPage(p: PageRow, root: PageRow | undefined, me: string, admin: boolean, lead?: string | null) {
  const r = root ?? p;
  return r.owner_id === me || (!r.private && p.owner_id === me) || ((!r.private || !r.owner_id) && (admin || lead === me));
}

/** What can be done to a page from a list or from the page itself. */
export function usePageDeeds(reload: () => void) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const run = async (work: () => Promise<unknown>, failed: string, done?: string) => {
    try { await work(); if (done) notify(done); reload(); return true; } catch (e) { notify(plainError(e, failed)); return false; }
  };
  const go = (id: string) => router.push(`/wiki/${id}`);
  return {
    run,
    add: (at: Place) => run(async () => go(await addPage(sb, ws.id, at)), "Couldn't add the page"),
    copy: (p: PageRow) => run(async () => go(await addPage(sb, ws.id, { p_from: p.id, p_title: `${pageTitle(p).slice(0, 290)} (copy)`, p_project: p.parent_id ? null : p.project_id, p_collection: p.parent_id ? null : p.collection_id, p_parent: p.parent_id, p_private: p.private && !p.parent_id, p_template: p.template })), "Couldn't copy the page"),
    keep: (p: PageRow) => run(async () => {
      const id = await addPage(sb, ws.id, { p_from: p.id, p_template: true });
      // A page not everyone could read gives a template that's just as private.
      const { data } = await sb.from("pages").select("private").eq("id", id).maybeSingle();
      notify(data?.private ? "Saved as a private template, only for you" : "Saved as a template");
    }, "Couldn't save the template"),
    archive: (p: PageRow, on: boolean) => run(() => setPage(sb, p.id, { archived: on }), "Couldn't save", on ? "Page archived" : "Page restored"),
    place: (p: PageRow, position: number) => run(async () => { const { error } = await sb.rpc("page_move", { p_page: p.id, p_parent: p.parent_id, p_project: p.project_id, p_collection: p.collection_id, p_position: position }); if (error) throw new Error(error.message); }, "Couldn't move the page"),
    remove: (p: PageRow, more: number) => deleteLater(`Deleted ${pageTitle(p)}${more ? ` and ${more} inside it` : ""}`, [p.id], async () => { const { error } = await sb.rpc("page_trash", { p_page: p.id }); if (error) throw new Error(error.message); }, reload),
  };
}

/** A tree of pages. What's inside one shows when it's opened. */
export function PageTree({ pages, all, lead, onChanged }: { pages: PageRow[]; /** Every page there is, for what's inside and what's around. */ all: PageRow[]; lead?: string | null; onChanged: () => void }) {
  const { sb, ws, session } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [moving, setMoving] = useState<PageRow | null>(null);
  const deeds = usePageDeeds(onChanged);
  const flip = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  return (
    <>
      <ul className="divide-y divide-line-light">
        {treeOf(pages, (id) => open.has(id)).map(({ p, depth, kids }) => {
          const manages = managesPage(p, all.find((x) => x.id === p.root_id), session.user.id, ws.role !== "member", lead);
          const [up, down] = [nudge(all, p, -1), nudge(all, p, 1)], still = !!p.locked_at;
          return (
            <li key={p.id} className="relative flex min-h-10 items-center gap-1.5 py-1.5 pr-[calc(var(--gutter)+36px)] pl-(--gutter) text-[13px] hover:bg-hover">
              <span style={{ width: Math.min(depth, 8) * 18 }} className="shrink-0" />
              {kids ? <IconButton label={`${open.has(p.id) ? "Close" : "Open"} ${pageTitle(p)}`} aria-expanded={open.has(p.id)} className="size-6" onClick={() => flip(p.id)}>{open.has(p.id) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</IconButton> : <span className="size-6 shrink-0" />}
              <Link href={`/wiki/${p.id}`} className="flex min-w-0 flex-1 items-center gap-2 font-medium hover:underline">
                <PageText size={14} className="shrink-0 text-faint" />
                <span className="min-w-0 wrap-anywhere">{pageTitle(p)}</span>
              </Link>
              {p.private ? <span title="Private" className="text-faint"><Lock size={13} /><span className="sr-only">Private</span></span> : null}
              {p.is_on ? <span title="Anyone with the link" className="text-warning"><Globe size={13} /><span className="sr-only">Anyone with the link</span></span> : null}
              <span className="text-[12px] text-faint max-sm:hidden">{nameIn(team, p.edited_by)}, {timeAgo(p.edited_at)}</span>
              <span className="absolute top-1.5 right-(--gutter)">
                <Menu label={`Actions for ${pageTitle(p)}`} icon={<MoreHorizontal size={16} />} items={[
                  ...(p.archived_at || p.template ? [] : [{ label: "New page inside", icon: <Plus size={14} />, onClick: () => void deeds.add({ p_parent: p.id }) }]),
                  ...(up != null && !p.archived_at ? [{ label: "Move up", icon: <ArrowUp size={14} />, onClick: () => void deeds.place(p, up) }] : []),
                  ...(down != null && !p.archived_at ? [{ label: "Move down", icon: <ArrowDown size={14} />, onClick: () => void deeds.place(p, down) }] : []),
                  ...(manages && !still && !p.archived_at ? [{ label: "Move to", icon: <ArrowRight size={14} />, onClick: () => setMoving(p) }] : []),
                  { label: "Make a copy", icon: <Copy size={14} />, onClick: () => void deeds.copy(p) },
                  ...(p.template ? [] : [{ label: "Save as template", icon: <Templates size={14} />, onClick: () => void deeds.keep(p) }]),
                  ...(manages ? [
                    ...(p.template ? [] : [{ label: p.archived_at ? "Restore" : "Archive", icon: <Archive size={14} />, onClick: () => void deeds.archive(p, !p.archived_at) }]),
                    { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => deeds.remove(p, inside(all, p.id).length - 1) },
                  ] : []),
                ]} />
              </span>
            </li>
          );
        })}
      </ul>
      {moving ? <MovePage p={moving} onClose={() => setMoving(null)} onDone={() => { setMoving(null); onChanged(); }} /> : null}
    </>
  );
}

/** New page, and next to it the templates once there are some. */
export function NewPageButton({ at }: { at: Place }) {
  const { sb, ws } = useApp();
  const deeds = usePageDeeds(() => {});
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const spot = useRef<HTMLSpanElement>(null);
  const list = useLoad(async () => must(await sb.from("pages").select("id, title").eq("workspace_id", ws.id).eq("template", true).is("archived_at", null).order("title").limit(200)) as { id: string; title: string }[], `page-templates:${ws.id}`);
  const add = async (more: Place = {}) => { if (busy) return; setBusy(true); await deeds.add({ ...at, ...more }); setBusy(false); };
  return (
    <span ref={spot} className="flex items-center gap-1">
      {list.data?.length ? <IconButton label="New page from a template" align="end" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Templates size={15} /></IconButton> : null}
      <Button busy={busy} onClick={() => void add()}><Plus size={14} /> New page</Button>
      {open ? (
        <Floating anchor={spot} placement="bottom-end" onClose={() => setOpen(false)} role="menu" aria-label="Templates" maxHeight={320} className="w-64 overflow-y-auto rounded-lg bg-panel p-1 shadow-pop">
          {list.data!.map((t) => <button key={t.id} type="button" role="menuitem" onClick={() => { setOpen(false); void add({ p_from: t.id }); }} className={`${MENU_ROW} hover:bg-hover focus-visible:bg-hover`}><Templates size={14} className="text-faint" /><span className="min-w-0 wrap-anywhere">{pageTitle(t)}</span></button>)}
        </Floating>
      ) : null}
    </span>
  );
}

/** Another place for a page and what's inside it. */
export function MovePage({ p, onClose, onDone }: { p: PageRow; onClose: () => void; onDone: () => void }) {
  const { sb, ws } = useApp();
  const [project, setProject] = useState(p.project_id ?? "");
  const [collection, setCollection] = useState(p.collection_id ?? "");
  const [parent, setParent] = useState(p.parent_id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const places = useLoad(async () => {
    const [projects, collections, pages] = await Promise.all([sb.from("projects").select("id, name").eq("workspace_id", ws.id).is("archived_at", null).contains("parts", ["pages"]).order("name"), loadCollections(sb, ws.id), loadPages(sb, ws.id)]);
    return { projects: must(projects) as { id: string; name: string }[], collections, pages };
  }, `page-places:${ws.id}`);
  const all = places.data?.pages ?? [], own = new Set(inside(all, p.id).map((x) => x.id));
  const here = all.filter((x) => (x.project_id ?? "") === project && !x.template && !x.archived_at && !own.has(x.id));
  async function move() {
    setBusy(true);
    const { error: e } = await withRetry(() => sb.rpc("page_move", { p_page: p.id, p_parent: parent || null, p_project: parent ? null : project || null, p_collection: parent || project ? null : collection || null }));
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't move the page"));
    notify("Page moved");
    onDone();
  }
  const into = all.find((x) => x.id === parent);
  // A team's page that goes where the rest of the agency reads along.
  const teamOf = (c: string | null | undefined) => places.data?.collections.find((x) => x.id === c)?.team_id ?? null;
  const was = teamOf(p.collection_id), opens = !!was && !p.private && !project && !into?.private && teamOf(into ? into.collection_id : collection) !== was;
  return (
    <Modal title={`Move ${pageTitle(p)}`} submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={!places.data} onClick={() => void move()}>Move page</Button></>}>
      {places.error ? <ErrorNote message={places.error} /> : !places.data ? <Loading /> : (
        <div className="space-y-4">
          <Field label="Place"><Select ariaLabel="Place" value={project} onChange={(v) => { setProject(v); setParent(""); setCollection(""); }} options={[{ value: "", label: "Wiki" }, ...places.data.projects.map((x) => ({ value: x.id, label: x.name }))]} /></Field>
          {p.template ? null : <Field label="Inside"><Select ariaLabel="Inside" value={parent} onChange={setParent} options={[{ value: "", label: "No page" }, ...treeOf(here, () => true).map((x) => ({ value: x.p.id, label: `${"\u2003".repeat(x.depth)}${pageTitle(x.p)}` }))]} /></Field>}
          {!project && !parent && places.data.collections.length ? <Field label="Collection"><Select ariaLabel="Collection" value={collection} onChange={setCollection} options={[{ value: "", label: "No collection" }, ...places.data.collections.map((c) => ({ value: c.id, label: c.name }))]} /></Field> : null}
          {into && into.private !== p.private ? <p className="text-[13px] text-warning">{into.private ? "That page is private, so this one will be too." : "Everyone who sees that page will see this one."}</p> : opens ? <p className="text-[13px] text-warning">Only its team sees this page now. There, {teamOf(into ? into.collection_id : collection) ? "another team" : "everyone in the agency"} will see it.</p> : project && project !== p.project_id && !p.private ? <p className="text-[13px] text-muted">Whoever can open the project sees it.</p> : null}
          {error ? <ErrorNote message={error} /> : null}
        </div>
      )}
    </Modal>
  );
}

type Person = { user_id: string; can: "view" | "edit" };
/** Who sees a page: everyone who can open its place, or some people. And its link for anyone. */
export function SharePage({ p, root, place, manages, onClose, onChanged }: { p: PageRow; root: PageRow; /** Who "everyone" is. */ place: string; manages: boolean; onClose: () => void; onChanged: () => void }) {
  const { sb, ws, session } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const people = useLoad(async () => must(await sb.from("page_people").select("user_id, can").eq("page_id", root.id)) as Person[], `page-people:${root.id}:${root.private}`);
  const link = useLoad(async () => { const { data, error } = await sb.rpc("page_link", { p_page: p.id }); if (error) throw new Error(error.message); return { token: data as string | null }; }, `page-link:${p.id}:${p.is_on}`);
  const [busy, setBusy] = useState(false);
  const top = p.id === root.id, mine = root.owner_id === session.user.id;
  const url = link.data?.token ? `${window.location.origin}/w/${link.data.token}` : "";
  const put = async (d: object, id = p.id) => { setBusy(true); try { await setPage(sb, id, d); } catch (e) { notify(plainError(e, "Couldn't save")); } setBusy(false); people.reload(); link.reload(); onChanged(); };
  async function see(private_: boolean) {
    if (private_ === root.private) return;
    if (private_) {
      let theirs: PageRow[];
      try { theirs = ofOthers(await allRows<PageRow>((a, b) => sb.from("pages").select(PAGE).eq("root_id", root.id).order("position").order("id").range(a, b)), root.id, session.user.id); } catch (e) { return notify(plainError(e, "Couldn't save")); }
      if (theirs.length && !(await askConfirm("Make this page private?", { body: `${theirs.length === 1 ? `${pageTitle(theirs[0])} inside it was` : `${theirs.length} pages inside it were`} written by others. ${theirs.length === 1 ? "It moves" : "They move"} up next to this page, with everything inside, so nobody loses a page.`, ok: "Make private" }))) return;
    }
    await put({ private: private_ });
  }
  const all = people.data ?? [];
  const share = (list: Person[]) => void put({ people: Object.fromEntries(list.map((x) => [x.user_id, x.can])) });
  const rest = team.filter((m) => m.value !== root.owner_id && !all.some((x) => x.user_id === m.value));
  return (
    <Modal title="Share page" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-5 text-[13px]">
        {top ? (
          <div className="space-y-3">
            <Field label="Who sees it">
              {manages && (mine || root.private) ? <Segmented value={root.private ? "some" : "all"} onChange={(v) => void see(v === "some")} options={[{ value: "all", label: place }, { value: "some", label: "People you pick" }]} /> : <p>{root.private ? "People its owner picked" : place}</p>}
            </Field>
            {root.private ? (
              <>
                <ul className="space-y-1.5">
                  <li className="flex min-h-8 items-center gap-2"><Avatar label={nameIn(team, root.owner_id)} size={20} /><span className="min-w-0 flex-1 wrap-anywhere">{mine ? "You" : nameIn(team, root.owner_id)}</span><span className="text-muted">Owner</span></li>
                  {all.map((x) => (
                    <li key={x.user_id} className="flex min-h-8 items-center gap-2">
                      <Avatar label={nameIn(team, x.user_id)} size={20} />
                      <span className="min-w-0 flex-1 wrap-anywhere">{nameIn(team, x.user_id)}</span>
                      {manages ? <Select ariaLabel={`${nameIn(team, x.user_id)} can`} className="w-32" value={x.can} onChange={(v: "view" | "edit" | "none") => share(v === "none" ? all.filter((y) => y !== x) : all.map((y) => (y === x ? { ...y, can: v } : y)))} options={[{ value: "view" as const, label: "Can read" }, { value: "edit" as const, label: "Can edit" }, { value: "none" as const, label: "Remove" }]} /> : <span className="text-muted">{x.can === "edit" ? "Can edit" : "Can read"}</span>}
                    </li>
                  ))}
                </ul>
                {manages && rest.length ? <Select ariaLabel="Add someone" placeholder="Add someone" value="" onChange={(v) => { if (v) share([...all, { user_id: v, can: "edit" }]); }} options={rest.map((m) => ({ value: m.value, label: m.label }))} /> : null}
              </>
            ) : null}
          </div>
        ) : <p className="text-muted">Whoever sees <Link href={`/wiki/${root.id}`} className="font-medium text-ink underline">{pageTitle(root)}</Link> sees this page, because it&apos;s inside it.</p>}
        {manages && !p.template && !p.archived_at ? (
          <div className="space-y-2">
            <label className="flex items-start gap-2"><Switch label="Anyone with the link" on={p.is_on} disabled={busy} onChange={(on) => void put({ on })} /><span><span className="block font-medium">Anyone with the link</span><span className="block text-muted">They can read this page, what&apos;s inside it and its files. Comments stay with the team.</span></span></label>
            {url ? (
              <>
                <Input aria-label="Link" readOnly value={url} onFocus={(e) => e.target.select()} />
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" onClick={() => void copyLink(url)}><LinkIcon size={13} /> Copy link</Button>
                  <Button variant="ghost" onClick={() => window.open(url, "_blank", "noopener")}><ExternalLink size={13} /> Open</Button>
                  <Button variant="ghost" onClick={async () => { if (await askConfirm("Replace the link?", { body: "The old link stops working at once.", ok: "Replace link" })) { await put({ renew: true }); notify("The old link no longer works"); } }}><Refresh size={13} /> Replace link</Button>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
        {people.error || link.error ? <ErrorNote message={people.error || link.error} /> : null}
      </div>
    </Modal>
  );
}
