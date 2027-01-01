"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { MENU_ROW } from "../CellPicker";
import { Floating } from "../Floating";
import { Alarm, Archive, AtSign, Bell, Calendar, Check, Clock, MailOpen, Repeat, Settings, ShieldCheck, TrayIcon, Undo, Workflow } from "../Icons";
import { Avatar, Button, Empty, ErrorNote, IconButton, Loading, must, Page, Switch, TabNav, timeAgo, useApp, useLoad } from "../ui";
import { useTeamChoices } from "../FieldColumns";
import { notify } from "../Undo";
import { codeOf, noticeText, type NoticeKind } from "@/lib/projects";
import { pageTitle } from "@/lib/pages";
import { plainError, withRetry } from "@/lib/retry";
import { inboxChanged, TaskNews } from "./inboxBits";
import { day } from "./shared";
import { nameIn } from "./taskBits";
import { TaskSheet } from "./TaskSheet";

type Notice = {
  id: string; kind: NoticeKind; actor_id: string | null; data: Record<string, unknown>; count: number; created_at: string; read_at: string | null; archived_at: string | null; snoozed_until: string | null;
  /** One of the three: news is about a task, a project or a page. */
  tasks: { id: string; title: string; number: number | null; projects: { name: string; key: string } | null } | null;
  projects: { id: string; name: string } | null;
  pages: { id: string; title: string } | null;
};
type Tab = "all" | "mentions" | "snoozed" | "archived";
const STEP = 100;

const at = (days: number, hour: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d; };
const LATER = [
  { label: "In 3 hours", when: () => new Date(Date.now() + 3 * 3_600_000) },
  { label: "Tomorrow morning", when: () => at(1, 9) },
  { label: "In 3 days", when: () => at(3, 9) },
  { label: "Next week", when: () => at(7, 9) },
];

/** Everything that happened on the tasks someone has, follows or is named in. */
export function InboxScreen() {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const me = session.user.id;
  const team = useTeamChoices(sb, ws.id);
  const [tab, setTab] = useState<Tab>("all");
  const [fresh, setFresh] = useState(false);
  const [most, setMost] = useState(STEP);
  const [openId, setOpenId] = useState<string | null>(null);
  const [news, setNews] = useState(false);
  const view = `${tab}:${fresh}`;
  const key = `inbox:${ws.id}:${tab}:${fresh}:${most}`;
  const list = useLoad(async () => {
    const now = new Date().toISOString();
    let q = sb.from("notices").select("id, kind, actor_id, data, count, created_at, read_at, archived_at, snoozed_until, tasks(id, title, number, projects(name, key)), projects(id, name), pages(id, title)").eq("workspace_id", ws.id).eq("user_id", me);
    q = tab === "archived" ? q.not("archived_at", "is", null) : q.is("archived_at", null);
    if (tab === "snoozed") q = q.gt("snoozed_until", now);
    else if (tab !== "archived") q = q.or(`snoozed_until.is.null,snoozed_until.lte.${now}`);
    if (tab === "mentions") q = q.eq("kind", "mentioned");
    if (fresh) q = q.is("read_at", null);
    return { view, rows: must(await q.order("created_at", { ascending: false }).order("id").limit(most + 1)) as unknown as Notice[] };
  }, key, tab === "all" && !fresh && most === STEP ? `scr:${ws.id}:inbox` : undefined);
  async function put(ids: string[] | null, patch: Partial<Pick<Notice, "read_at" | "archived_at" | "snoozed_until">>, done?: string, undo?: Partial<Notice>) {
    list.set((now) => now && { ...now, rows: now.rows.map((n) => (!ids || ids.includes(n.id) ? { ...n, ...patch } : n)) });
    const { error } = await withRetry(() => {
      const q = sb.from("notices").update(patch).eq("workspace_id", ws.id).eq("user_id", me);
      if (ids) return q.in("id", ids);
      // All that this tab lists: what's snoozed elsewhere still comes back as new.
      const all = q.is("read_at", null).is("archived_at", null);
      const now = new Date().toISOString();
      if (tab === "snoozed") return all.gt("snoozed_until", now);
      const here = all.or(`snoozed_until.is.null,snoozed_until.lte.${now}`);
      return tab === "mentions" ? here.eq("kind", "mentioned") : here;
    });
    if (error) notify(plainError(error.message, "Couldn't save"));
    else if (done) notify(done, undo && ids ? { label: "Undo", run: () => void put(ids, undo) } : undefined);
    list.reload();
    inboxChanged();
  }
  // Another tab's rows don't stay while this one's load.
  const all = list.data?.view === view ? list.data.rows : null;
  const rows = all?.slice(0, most) ?? null;
  const pick = (v: Tab) => { setTab(v); setMost(STEP); };
  const say = (d: string) => day(d) ?? "soon";
  /** A teammate or an automation. The rest say it in their own words. */
  const who = (n: { actor_id: string | null; data: Record<string, unknown> }) => (typeof n.data.rule === "string" ? n.data.rule : n.actor_id ? nameIn(team, n.actor_id) : null);
  return (
    <Page
      icon={<TrayIcon size={14} />}
      title="Inbox"
      flush
      actions={
        <>
          <Button variant="ghost" disabled={tab === "archived" || !rows?.some((n) => !n.read_at)} onClick={() => void put(null, { read_at: new Date().toISOString() }, "Marked all as read")}><Check size={14} /> Mark all as read</Button>
          <Button variant="ghost" onClick={() => setNews(true)}><Settings size={14} /> Notifications</Button>
        </>
      }
      tabs={<TabNav look="line" label="Inbox" value={tab} onChange={pick} tabs={[{ value: "all", label: "All", icon: <TrayIcon /> }, { value: "mentions", label: "Mentions", icon: <AtSign /> }, { value: "snoozed", label: "Snoozed", icon: <Alarm /> }, { value: "archived", label: "Archived", icon: <Archive /> }]} />}
      toolbar={<label className="flex items-center gap-2 px-2 text-[13px]"><Switch label="Unread only" on={fresh} onChange={setFresh} /> Unread only</label>}
    >
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!rows ? (list.error ? null : <Loading shape="table" />) : !rows.length ? (
        <Empty figure="format" title={fresh ? "Nothing unread" : tab === "mentions" ? "No mentions" : tab === "snoozed" ? "Nothing snoozed" : tab === "archived" ? "Nothing archived" : "You're all caught up"}>{tab === "all" && !fresh ? "News about tasks you have, follow or are mentioned in appears here, and so do comments on your pages and updates on projects you follow." : undefined}</Empty>
      ) : (
        <>
          <ul className="divide-y divide-line-light" aria-label="Notifications">
            {rows.map((n) => (
              <li key={n.id} className={`flex items-start gap-3 px-(--gutter) py-2.5 hover:bg-hover ${n.read_at ? "" : "bg-signal-pale"}`}>
                <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center">{n.kind === "due" ? <Calendar size={16} className="text-warning" /> : n.kind === "approval" ? <ShieldCheck size={16} className="text-signal" /> : n.kind === "request" ? <TrayIcon size={16} className="text-signal" /> : typeof n.data.rule === "string" ? <Workflow size={16} className="text-faint" /> : typeof n.data.by === "string" ? <Avatar label={n.data.by} size={22} /> : !n.actor_id ? <Repeat size={16} className="text-faint" /> : <Avatar label={nameIn(team, n.actor_id)} size={22} />}</span>
                <button type="button" onClick={() => { if (n.tasks) setOpenId(n.tasks.id); else if (n.pages) router.push(`/wiki/${n.pages.id}${typeof n.data.comment === "string" ? `?comment=${n.data.comment}` : ""}`); else if (n.projects) router.push(`/projects/${n.projects.id}/${n.kind === "request" ? "requests" : n.kind === "repeat" ? "tasks?settings" : "overview"}`); if (!n.read_at) void put([n.id], { read_at: new Date().toISOString() }); }} className="min-w-0 flex-1 text-left text-[13px]">
                  <span className="block wrap-anywhere">
                    {n.read_at ? null : <span className="sr-only">Unread. </span>}
                    {who(n) ? <span className="font-medium">{who(n)} </span> : null}
                    <span className={who(n) ? "text-muted" : "font-medium"}>{who(n) ? noticeText(n.kind, n.data, n.count, say) : noticeText(n.kind, n.data, n.count, say).replace(/^./, (c) => c.toUpperCase())}</span>
                  </span>
                  <span className={`block wrap-anywhere ${n.read_at ? "" : "font-medium"}`}>{n.tasks && codeOf(n.tasks) ? <span className="mr-2 text-faint tabular-nums">{codeOf(n.tasks)}</span> : null}{n.tasks?.title ?? n.projects?.name ?? (n.pages ? pageTitle(n.pages) : null)}</span>
                  {typeof n.data.text === "string" && n.data.text ? <span className="mt-0.5 line-clamp-2 block text-[12px] text-muted wrap-anywhere">{n.data.text}</span> : null}
                  <span className="mt-0.5 block text-[12px] text-faint">{timeAgo(n.created_at)}{tab === "snoozed" && n.snoozed_until ? `, back ${new Date(n.snoozed_until).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", day: "numeric", month: "short" })}` : ""}</span>
                </button>
                <span className="flex shrink-0">
                  <IconButton label={n.read_at ? "Mark as unread" : "Mark as read"} className="size-7" onClick={() => void put([n.id], { read_at: n.read_at ? null : new Date().toISOString() })}>{n.read_at ? <Bell size={14} /> : <MailOpen size={14} />}</IconButton>
                  {tab === "snoozed" ? <IconButton label="Bring back now" className="size-7" onClick={() => void put([n.id], { snoozed_until: null }, "Back in your Inbox")}><Undo size={14} /></IconButton> : tab === "archived" ? null : <Snooze onPick={(when, label) => void put([n.id], { snoozed_until: when.toISOString() }, `Snoozed: ${label.toLowerCase()}`, { snoozed_until: null })} />}
                  {tab === "archived" ? <IconButton label="Move to Inbox" align="end" className="size-7" onClick={() => void put([n.id], { archived_at: null }, "Back in your Inbox")}><Undo size={14} /></IconButton> : <IconButton label="Archive" align="end" className="size-7" onClick={() => void put([n.id], { archived_at: new Date().toISOString(), read_at: n.read_at ?? new Date().toISOString() }, "Archived", { archived_at: null, read_at: n.read_at })}><Archive size={14} /></IconButton>}
                </span>
              </li>
            ))}
          </ul>
          {all!.length > most ? <div className="flex justify-center p-4"><Button variant="ghost" onClick={() => setMost(most + STEP)}>Show older</Button></div> : null}
        </>
      )}
      {openId ? <TaskSheet key={openId} id={openId} onOpen={setOpenId} onClose={() => setOpenId(null)} onChanged={list.reload} /> : null}
      {news ? <TaskNews onClose={() => setNews(false)} /> : null}
    </Page>
  );
}

function Snooze({ onPick }: { onPick: (when: Date, label: string) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <span ref={ref}>
      <IconButton label="Snooze" className="size-7" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Clock size={14} /></IconButton>
      {open ? (
        <Floating anchor={ref} placement="bottom-end" onClose={() => setOpen(false)} role="menu" aria-label="Snooze" className="w-48 rounded-lg bg-panel p-1 shadow-pop">
          {LATER.map((l) => <button key={l.label} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(l.when(), l.label); }} className={`${MENU_ROW} hover:bg-hover focus-visible:bg-hover`}>{l.label}</button>)}
        </Floating>
      ) : null}
    </span>
  );
}
