"use client";

import type { Editor } from "@tiptap/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { askConfirm } from "../Dialogs";
import { useTeamChoices } from "../FieldColumns";
import { Archive, ArrowRight, Copy, Download, Eye, Globe, History, ListTree, Lock, MessageCircle, MoreHorizontal, PageText, Plus, Printer, Star, Templates, Trash, Unlock, Users } from "../Icons";
import { useRecent } from "../openTask";
import { Sheet } from "../Overlay";
import { Printed } from "../Printed";
import { Menu } from "../RecordBits";
// Straight away, not when it's first drawn: whoever opens a page can write at once.
import RichEditor from "../rich/Editor";
import { keepPicture } from "../rich/Picture";
import { RichPlaced } from "../rich/place";
import { afterwards, colorOf, Live, type Saving, type Since } from "../rich/together";
import { RichView } from "../rich/View";
import { allRows } from "../Records";
import { Badge, Button, Empty, ErrorNote, IconButton, Loading, must, Page, timeAgo, useApp, useLoad } from "../ui";
import { notify, useHidden } from "../Undo";
import { useFavorites } from "../useFavorites";
import { above, byPlace, inside, pageTitle } from "@/lib/pages";
import { smallJpeg } from "@/lib/picture";
import type { Mate } from "@/lib/projects";
import { isHiccup, plainError, withRetry } from "@/lib/retry";
import { headingsOf, type Doc } from "@/lib/rich";
import { FILE_MAX, giveFile, toBase64 } from "./fileBits";
import { loadPages, managesPage, MovePage, setPage, SharePage, usePageDeeds } from "./pageBits";
import { PageHistory } from "./PageHistory";
import { docsOf, fileNameOf, markdownOf } from "./pageExport";
import { PageTalk, type Draft, type PageComment } from "./PageTalk";
import { nameIn, useProjectPeople } from "./taskBits";
import type { SupabaseClient } from "@supabase/supabase-js";

type Around = { id: string; name: string; private: boolean; lead_id: string | null };
type Side = "comments" | "outline";
/** Text that has no place in the page anymore, so it can still be copied. */
type Lost = { why: string; doc: Doc };
type Hold = { live: Live; editor: Editor | null };

/** One page: written in place, by several people at once. */
export function WikiPage({ id, comment }: { id: string; comment?: string }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const team = useTeamChoices(sb, ws.id);
  const [round, setRound] = useState(0);
  const [who, setWho] = useState<string[]>([]);
  const [saving, setSaving] = useState<Saving>("saved");
  const [state, setState] = useState<{ title: string; write: boolean } | null>(null);
  const [lost, setLost] = useState<Lost | null>(null);
  const [stuck, setStuck] = useState("");
  const [gone, setGone] = useState(false);
  const [side, setSide] = useState<Side | null>(comment ? "comments" : null);
  const [wide, setWide] = useState(340);
  const [linked, setLinked] = useState<string | null>(comment ?? null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<"share" | "move" | "history" | null>(null);
  const [asNow, setAsNow] = useState<Doc | null>(null);
  const [heads, setHeads] = useState<{ level: number; text: string }[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const hold = useRef<Hold | null>(null);
  const range = useRef<{ from: number; to: number } | null>(null);
  const meta = useLoad(async () => {
    const all = await loadPages(sb, ws.id);
    const p = all.find((x) => x.id === id);
    const project = p?.project_id ? ((await sb.from("projects").select("id, name, private, lead_id").eq("id", p.project_id).maybeSingle()).data as Around | null) : null;
    const shared = p ? (must(await sb.from("page_people").select("user_id").eq("page_id", p.root_id)) as { user_id: string }[]).map((x) => x.user_id) : [];
    // A page keeps its collection only at the top.
    const top = all.find((x) => x.id === p?.root_id) ?? p;
    const team = top?.collection_id ? (((await sb.from("page_collections").select("teams(id, name, lead_id, team_members(user_id))").eq("id", top.collection_id).maybeSingle()).data as unknown as { teams: { id: string; name: string; lead_id: string | null; team_members: { user_id: string }[] } | null } | null)?.teams ?? null) : null;
    // Owners and admins open what's a team's too.
    const admins = team ? (must(await sb.rpc("team", { p_ws: ws.id })) as { user_id: string | null; role: string }[]).flatMap((m) => (m.user_id && m.role !== "member" ? [m.user_id] : [])) : [];
    return { all, p, project, shared, group: team && { ...team, who: [...team.team_members.map((m) => m.user_id), ...admins] } };
  }, `page:${id}`);
  const text = useLoad(async () => { const { data, error } = await sb.rpc("page_since", { p_page: id }); if (error) throw new Error(error.message); return { ...(data as Since), round }; }, `page-text:${id}:${round}`);
  const talk = useLoad(() => allRows<PageComment>((a, b) => sb.from("page_comments").select("id, parent_id, author_id, doc, body, quote, settled_at, settled_by, created_at, edited_at").eq("page_id", id).order("created_at").order("id").range(a, b)), `page-talk:${id}`);
  const p = meta.data?.p, all = meta.data?.all.filter((x) => !hidden.has(x.id)) ?? [], root = all.find((x) => x.id === p?.root_id) ?? p;
  const around = useProjectPeople(meta.data?.project);
  const people = root?.private ? team.filter((m) => m.value === root.owner_id || meta.data!.shared.includes(m.value)) : meta.data?.project ? around.people : meta.data?.group ? team.filter((m) => meta.data!.group!.who.includes(m.value)) : team;
  const fav = useFavorites();
  const deeds = usePageDeeds(() => { meta.reload(); hold.current?.live.look(); });
  useRecent("page", p?.id);

  // What couldn't be saved after someone left a page, whichever page they're on by then.
  useEffect(() => {
    afterwards.lost = (doc) => void askConfirm("Your text couldn't be saved", { body: "The page changed after you left it, so what you wrote last didn't fit in anymore.", ok: "Copy my text" }).then(async (yes) => {
      if (!yes) return;
      try { await navigator.clipboard.writeText(await markdownOf(sb, [{ title: "", doc }], team)); notify("Your text is copied"); } catch (e) { notify(plainError(e, "Couldn't copy it")); afterwards.lost(doc); }
    });
  }, [sb, team]);

  // Text that isn't in yet: the browser asks before the window closes.
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => { const live = hold.current?.live; if (live?.unsent()) { void live.push(); e.preventDefault(); } };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, []);

  const place = meta.data?.project?.name ?? meta.data?.group?.name ?? "Wiki", back = meta.data?.group && !p?.private ? `/projects/teams/${meta.data.group.id}/pages` : p?.project_id ? `/projects/${p.project_id}/pages` : p?.template ? "/wiki/templates" : p?.private ? "/wiki/private" : "/wiki";
  if (gone || (meta.data && !p) || (text.error && /not found/i.test(text.error))) return <Page icon={<PageText size={14} />} title="Page" back={{ label: "Wiki", onClick: () => router.push("/wiki") }}><Empty figure="padlock" title="This page isn't available" action={<Button onClick={() => router.push("/wiki")}>Open the wiki</Button>}>It was deleted, or it isn&apos;t shared with you.</Empty></Page>;
  if (!p || !root || !text.data || text.data.round !== round) return <Page icon={<PageText size={14} />} title={p ? pageTitle(p) : "Page"} back={{ label: "Wiki", onClick: () => router.push("/wiki") }}>{meta.error || text.error ? <ErrorNote message={meta.error || text.error} /> : <Loading shape="record" />}</Page>;

  const write = (state?.write ?? text.data.write) && !stuck, title = state?.title ?? text.data.title;
  const manages = managesPage(p, root, session.user.id, ws.role !== "member", meta.data?.project?.lead_id ?? meta.data?.group?.lead_id);
  const kids = all.filter((x) => x.parent_id === id && !x.archived_at).sort(byPlace);
  const nowDoc = () => (hold.current?.editor?.getJSON() as Doc | undefined) ?? text.data!.doc ?? null;
  const starred = !!fav.has("page", id);
  const openTalk = (talk.data ?? []).filter((c) => !c.parent_id && !c.settled_at && !hidden.has(c.id));
  const again = () => { setStuck(""); setState(null); setHeads([]); setDraft(null); setRound((r) => r + 1); };
  const find = (at: string) => box.current?.querySelector(`[data-comment="${CSS.escape(at)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }) ?? null;
  const copyText = async (get: () => Promise<string>, done: string) => { try { await navigator.clipboard.writeText(await get()); notify(done); } catch (e) { notify(plainError(e, "Couldn't copy it")); } };
  const markdown = () => markdownOf(sb, [{ title, doc: nowDoc() }], team);
  async function save(ids: string[] | null) {
    try { giveFile(ids ? await markdownOf(sb, await docsOf(sb, ids), team) : await markdown(), fileNameOf(title), "text/markdown"); } catch (e) { notify(plainError(e, "Couldn't export the page")); }
  }
  /** Marks the words of a comment that was just added. Only the words: the comment is there already. */
  function mark(d: Draft) {
    const e = hold.current?.editor, at = range.current;
    setDraft(null);
    range.current = null;
    if (!e || !at || !write || at.from >= at.to) return;
    e.view.dispatch(e.state.tr.addMark(at.from, at.to, e.schema.marks.comment!.create({ id: d.id })).setMeta("addToHistory", false));
  }
  const below = inside(all, id).filter((x) => !x.archived_at);
  const panel = (s: Side) => setSide(side === s ? null : s);
  return (
    <Page
      icon={<PageText size={14} />}
      title={title.trim() || "Untitled"}
      flush
      crumbs={[{ label: place, onClick: () => router.push(back) }, ...above(all, p).map((x) => ({ label: pageTitle(x), onClick: () => router.push(`/wiki/${x.id}`) }))]}
      badge={<>{p.template ? <Badge>Template</Badge> : null}{p.archived_at ? <Badge>Archived</Badge> : null}{p.locked_at ? <Badge tone="yellow">Locked</Badge> : null}{root.private ? <span title="Private" className="text-faint"><Lock size={13} /><span className="sr-only">Private</span></span> : null}</>}
      actions={
        <>
          <span role="status" className="px-1 text-[12px] text-faint">{saving === "saving" ? "Saving…" : saving === "offline" ? "Not saved yet. Trying again…" : write ? "Saved" : ""}</span>
          <span className="flex -space-x-1.5" aria-label={who.length ? `Also here: ${who.map((u) => nameIn(team, u)).join(", ")}` : undefined}>{who.slice(0, 5).map((u) => <Face key={u} user={u} team={team} />)}{who.length > 5 ? <span className="pl-2.5 text-[12px] text-muted">+{who.length - 5}</span> : null}</span>
          <IconButton label={openTalk.length ? `Comments, ${openTalk.length} open` : "Comments"} aria-pressed={side === "comments"} onClick={() => panel("comments")}><span className="flex items-center gap-1"><MessageCircle size={16} />{openTalk.length ? <span className="text-[11px] tabular-nums">{openTalk.length}</span> : null}</span></IconButton>
          <IconButton label="Outline" aria-pressed={side === "outline"} onClick={() => panel("outline")}><ListTree size={16} /></IconButton>
          <Menu label="More actions" icon={<MoreHorizontal size={16} />} items={[
            { label: starred ? "Remove from favorites" : "Add to favorites", icon: <Star size={14} />, onClick: () => void fav.toggle("page", id).catch((e) => notify(plainError(e, "Couldn't save"))) },
            { label: "Version history", icon: <History size={14} />, onClick: () => { meta.reload(); setAsNow(nowDoc()); setOpen("history"); } },
            ...(manages && !p.archived_at ? [{ label: p.locked_at ? "Unlock" : "Lock", icon: p.locked_at ? <Unlock size={14} /> : <Lock size={14} />, onClick: () => void deeds.run(() => setPage(sb, id, { locked: !p.locked_at }), "Couldn't save", p.locked_at ? "Page unlocked" : "Page locked, so it can only be read") }] : []),
            ...(manages && !p.locked_at && !p.archived_at ? [{ label: "Move to", icon: <ArrowRight size={14} />, onClick: () => setOpen("move") }] : []),
            { label: "Make a copy", icon: <Copy size={14} />, onClick: () => void deeds.copy(p) },
            ...(p.template ? [] : [{ label: "Save as template", icon: <Templates size={14} />, onClick: () => void deeds.keep(p) }]),
            { label: "Copy as Markdown", icon: <Copy size={14} />, onClick: () => void copyText(markdown, "Page copied") },
            { label: "Download Markdown", icon: <Download size={14} />, onClick: () => void save(null) },
            ...(below.length > 1 ? [{ label: "Download with pages inside", icon: <Download size={14} />, onClick: () => void save(below.map((x) => x.id)) }] : []),
            { label: "Save as PDF", icon: <Printer size={14} />, onClick: () => window.print() },
            ...(manages ? [
              ...(p.template ? [] : [{ label: p.archived_at ? "Restore" : "Archive", icon: <Archive size={14} />, onClick: () => void deeds.archive(p, !p.archived_at) }]),
              { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => { deeds.remove(p, below.length - 1); router.push(p.parent_id ? `/wiki/${p.parent_id}` : back); } },
            ] : []),
          ]} />
          {p.template ? <Button onClick={() => void deeds.add({ p_from: id })}><Plus size={14} /> Use template</Button> : <Button variant="ghost" onClick={() => setOpen("share")}>{p.is_on ? <Globe size={14} /> : <Users size={14} />} Share</Button>}
        </>
      }
    >
      <RichPlaced value={{ files: "page_files" }}>
        <div className="flex h-full min-h-0">
          <div ref={box} className="page-text min-w-0 flex-1 overflow-y-auto" onClick={(e) => { const at = (e.target as HTMLElement).closest("[data-comment]")?.getAttribute("data-comment"); if (at && openTalk.some((c) => c.id === at)) { setLinked(at); setSide("comments"); } }}>
            {/* Only words with an open comment are marked. The rest of the marks stay in the text unseen. */}
            {openTalk.length ? <style>{`${openTalk.map((c) => `.page-text [data-comment="${c.id}"]`).join(",")}{background:color-mix(in srgb,#f5b301 26%,transparent);border-bottom:2px solid #d99a00;cursor:pointer}`}</style> : null}
            <div className="mx-auto w-full max-w-[780px] px-(--gutter) py-8 sm:px-10">
              {stuck || lost ? (
                <div role="alert" className="mb-5 rounded-lg border border-line bg-canvas p-3 text-[13px]">
                  <p>{stuck ? `${stuck}. What you wrote since isn't saved.` : lost!.why}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button onClick={() => void copyText(() => markdownOf(sb, [{ title, doc: stuck ? nowDoc() : lost!.doc }], team), "Your text is copied")}><Copy size={13} /> Copy my text</Button>
                    <Button variant="ghost" onClick={() => { setLost(null); if (stuck) again(); }}>{stuck ? "Load the saved page" : "Close"}</Button>
                  </div>
                </div>
              ) : null}
              {!write && !stuck && !lost ? <p className="mb-4 flex items-center gap-2 text-[13px] text-muted">{p.locked_at ? <Lock size={14} /> : <Eye size={14} />}{p.archived_at ? "This page is archived, so it can only be read." : p.locked_at ? "This page is locked, so it can only be read." : "You can read this page."}</p> : null}
              <Title key={`title:${round}`} id={id} title={title} write={write} onSaved={() => { meta.reload(); hold.current?.live.look(); }} onEnter={() => { const e = hold.current?.editor; if (!e) return; e.commands.setTextSelection(0); /* At once: the next letter belongs to the text. */ e.view.focus(); }} />
              <Words
                key={`words:${round}`}
                id={id}
                start={text.data}
                team={team}
                people={people}
                write={write}
                onHold={(h) => { hold.current = h; }}
                onDoc={(d) => setHeads(headingsOf(d))}
                onMap={(map) => { const r = range.current; if (r) range.current = { from: map(r.from, 1), to: map(r.to, -1) }; }}
                onComment={(at) => { if (!at.quote) return; range.current = { from: at.from, to: at.to }; setDraft({ id: crypto.randomUUID(), quote: at.quote }); setLinked(null); setSide("comments"); }}
                on={{
                  saving: setSaving,
                  who: setWho,
                  state: (s) => { setState((was) => (was && was.title === s.title && was.write === s.write ? was : { title: s.title, write: s.write })); if (state && s.write !== state.write) meta.reload(); },
                  again: (d, late) => { if (d) setLost({ why: late ? "Too much changed in this page while you were offline to put your text in. It's still here to copy." : "The page was put back to another version while you were writing. Your own text is still here to copy.", doc: d }); again(); },
                  gone: () => setGone(true),
                  talk: () => { talk.reload(); meta.reload(); },
                  refused: (why) => { setStuck(why.replace(/\.$/, "")); setSaving("saved"); },
                }}
              />
              {kids.length || (write && !p.template) ? (
                <section aria-label="Pages inside" className="mt-6 border-t border-line-light pt-4">
                  {kids.length ? <h2 className="mb-1 text-[13px] font-medium text-muted">Pages inside</h2> : null}
                  <ul>{kids.map((k) => <li key={k.id}><Link href={`/wiki/${k.id}`} className="-mx-2 flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-[13px] font-medium hover:bg-hover"><PageText size={14} className="shrink-0 text-faint" /><span className="min-w-0 wrap-anywhere">{pageTitle(k)}</span></Link></li>)}</ul>
                  {write && !p.template ? <Button variant="ghost" className="mt-2" onClick={() => void deeds.add({ p_parent: id })}><Plus size={14} /> New page inside</Button> : null}
                </section>
              ) : null}
            </div>
          </div>
          <Sheet open={!!side} onClose={() => { setSide(null); setLinked(null); }} label={side === "outline" ? "Outline" : "Comments"} title={side === "outline" ? "Outline" : "Comments"} resize={{ width: wide, min: 280, max: 560, onResize: setWide, reset: 340 }}>
            {side === "outline" ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-3 text-[13px]">
                {heads.length ? (
                  <nav aria-label="Headings">{heads.map((h, i) => <button key={i} type="button" onClick={() => box.current?.querySelectorAll(".rich-page > :is(h1, h2, h3)")[i]?.scrollIntoView({ block: "start", behavior: "smooth" })} style={{ paddingLeft: 8 + (h.level - 1) * 14 }} className="block w-full rounded-md py-1 pr-2 text-left wrap-anywhere hover:bg-hover">{h.text || "Untitled"}</button>)}</nav>
                ) : <p className="p-2 text-muted">Headings in the page appear here, so you can jump between them.</p>}
                <p className="mt-4 border-t border-line-light px-2 pt-3 text-[12px] text-muted">Edited {timeAgo(p.edited_at)} by {nameIn(team, p.edited_by)}<br />Owner: {nameIn(team, p.owner_id)}</p>
              </div>
            ) : <PageTalk page={id} manages={manages} comments={talk.data} error={talk.error} draft={draft} linked={linked} team={team} people={people} onSent={mark} onDrop={() => { setDraft(null); range.current = null; }} onFind={(at) => { if (!find(at)) setLinked(at); }} onChanged={() => { talk.reload(); hold.current?.live.look(); }} />}
          </Sheet>
        </div>
        <Printed>{() => <div className="mx-auto max-w-[720px]"><h1 className="mb-4 text-[28px] leading-tight font-semibold wrap-anywhere">{title.trim() || "Untitled"}</h1><RichPlaced value={{ files: "page_files" }}><RichView className="rich-page" doc={nowDoc()} team={team} /></RichPlaced></div>}</Printed>
      </RichPlaced>
      {open === "share" ? <SharePage p={p} root={root} place={meta.data?.project ? `Everyone in ${meta.data.project.name}` : meta.data?.group ? `Everyone in ${meta.data.group.name}` : "Everyone in the team"} manages={manages} onClose={() => setOpen(null)} onChanged={() => { meta.reload(); hold.current?.live.look(); }} /> : null}
      {open === "move" ? <MovePage p={p} onClose={() => setOpen(null)} onDone={() => { setOpen(null); meta.reload(); }} /> : null}
      {open === "history" ? <PageHistory page={id} now={{ doc: asNow, title, edited_by: p.edited_by }} team={team} write={write} onClose={() => setOpen(null)} onRestored={() => { hold.current?.live.look(); meta.reload(); again(); }} /> : null}
    </Page>
  );
}

const Face = ({ user, team }: { user: string; team: Mate[] }) => {
  const name = nameIn(team, user);
  return <span title={name} style={{ background: colorOf(user) }} className="flex size-6 items-center justify-center rounded-full text-[11px] font-medium text-white ring-2 ring-panel">{name.slice(0, 1).toUpperCase()}</span>;
};

// Titles that aren't in yet, by page. One that couldn't be sent is tried again until it's in, also after its page was left.
const unsent = new Map<string, string>(), sending = new Set<string>();
if (typeof window !== "undefined") window.addEventListener("beforeunload", (e) => { if (unsent.size) e.preventDefault(); });
async function sendTitle(sb: SupabaseClient, id: string, told: (how: "in" | "waits" | "refused", why?: unknown) => void): Promise<void> {
  if (sending.has(id)) return;
  sending.add(id);
  for (let title = unsent.get(id); title !== undefined; title = unsent.get(id)) {
    try {
      await setPage(sb, id, { title });
      // More was typed meanwhile, so that goes next.
      if (unsent.get(id) !== title) continue;
      unsent.delete(id);
      told("in");
    } catch (e) {
      if (!navigator.onLine || isHiccup(e instanceof Error ? e.message : String(e))) { told("waits"); await new Promise((r) => setTimeout(r, 4000)); continue; }
      unsent.delete(id);
      told("refused", e);
    }
  }
  sending.delete(id);
}
/** The title, saved a moment after the typing stops. */
function Title({ id, title, write, onSaved, onEnter }: { id: string; title: string; write: boolean; onSaved: () => void; onEnter: () => void }) {
  const { sb } = useApp();
  const [mine, setMine] = useState<string | null>(() => unsent.get(id) ?? null);
  const [waits, setWaits] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(onSaved);
  useLayoutEffect(() => { latest.current = onSaved; });
  const put = () => sendTitle(sb, id, (how, why) => {
    setWaits(how === "waits");
    if (how === "waits") return;
    if (how === "in") latest.current(); else notify(plainError(why, "Couldn't save the title"));
    // While someone is in it, what they typed stays.
    if (document.activeElement !== box.current) setMine(null);
  });
  const go = useRef(put);
  useLayoutEffect(() => { go.current = put; });
  // Someone who leaves right after typing keeps what they typed.
  useEffect(() => { if (unsent.has(id)) void go.current(); return () => { clearTimeout(timer.current); void go.current(); }; }, [id]);
  if (!write) return <h1 className="slab mb-4 text-[36px] leading-[1.1] wrap-anywhere">{title.trim() || "Untitled"}</h1>;
  return (
    <>
    <textarea
      ref={box}
      aria-label="Title"
      placeholder="Untitled"
      rows={1}
      maxLength={300}
      autoFocus={!title}
      value={mine ?? title}
      onChange={(e) => { const next = e.target.value.replace(/\n/g, " "); setMine(next); unsent.set(id, next); clearTimeout(timer.current); timer.current = setTimeout(() => void go.current(), 800); }}
      onBlur={() => { clearTimeout(timer.current); if (unsent.has(id)) void put(); else setMine(null); }}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } }}
      className="mb-4 block w-full resize-none bg-transparent slab text-[36px] leading-[1.1] text-ink outline-none field-sizing-content placeholder:text-light"
    />
    {waits ? <p role="status" className="-mt-3 mb-4 text-[12px] text-warning">The title isn&apos;t saved yet. It&apos;s saved once the connection is back.</p> : null}
    </>
  );
}

async function saveFile(sb: SupabaseClient, ws: string, page: string, f: File, picture: boolean) {
  if (!picture && f.size > FILE_MAX) throw new Error(`${f.name} is larger than 10 MB`);
  if (!f.size) throw new Error(`${f.name} is empty`);
  // The id is ours, so a second try after a lost answer can't add it twice.
  const id = crypto.randomUUID(), data = picture ? await smallJpeg(f) : await toBase64(f);
  const { error } = await withRetry(() => sb.from("page_files").upsert({ id, workspace_id: ws, page_id: page, name: f.name.slice(-200) || "File", data, picture }, { onConflict: "id", ignoreDuplicates: true }));
  if (error) throw new Error(plainError(error.message, `Couldn't add ${f.name}`));
  if (picture) keepPicture(id, data);
  return id;
}

type On = ConstructorParameters<typeof Live>[4];
/** The text itself, tied to everyone else's. A new round draws it from the start. */
function Words({ id, start, team, people, write, on, onHold, onDoc, onMap, onComment }: {
  id: string; start: Since; team: Mate[]; people: Mate[]; write: boolean; on: On;
  onHold: (h: Hold | null) => void; onDoc: (d: Doc) => void;
  /** The text moved: places in it that were kept move along. */
  onMap: (map: (at: number, side: number) => number) => void;
  onComment: (at: { from: number; to: number; quote: string }) => void;
}) {
  const { sb, ws } = useApp();
  const now = useRef({ team, on, onDoc, onMap, onHold });
  useLayoutEffect(() => { now.current = { team, on, onDoc, onMap, onHold }; });
  // eslint-disable-next-line react-hooks/refs -- only read when something happens, never while it draws
  const [live] = useState(() => new Live(id, start.epoch, start.version, {
    token: async () => (await sb.auth.getSession()).data.session?.access_token ?? null,
    since: async (epoch, version) => { const { data, error } = await withRetry(() => sb.rpc("page_since", { p_page: id, p_epoch: epoch, p_version: version })); if (error) throw new Error(error.message); return data as Since; },
    nameOf: (u) => nameIn(now.current.team, u),
  }, {
    saving: (s) => now.current.on.saving(s), who: (u) => now.current.on.who(u), state: (s) => now.current.on.state(s), again: (d, late) => now.current.on.again(d, late), gone: () => now.current.on.gone(), talk: () => now.current.on.talk(), refused: (w) => now.current.on.refused(w),
  }, start.write));
  const [editor, setEditor] = useState<Editor | null>(null);
  useEffect(() => () => now.current.onHold(null), []);
  useEffect(() => {
    now.current.onHold({ live, editor });
    if (!editor) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => { if (!editor.isDestroyed) now.current.onDoc(editor.getJSON() as Doc); };
    const moved = ({ transaction }: { transaction: { docChanged: boolean; mapping: { map: (at: number, side?: number) => number } } }) => {
      if (!transaction.docChanged) return;
      now.current.onMap((at, s) => transaction.mapping.map(at, s));
      clearTimeout(timer);
      timer = setTimeout(tell, 400);
    };
    tell();
    editor.on("transaction", moved);
    return () => { clearTimeout(timer); editor.off("transaction", moved); };
  }, [editor, live]);
  return (
    <RichEditor
      doc={start.doc ?? null}
      label="Page"
      placeholder="Write, or type / for headings, lists, callouts and more"
      people={people}
      readOnly={!write}
      live={live}
      onEditor={setEditor}
      onChange={() => {}}
      onComment={onComment}
      onPicture={(f) => saveFile(sb, ws.id, id, f, true)}
      onFile={(f) => saveFile(sb, ws.id, id, f, false)}
      className="rich-page"
    />
  );
}
