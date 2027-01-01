"use client";

import { PlanLine } from "./PlanBits";
import type { PlanNow } from "@/lib/plan";
import Link from "next/link";
import { TimerPill } from "./screens/timeBits";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "./Card";
import { useUnread } from "./screens/inboxBits";
import { Setup } from "./screens/Setup";
import { useDb, useSession } from "./Db";
import { DialogHost } from "./Dialogs";
import { Book, Building, ChartColumn, CalendarDays, CheckSquare, CreditCard, FileIcon, FormIcon, Handshake, Home, Kanban, LogOut, PanelLeft, Presentation, Receipt, ScrollText, SearchIcon, Sparkles, Settings, StickyNote, TrayIcon, Users, ShieldCheck } from "./Icons";
import { Favorites } from "./Favorites";
import { Mark } from "./Mark";
import { Notes } from "./Notes";
import { AskAI, openAsk, useAskReady } from "./AskAI";
import { MOD, openNotes, openSearch, Reach } from "./Reach";
import { Sheet } from "./Overlay";
import { Select } from "./Select";
import { AppCtx, Avatar, Button, Empty, IconButton, Kbd, Loading, Page, useApp, useLoad, type Role, type Workspace } from "./ui";
import { notify, UndoHost } from "./Undo";
import { nameFromEmail } from "@/lib/names";
import { setupForms } from "@/lib/forms/setup";
import { areaOf, may, type Area, type Can } from "@/lib/roles";
import { clearScreens } from "@/lib/screenCache";

const KEY = "flexmatica:workspace";
/** Opens this workspace next time too. */
export const rememberWorkspace = (id: string) => localStorage.setItem(KEY, id);

type Mine = Omit<Workspace, "role" | "can"> & { role: Role; can: Can | null };
/** What someone may do in an agency, as one text to compare. */
const access = (w: Mine) => JSON.stringify([w.id, w.role, w.can]);

const NAV: { label: string; area: Area | null; items: { href: string; label: string; icon: React.ReactNode }[] }[] = [
  { label: "CRM", area: "clients", items: [
  { href: "/clients", label: "Clients", icon: <Building size={16} /> },
  { href: "/people", label: "People", icon: <Users size={16} /> },
  { href: "/deals", label: "Deals", icon: <Handshake size={16} /> },
  { href: "/meetings", label: "Meetings", icon: <CalendarDays size={16} /> },
  { href: "/forms", label: "Forms", icon: <FormIcon size={16} /> },
  ] },
  { label: "Sales", area: "sales", items: [{ href: "/quotes", label: "Quotes", icon: <FileIcon size={16} /> }, { href: "/proposals", label: "Proposals", icon: <Presentation size={16} /> }, { href: "/contracts", label: "Contracts", icon: <ScrollText size={16} /> }] },
  { label: "Billing", area: "billing", items: [{ href: "/invoices", label: "Invoices", icon: <Receipt size={16} /> }, { href: "/payments", label: "Payments", icon: <CreditCard size={16} /> }] },
  { label: "Work", area: null, items: [{ href: "/projects", label: "Projects", icon: <Kanban size={16} /> }, { href: "/wiki", label: "Wiki", icon: <Book size={16} /> }] },
];

function Side({ unread, onGo }: { unread: number; onGo?: () => void }) {
  const path = usePathname();
  const ask = useAskReady();
  const can = useApp().ws.can;
  const report = ["/reports", "/reports/quotes", "/reports/tasks", "/reports/dashboards"].find((p) => { const a = areaOf(p); return !a || may(can, a); })!;
  const link = (href: string, label: string, icon: React.ReactNode) => {
    const on = path === href || path.startsWith(`${href}/`) || (label === "Reports" && path.startsWith("/reports"));
    return (
      <Link key={href} href={href} onClick={onGo} aria-current={on ? "page" : undefined} className={`relative flex min-h-8 items-center gap-2 px-2.5 py-1 text-[13px] transition-colors duration-[var(--duration-fast)] before:absolute before:inset-y-0 before:left-0 before:w-[3px] ${on ? "bg-pressed font-medium text-ink before:bg-signal" : "text-nav hover:bg-hover"}`}>
        {icon}
        {label}
        {href === "/inbox" && unread ? <span className="ml-auto rounded-xs bg-signal px-1.5 text-[11px] leading-[18px] font-medium text-white tabular-nums" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span> : null}
      </Link>
    );
  };
  return (
    <>
    <nav aria-label="Main" className="-mx-1 flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-1 py-0.5 [&>*]:shrink-0">
      <span aria-hidden className="mx-2 mb-1 h-px bg-line" />
      <button type="button" onClick={() => { onGo?.(); openSearch(); }} className="flex min-h-8 items-center gap-2 rounded-md px-2.5 py-1 text-left text-[13px] text-nav transition-colors duration-[var(--duration-fast)] hover:bg-hover">
        <SearchIcon size={16} />
        Search
        <span className="ml-auto flex gap-1"><Kbd>{MOD}</Kbd><Kbd>K</Kbd></span>
      </button>
      {ask ? (
        <button type="button" onClick={() => { onGo?.(); openAsk(); }} className="flex min-h-8 items-center gap-2 rounded-md px-2.5 py-1 text-left text-[13px] text-nav transition-colors duration-[var(--duration-fast)] hover:bg-hover">
          <Sparkles size={16} />
          Ask AI
        </button>
      ) : null}
      {link("/", "Home", <Home size={16} />)}
      {link("/inbox", "Inbox", <TrayIcon size={16} />)}
      {link("/tasks", "My tasks", <CheckSquare size={16} />)}
      {link(report, "Reports", <ChartColumn size={16} />)}
      <Favorites onGo={onGo} />
      {NAV.filter((g) => !g.area || may(can, g.area)).map((g) => (
        <div key={g.label} className="contents">
          <p className="label-mono mt-2 flex min-h-6 items-center px-2.5">{g.label}</p>
          {g.items.filter((n) => { const a = areaOf(n.href); return !a || may(can, a); }).map((n) => link(n.href, n.label, n.icon))}
        </div>
      ))}
    </nav>
    {/* Always in sight, however long the list above gets. */}
    <div className="pt-1">{link("/settings", "Settings", <Settings size={16} />)}</div>
    </>
  );
}

/** The signed-in app: the sidebar, the page as one raised panel, and who is here for every screen. */
export function Shell({ children }: { children: React.ReactNode }) {
  const sb = useDb();
  const router = useRouter();
  const path = usePathname();
  const session = useSession();
  const [picked, setPicked] = useState(() => localStorage.getItem(KEY));
  const [menu, setMenu] = useState(false);
  const me = session?.user.id;
  // What this tab last knew, and the agency it lost. Someone can be taken off the team, or get another role, while a tab is open.
  // The database then answers with empty lists, which look as if everything was deleted.
  const known = useRef<{ me: string; list: Mine[] } | null>(null), here = useRef<string | undefined>(undefined);
  const [lost, setLost] = useState<string | null>(null);
  const mine = useLoad(async () => {
    if (!me) return null;
    const { data, error } = await sb.from("workspace_members").select("role, roles(can), workspaces(id, name, currency, timezone, country, trial_ends_at, setup, profile, forms_ready, pay_bank, pay_card, above)").eq("user_id", me).order("created_at");
    if (error) throw new Error(error.message);
    const list = (data as unknown as { role: Role; roles: { can: Can } | null; workspaces: Omit<Workspace, "role" | "can"> }[]).map((m): Mine => ({ ...m.workspaces, role: m.role, can: m.roles?.can ?? null }));
    const had = known.current?.me === me ? known.current.list : null;
    // The same answer stays the same object, so looking again draws nothing again.
    if (had && JSON.stringify(had) === JSON.stringify(list)) return had;
    known.current = { me, list };
    const on = had?.find((w) => w.id === here.current), still = on && list.find((w) => w.id === on.id);
    if (on && !still) { clearScreens(); setLost(on.name); }
    else if (on && still && access(on) !== access(still)) { clearScreens(); notify(`Your access to ${still.name} changed`); }
    return list;
  }, `workspaces:${me}`);
  useEffect(() => {
    if (session === null) router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [session, router, path]);
  // The two forms every agency starts with are there from the first day, so a first payment can send the questionnaire.
  const now = mine.data?.find((w) => w.id === picked) ?? mine.data?.[0];
  const unread = useUnread(now?.id, me);
  const plan = useLoad(async () => (now ? ((await sb.rpc("plan_now", { p_ws: now.id })).data as PlanNow | null) : null), `plan:${now?.id}`);
  useEffect(() => { here.current = now?.id; }, [now?.id]);
  // Looked at again on every screen, when the tab comes back to the front, and once a minute.
  const look = mine.reload, lookPlan = plan.reload;
  const again = useCallback(() => { if (document.visibilityState === "visible") look(); }, [look]);
  const at = useRef(path);
  useEffect(() => { if (at.current !== path) { at.current = path; again(); } }, [path, again]);
  useEffect(() => {
    const back = () => { again(); if (document.visibilityState === "visible") lookPlan(); };
    const clock = setInterval(again, 60_000);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => { clearInterval(clock); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [again, lookPlan]);
  const fresh = now && !now.setup && now.forms_ready === false ? now : null;
  useEffect(() => {
    if (fresh) void setupForms(sb, fresh).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, fresh?.id]);

  // Someone who is only a guest somewhere has no agency to set up.
  const none = !!mine.data && !mine.data.length;
  const guest = useLoad(async () => (none ? ((await sb.rpc("guest_projects")).data as unknown[] | null)?.length ?? 0 : null), `guest:${me}:${none}`);
  const away = none && !!guest.data && !new URLSearchParams(window.location.search).has("start");
  useEffect(() => { if (away) router.replace("/shared"); }, [away, router]);

  if (!session) return null;
  if (mine.error && !mine.data) return <Card title="Connection problem"><Button onClick={mine.reload}>Try again</Button></Card>;
  if (!mine.data || (none && (guest.data == null || away)) ) return <main className="min-h-dvh bg-shell p-6"><Loading /></main>;
  if (lost)
    return (
      <Card title={`You're no longer in ${lost}`}>
        <p className="text-muted">You&apos;re not on its team anymore, so its clients and work don&apos;t show here. Nothing was deleted. If this is a mistake, please ask an owner to invite you again.</p>
        <Button onClick={() => { setLost(null); localStorage.removeItem(KEY); setPicked(null); router.replace("/"); }} className="w-full">{mine.data?.length ? "Open my other agency" : "Continue"}</Button>
        <button type="button" className="text-[13px] text-muted hover:text-ink" onClick={() => { clearScreens(); void sb.auth.signOut(); }}>Sign out</button>
      </Card>
    );
  const open = (id: string) => {
    // Nothing from one workspace may show in another.
    clearScreens();
    rememberWorkspace(id);
    setPicked(id);
  };
  const ws = mine.data.find((w) => w.id === picked) ?? mine.data[0];
  // A new agency, or an owner whose setup guide is still open.
  if (!ws || (ws.setup && ws.role === "owner")) return <Setup key={ws?.id ?? "new"} ws={ws ?? null} session={session} onDone={(id, home) => { open(id); if (home) router.replace("/"); mine.reload(); }} />;

  const area = areaOf(path), shut = !!area && !may(ws.can, area);
  const top = (
    <div className="flex min-h-12 items-center gap-2.5 px-2 pb-1">
      <Mark size={24} />
      {mine.data.length > 1 ? <Select className="min-w-0 flex-1" ariaLabel="Workspace" value={ws.id} onChange={(id) => { open(id); router.push("/"); }} options={mine.data.map((w) => ({ value: w.id, label: w.name }))} /> : <span className="min-w-0 flex-1 font-medium wrap-anywhere">{ws.name}</span>}
    </div>
  );
  const email = session.user.email ?? "?";
  const foot = (
    <>
    <TimerPill />
    <div className="mt-1 flex items-center gap-2 border-t border-line px-2 pt-2">
      <Avatar label={email} size={24} />
      <span className="min-w-0 flex-1 font-medium wrap-anywhere" title={email}>
        {nameFromEmail(email)}
      </span>
      <IconButton label="Notes" onClick={() => { setMenu(false); openNotes(); }}>
        <StickyNote size={14} />
      </IconButton>
      <IconButton label="Sign out" onClick={() => { clearScreens(); void sb.auth.signOut(); }}>
        <LogOut size={14} />
      </IconButton>
    </div>
    </>
  );
  return (
    <AppCtx value={{ sb, ws, session, plan: plan.data && plan.data.state !== "off" ? plan.data : null, planAgain: plan.reload }}>
      <div className="flex h-dvh flex-col bg-shell md:flex-row">
        <aside className="hidden w-[232px] shrink-0 flex-col border-r border-line px-2 py-2 md:flex">
          {top}
          <Side unread={unread} />
          {foot}
        </aside>
        <div className="flex items-center gap-2 px-3 py-2 md:hidden">
          <IconButton label="Menu" onClick={() => setMenu(true)}>
            <PanelLeft size={16} />
          </IconButton>
          <span className="min-w-0 flex-1 font-medium wrap-anywhere">{ws.name}</span>
          <TimerPill narrow />
          <IconButton label="Search" align="end" onClick={openSearch}>
            <SearchIcon size={16} />
          </IconButton>
        </div>
        <main key={access(ws)} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-panel max-md:border-t max-md:border-line">
          <PlanLine />
          <div className="min-h-0 flex-1">
          {shut ? <Page icon={<ShieldCheck size={14} />} title="No access"><Empty figure="query" title="Your role doesn't include this" action={<Button onClick={() => router.push("/")}>Go to Home</Button>} /></Page> : children}
          </div>
        </main>
      </div>
      <Sheet open={menu} over onClose={() => setMenu(false)} side="left" label="Menu">
        <div className="flex h-full flex-col p-3">
          {top}
          <Side unread={unread} onGo={() => setMenu(false)} />
          {foot}
        </div>
      </Sheet>
      <Notes key={ws.id} />
      <AskAI key={`ask:${ws.id}`} />
      <Reach />
      <DialogHost />
      <UndoHost />
    </AppCtx>
  );
}
