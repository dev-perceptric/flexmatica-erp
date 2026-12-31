"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fmtDate } from "@/lib/format";
import { nameFromEmail } from "@/lib/names";
import { plainError } from "@/lib/plainError";
import { Card } from "../Card";
import { useDb, useSession } from "../Db";
import { askConfirm } from "../Dialogs";
import { Building, Calendar, ExternalLink, PageText, Globe, Lock, MessageCircle, Receipt, Trash, User, Users } from "../Icons";
import type { TeamRow } from "../Records";
import { Select } from "../Select";
import { Button, CopyButton, ErrorNote, Field, IconButton, inputClass, Loading, must, Property, Section, useApp, useLoad } from "../ui";
import { notify } from "../Undo";

const NAME: Record<string, string> = { chatgpt: "ChatGPT", claude: "Claude" };

/** The question before an assistant can read an agency: which one, and yes or no. */
export function ConnectScreen({ name, request, no }: { name: string; request: Record<string, string>; no: string }) {
  const sb = useDb();
  const router = useRouter();
  const session = useSession();
  const me = session?.user.id;
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (session === null) router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [session, router]);
  const mine = useLoad(async () => {
    if (!me) return null;
    const rows = must(await sb.from("workspace_members").select("workspaces(id, name)").eq("user_id", me).order("created_at")) as unknown as { workspaces: { id: string; name: string } }[];
    return rows.map((r) => r.workspaces);
  }, `connect:${me}`);
  if (!session) return null;
  const ws = mine.data?.find((w) => w.id === picked) ?? mine.data?.[0];
  async function allow() {
    if (busy || !ws) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/connect", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session!.access_token}` }, body: JSON.stringify({ ws: ws.id, request }) });
      const { url, error: failed } = (await res.json()) as { url?: string; error?: string };
      if (url) return window.location.assign(url);
      setError(failed ?? "Couldn't connect. Please try again.");
    } catch {
      setError("Couldn't connect. Please try again.");
    }
    setBusy(false);
  }
  return (
    <Card title={`${name} access`}>
      {mine.error ? <ErrorNote message={mine.error} /> : !mine.data ? <Loading /> : !ws ? <p className="text-muted">No agency on this account.</p> : (
        <>
          <Field icon={<Building />} label="Agency">
            {mine.data.length > 1 ? <Select className={inputClass} ariaLabel="Agency" value={ws.id} onChange={setPicked} options={mine.data.map((w) => ({ value: w.id, label: w.name }))} /> : <p className="font-medium wrap-anywhere">{ws.name}</p>}
          </Field>
          <section aria-label="Read access" className="space-y-2">
            <h2 className="font-medium">Read access</h2>
            <ul className="space-y-1.5 text-muted [&_li]:flex [&_li]:items-center [&_li]:gap-2 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-faint">
              <li><Users /> Clients, contacts, notes and tasks</li>
              <li><PageText /> Quotes and prices</li>
              <li><Receipt /> Invoices and payments</li>
              <li><Calendar /> Meetings of the team</li>
            </ul>
            <p className="flex items-center gap-2 text-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-faint"><Lock /> No changes, no card details</p>
          </section>
          {error ? <ErrorNote message={error} /> : null}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => window.location.assign(no)}>Cancel</Button>
            <Button busy={busy} onClick={() => void allow()}>Allow</Button>
          </div>
        </>
      )}
      <p className="wrap-anywhere text-[12px] text-faint">Signed in as {session.user.email}</p>
    </Card>
  );
}

/** Where each one takes a new address. */
const ADD = [["ChatGPT plugins", "https://chatgpt.com/plugins"], ["Claude connectors", "https://claude.ai/settings/connectors"]] as const;

type Row = { id: string; client: string; user_id: string; created_at: string; used_at: string };

/** Settings: the address to give ChatGPT or Claude, and who has connected it. */
export function ConnectedAssistants() {
  const { sb, ws, session } = useApp();
  const rows = useLoad(async () => {
    const [made, team] = await Promise.all([sb.from("connections").select("id, client, user_id, created_at, used_at").eq("workspace_id", ws.id).not("used_at", "is", null).order("created_at"), sb.rpc("team", { p_ws: ws.id })]);
    const people = new Map((must(team) as TeamRow[]).map((m) => [m.user_id, m.email]));
    return (must(made) as Row[]).map((r) => ({ ...r, email: people.get(r.user_id) ?? "" }));
  }, `${ws.id}:connections`);
  const address = `${window.location.origin}/mcp`;
  async function end(r: Row & { email: string }) {
    if (!(await askConfirm(`Disconnect ${NAME[r.client]} for ${r.email}?`, { ok: "Disconnect", danger: true }))) return;
    const { error } = await sb.from("connections").delete().eq("id", r.id);
    if (error) notify(plainError(error.message, "Couldn't disconnect"));
    rows.reload();
  }
  return (
    <Section icon={<MessageCircle />} label="ChatGPT and Claude" count={rows.data?.length} actions={ADD.map(([name, url]) => <Button key={name} variant="plain" onClick={() => window.open(url, "_blank", "noopener")}><ExternalLink size={14} /> {name}</Button>)}>
      <div className="mt-1 space-y-0.5">
        <Property icon={<Globe />} label="Server address">
          <span className="flex items-center gap-1 pl-2">
            <span className="min-w-0 wrap-anywhere">{address}</span>
            <CopyButton text={address} label="Copy address" />
          </span>
        </Property>
        <Property icon={<Lock />} label="Access">
          <span className="px-2 py-1.5">Read only</span>
        </Property>
        {rows.data?.map((r) => (
          <Property key={r.id} icon={<User />} label={r.user_id === session.user.id ? "You" : nameFromEmail(r.email)}>
            <span className="flex items-center gap-2 pl-2">
              <span className="min-w-0 flex-1">{NAME[r.client]}, connected {fmtDate(r.created_at)}, last used {fmtDate(r.used_at)}</span>
              <IconButton label={`Disconnect ${NAME[r.client]} for ${r.email}`} align="end" onClick={() => void end(r)}><Trash size={14} /></IconButton>
            </span>
          </Property>
        ))}
      </div>
      {rows.error ? <ErrorNote message={rows.error} /> : null}
    </Section>
  );
}
