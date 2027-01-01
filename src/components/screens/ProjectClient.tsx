"use client";

import { PlanNeeded, usePlanHas } from "../PlanBits";
import { useState } from "react";
import { useMail, useRequestsDomain } from "../Db";
import { askConfirm } from "../Dialogs";
import { ExternalLink, LinkIcon, Mail, Plus, Refresh, Trash } from "../Icons";
import { FieldGroup } from "../RecordBits";
import { Select } from "../Select";
import { Avatar, Button, ErrorNote, IconButton, Input, Loading, must, Switch, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { plainError } from "@/lib/retry";
import type { Project } from "./projectBits";
import { copyLink } from "./quoteBits";

type Share = { token: string; is_on: boolean; comments: boolean; mail_key: string | null };
type Guest = { id: string; email: string; role: "commenter" | "guest"; user_id: string | null };
const ROLES: { value: Guest["role"]; label: string; hint: string }[] = [{ value: "commenter", label: "Commenter", hint: "Sees shared tasks and comments" }, { value: "guest", label: "Guest", hint: "Only their own requests" }];

/** Who outside the agency can see the project, and how requests come in. For its lead, owners and admins. */
export function ClientAccess({ project: p, onChanged }: { project: Project; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const mailed = useMail();
  const domain = useRequestsDomain();
  const rec = useLoad(async () => {
    const [share, guests, forms] = await Promise.all([
      sb.from("project_shares").select("token, is_on, comments, mail_key").eq("project_id", p.id).maybeSingle(),
      sb.from("project_guests").select("id, email, role, user_id").eq("project_id", p.id).order("created_at"),
      sb.from("forms").select("id, name").eq("project_id", p.id).order("name"),
    ]);
    if (share.error) throw new Error(share.error.message);
    return { share: share.data as Share | null, guests: must(guests) as Guest[], forms: must(forms) as { id: string; name: string }[] };
  }, `project-client:${p.id}`);
  const has = usePlanHas("clients");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Guest["role"]>("commenter");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const asks = p.parts.includes("requests");
  const s = rec.data?.share;
  const link = s ? `${window.location.origin}/c/${s.token}` : "";
  const run = async (fn: string, args: object) => {
    const { data, error: e } = await sb.rpc(fn, args);
    if (e) { notify(plainError(e.message, "Couldn't save")); return null; }
    rec.reload();
    onChanged();
    return { data };
  };
  const set = (d: object) => run("project_share_set", { p_project: p.id, d });
  async function renew() {
    if (await askConfirm("Replace the link?", { body: "The old link stops working at once, so the client needs the new one.", ok: "Replace link" })) { if (await set({ renew: true })) notify("The old link no longer works"); }
  }
  async function mail(on: boolean) {
    if (!on && !(await askConfirm("Turn off requests by email?", { body: "Emails to this address are lost from now on. Turning it on again makes a new address.", ok: "Turn off" }))) return;
    await set({ mail: on ? "new" : "off" });
  }
  async function invite() {
    if (busy) return;
    if (!email.trim()) return setError("Email required");
    setBusy(true);
    setError("");
    const { data, error: e } = await sb.rpc("guest_invite", { p_project: p.id, p_email: email, p_role: role });
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't invite them"));
    setEmail("");
    rec.reload();
    onChanged();
    const at = `${window.location.origin}/guest/${data as string}`;
    if (data === null) notify("They already have access");
    else if (!data) notify("They already got an email today, and its link works");
    else if (mailed) notify("Invitation sent", { label: "Copy link", run: () => void copyLink(at) });
    else void copyLink(at, "Invitation link copied");
  }
  const toggle = (label: string, sub: string, on: boolean, change: (on: boolean) => void) => (
    <div className="flex items-start gap-3">
      <Switch label={label} on={on} onChange={change} />
      <span className="min-w-0 text-[13px]"><span className="block font-medium">{label}</span><span className="block text-[12px] text-muted">{sub}</span></span>
    </div>
  );
  return (
    <FieldGroup id="project:client" title="Client access" count={rec.data?.guests.length || undefined}>
      {rec.error ? <ErrorNote message={rec.error} /> : !rec.data ? <Loading /> : (
        <div className="space-y-4 px-2 py-1">
          {has ? null : <PlanNeeded part="clients">A client page shows a client how their project is going.</PlanNeeded>}
          <div className="space-y-3">
            {toggle("Client page", "A private link with the progress and the tasks marked Visible to client", !!s?.is_on, (on) => void set({ on }))}
            {s?.is_on ? (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" onClick={() => void copyLink(link)}><LinkIcon size={13} /> Copy link</Button>
                  <Button variant="ghost" onClick={() => void window.open(link, "_blank", "noopener")}><ExternalLink size={13} /> Open page</Button>
                  <Button variant="ghost" onClick={() => void renew()}><Refresh size={13} /> Replace link</Button>
                </div>
                {toggle("Comments from the client", "On the tasks they can see", s.comments, (comments) => void set({ comments }))}
                {asks ? null : <p className="text-[12px] text-muted">Turn on Requests under Planning to let the client ask for things here.</p>}
              </>
            ) : null}
          </div>
          {asks && domain ? (
            <div className="space-y-2 border-t border-line-light pt-3">
              {toggle("Requests by email", "What's sent to this project's own address becomes a request", !!s?.mail_key, (on) => void mail(on))}
              {s?.mail_key ? <Button variant="ghost" onClick={() => void copyLink(`${s.mail_key}@${domain}`, "Address copied")}><Mail size={13} /> <span className="wrap-anywhere">{s.mail_key}@{domain}</span></Button> : null}
            </div>
          ) : null}
          {asks ? <p className="border-t border-line-light pt-3 text-[12px] text-muted">{rec.data.forms.length ? `Requests also come from ${rec.data.forms.map((f) => f.name).join(", ")}.` : "A form can send requests here too. Pick this project in the form's settings."}</p> : null}
          <div className="space-y-2 border-t border-line-light pt-3">
            <p className="text-[13px] font-medium">Guests</p>
            <p className="text-[12px] text-muted">They sign in and see only this project, never the rest of {ws.name}.</p>
            <ul className="divide-y divide-line-light">
              {rec.data.guests.map((g) => (
                <li key={g.id} className="flex min-h-10 flex-wrap items-center gap-2 text-[13px]">
                  <Avatar label={g.email} size={20} />
                  <span className="min-w-0 flex-1 wrap-anywhere">{g.email}{g.user_id ? null : <span className="block text-[12px] text-muted">Invited</span>}</span>
                  <Select className="!w-32" ariaLabel={`Role of ${g.email}`} value={g.role} onChange={(to) => void run("guest_set", { p_id: g.id, p_role: to })} options={ROLES} />
                  <IconButton label={`Remove ${g.email}`} align="end" className="size-7 hover:!text-danger" onClick={() => void run("guest_set", { p_id: g.id, p_role: null })}><Trash size={13} /></IconButton>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Input className="min-w-40 flex-1" aria-label="Guest's email" type="email" placeholder="name@client.com" value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void invite(); } }} />
              <Select className="!w-32" ariaLabel="Role" value={role} onChange={setRole} options={ROLES} />
              <Button variant="ghost" busy={busy} onClick={() => void invite()}><Plus size={13} /> Invite</Button>
            </div>
            {error ? <ErrorNote message={error} /> : null}
          </div>
        </div>
      )}
    </FieldGroup>
  );
}
