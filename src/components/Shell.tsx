"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card } from "./Card";
import { useDb, useSession } from "./Db";
import { DialogHost } from "./Dialogs";
import { Building, CalendarDays, CreditCard, FileIcon, Handshake, Home, LogOut, PanelLeft, Receipt, Settings, Users } from "./Icons";
import { Mark } from "./Mark";
import { Sheet } from "./Overlay";
import { Select } from "./Select";
import { AppCtx, Avatar, Button, ErrorNote, Field, IconButton, Input, Loading, useLoad, type Role, type Workspace } from "./ui";
import { UndoHost } from "./Undo";
import { nameFromEmail } from "@/lib/names";
import { plainError } from "@/lib/plainError";
import { clearScreens } from "@/lib/screenCache";

const KEY = "flexmatica:workspace";
/** Opens this workspace next time too. */
export const rememberWorkspace = (id: string) => localStorage.setItem(KEY, id);

const NAV = [
  { label: "CRM", items: [
  { href: "/clients", label: "Clients", icon: <Building size={16} /> },
  { href: "/people", label: "People", icon: <Users size={16} /> },
  { href: "/deals", label: "Deals", icon: <Handshake size={16} /> },
  { href: "/meetings", label: "Meetings", icon: <CalendarDays size={16} /> },
  ] },
  { label: "Billing", items: [{ href: "/quotes", label: "Quotes", icon: <FileIcon size={16} /> }, { href: "/invoices", label: "Invoices", icon: <Receipt size={16} /> }, { href: "/payments", label: "Payments", icon: <CreditCard size={16} /> }] },
];

function Side({ onGo }: { onGo?: () => void }) {
  const path = usePathname();
  const link = (href: string, label: string, icon: React.ReactNode) => {
    const on = path === href || path.startsWith(`${href}/`);
    return (
      <Link key={href} href={href} onClick={onGo} aria-current={on ? "page" : undefined} className={`flex min-h-8 items-center gap-2 rounded-md px-2.5 py-1 text-[13px] transition-colors duration-[var(--duration-fast)] hover:bg-hover ${on ? "bg-pressed font-medium text-ink" : "text-nav"}`}>
        {icon}
        {label}
      </Link>
    );
  };
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5">
      <span aria-hidden className="mx-2 h-px bg-line-strong" />
      <span className="h-1" />
      {link("/", "Home", <Home size={16} />)}
      {NAV.map((g) => (
        <div key={g.label} className="contents">
          <p className="label-mono mt-2 flex min-h-6 items-center px-2.5">{g.label}</p>
          {g.items.map((n) => link(n.href, n.label, n.icon))}
        </div>
      ))}
      <span className="flex-1" />
      {link("/settings", "Settings", <Settings size={16} />)}
    </nav>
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
  const mine = useLoad(async () => {
    if (!me) return null;
    const { data, error } = await sb.from("workspace_members").select("role, workspaces(id, name, currency, timezone, trial_ends_at)").eq("user_id", me).order("created_at");
    if (error) throw new Error(error.message);
    return (data as unknown as { role: Role; workspaces: Omit<Workspace, "role"> }[]).map((m) => ({ ...m.workspaces, role: m.role }));
  }, `workspaces:${me}`);
  useEffect(() => {
    if (session === null) router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [session, router, path]);

  if (!session) return null;
  if (mine.error && !mine.data) return <Card title="Connection problem"><Button onClick={mine.reload}>Try again</Button></Card>;
  if (!mine.data) return <main className="min-h-dvh bg-shell p-6"><Loading /></main>;
  const open = (id: string) => {
    // Nothing from one workspace may show in another.
    clearScreens();
    rememberWorkspace(id);
    setPicked(id);
  };
  const ws = mine.data.find((w) => w.id === picked) ?? mine.data[0];
  if (!ws) return <FirstWorkspace onMade={(id) => { open(id); mine.reload(); }} />;

  const top = (
    <div className="flex min-h-12 items-center gap-2 px-2 pb-2">
      <Mark />
      {mine.data.length > 1 ? <Select className="min-w-0 flex-1" ariaLabel="Workspace" value={ws.id} onChange={(id) => { open(id); router.push("/"); }} options={mine.data.map((w) => ({ value: w.id, label: w.name }))} /> : <span className="min-w-0 flex-1 font-medium wrap-anywhere">{ws.name}</span>}
    </div>
  );
  const email = session.user.email ?? "?";
  const foot = (
    <div className="mt-2 flex items-center gap-2 border-t border-line-strong px-2 pt-2.5">
      <Avatar label={email} size={24} />
      <span className="min-w-0 flex-1 font-medium wrap-anywhere" title={email}>
        {nameFromEmail(email)}
      </span>
      <IconButton label="Sign out" onClick={() => { clearScreens(); void sb.auth.signOut(); }}>
        <LogOut size={14} />
      </IconButton>
    </div>
  );
  return (
    <AppCtx value={{ sb, ws, session }}>
      <div className="flex h-dvh flex-col bg-shell md:flex-row md:p-3 md:pl-0">
        <aside className="hidden w-[232px] shrink-0 flex-col px-2 md:flex">
          {top}
          <Side />
          {foot}
        </aside>
        <div className="flex items-center gap-2 px-3 py-2 md:hidden">
          <IconButton label="Menu" onClick={() => setMenu(true)}>
            <PanelLeft size={16} />
          </IconButton>
          <span className="min-w-0 font-medium wrap-anywhere">{ws.name}</span>
        </div>
        <main key={ws.id} className="min-h-0 min-w-0 flex-1 overflow-hidden bg-panel md:rounded-lg md:shadow-card">
          {children}
        </main>
      </div>
      <Sheet open={menu} over onClose={() => setMenu(false)} side="left" label="Menu">
        <div className="flex h-full flex-col p-3">
          {top}
          <Side onGo={() => setMenu(false)} />
          {foot}
        </div>
      </Sheet>
      <DialogHost />
      <UndoHost />
    </AppCtx>
  );
}

function FirstWorkspace({ onMade }: { onMade: (id: string) => void }) {
  const sb = useDb();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function make(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    const { data, error: failed } = await sb.rpc("create_workspace", { p_name: name, p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't create it"));
    onMade(data as string);
  }
  return (
    <Card title="Agency details">
      <form onSubmit={make} className="space-y-4">
        <Field icon={<Building />} label="Agency name">
          <Input aria-label="Agency name" autoFocus required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {error ? <ErrorNote message={error} /> : null}
        <Button type="submit" busy={busy} className="w-full">
          Continue
        </Button>
      </form>
      <button type="button" className="text-muted hover:text-ink" onClick={() => void sb.auth.signOut()}>
        Sign out
      </button>
    </Card>
  );
}
