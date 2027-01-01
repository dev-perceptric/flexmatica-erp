"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { useTeamChoices } from "../FieldColumns";
import { CalendarClock, Check, MapPin, Phone, User, X } from "../Icons";
import { Modal } from "../Overlay";
import { allRows } from "../Records";
import { Select, selectField } from "../Select";
import { Button, ErrorNote, Field, Input, Loading, must, Segmented, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { fmtDate, fmtTime } from "@/lib/format";
import { PLACE, type Place } from "@/lib/meetings";
import { plainError, withRetry } from "@/lib/retry";
import { may, type Can } from "@/lib/roles";
import { PLACE_ICON } from "./bookBits";

// What happens to meetings when something around them changes: another host, another place, a teammate who leaves.

/** Who can host: the teammates whose role works with clients. */
export function useHosts() {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const shut = useLoad(async () => (must(await sb.from("workspace_members").select("user_id, roles(can)").eq("workspace_id", ws.id).not("role_id", "is", null)) as unknown as { user_id: string; roles: { can: Can } | null }[]).filter((m) => !may(m.roles?.can, "clients", true)).map((m) => m.user_id), `${ws.id}:not-hosts`);
  return shut.data ? team.filter((t) => !shut.data!.includes(t.value)) : [];
}

/** The live forms that end with one of these meeting types. */
export async function formsWith(sb: SupabaseClient, ws: string, types: string[]): Promise<string[]> {
  if (!types.length) return [];
  return (must(await sb.from("forms").select("name").eq("workspace_id", ws).eq("is_template", false).eq("live->after->>kind", "meeting").in("live->after->>meeting", types).order("name")) as { name: string }[]).map((f) => f.name);
}
export const NO_CALENDAR = (names: string[]) => `${names.length === 1 ? "This form ends" : "These forms end"} with it: ${names.join(", ")}. Visitors will read that you will contact them to find a time.`;

/** Turning a link off, or deleting it, also takes the calendar out of forms. True when that's fine. */
export async function fineFor(sb: SupabaseClient, ws: string, id: string, name: string): Promise<boolean> {
  const names = await formsWith(sb, ws, [id]).catch(() => []);
  return !names.length || askConfirm(`Turn off “${name}”?`, { body: NO_CALENDAR(names), ok: "Turn off" });
}

export const at = (iso: string) => `${fmtDate(iso, { weekday: "short", month: "short" })} at ${fmtTime(iso)}`;

export type Changing = { id: string; host_id: string | null; place: Place; place_at: string; name: string; phone: string | null; title: string };
/** Corrects a booked meeting. The client hears of it once, with a new calendar file. */
export function ChangeMeeting({ m, onClose, onSaved }: { m: Changing; onClose: () => void; onSaved: () => void }) {
  const { sb } = useApp();
  const canMail = useMail();
  const hosts = useHosts();
  const [v, setV] = useState({ host: m.host_id ?? "", place: m.place, place_at: m.place_at, phone: m.phone ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (part: Partial<typeof v>) => { setV({ ...v, ...part }); setError(""); };
  const same = v.host === (m.host_id ?? "") && v.place === m.place && (v.place === "phone" ? v.phone.trim() === (m.phone ?? "") : v.place_at.trim() === m.place_at);
  async function save() {
    if (busy) return;
    if (same) return onClose();
    setBusy(true);
    const { error: failed } = await withRetry(() => sb.rpc("meeting_change", { p_id: m.id, p_host: v.host || null, p_place: v.place, p_place_at: v.place_at.trim(), p_phone: v.place === "phone" ? v.phone : null }));
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't save. Please try again."));
    notify(canMail ? `${m.name} gets an email with the change` : "Saved. Emails are not available, so please tell them directly");
    onSaved();
  }
  return (
    <Modal title={`${m.title} with ${m.name}`} onClose={onClose} submit footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}><Check size={14} /> Save</Button></>}>
      <Field icon={<User />} label="Host">
        <Select className={selectField} ariaLabel="Host" value={v.host} placeholder="Select" onChange={(host) => set({ host })} options={hosts.some((h) => h.value === v.host) || !v.host ? hosts : [{ value: v.host, label: "Current host" }, ...hosts]} />
      </Field>
      <Field icon={<MapPin />} label="Location">
        <Segmented value={v.place} onChange={(place) => set({ place, place_at: place === m.place ? m.place_at : "" })} options={(Object.keys(PLACE) as Place[]).map((p) => ({ value: p, label: PLACE[p], icon: PLACE_ICON[p] }))} />
      </Field>
      {v.place === "phone" ? (
        <Field icon={<Phone />} label="Phone number"><Input aria-label="Phone number" type="tel" maxLength={40} value={v.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
      ) : (
        <Field icon={PLACE_ICON[v.place]} label={v.place === "video" ? "Video link" : "Address"}><Input aria-label={v.place === "video" ? "Video link" : "Address"} maxLength={500} placeholder={v.place === "video" ? "https://" : ""} value={v.place_at} onChange={(e) => set({ place_at: e.target.value })} /></Field>
      )}
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}

type Ahead = { id: string; host_id: string | null; title: string; name: string; place: Place; start_at: string; end_at: string };
const SHOWN = 5;
/** Someone leaves the team, and their meetings ahead get another host or are cancelled. */
export function LeaveTeam({ user, email, onClose, onDone }: { user: string; email: string; onClose: () => void; onDone: () => void }) {
  const { sb, ws, session } = useApp();
  const canMail = useMail();
  const me = user === session.user.id;
  const hosts = useHosts().filter((h) => h.value !== user);
  const [to, setTo] = useState(me ? "" : session.user.id);
  const [how, setHow] = useState<"give" | "cancel">("give");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rec = useLoad(async () => {
    const [ahead, types] = await Promise.all([
      allRows<Ahead>((a, b) => sb.from("meetings").select("id, host_id, title, name, place, start_at, end_at").eq("workspace_id", ws.id).eq("status", "booked").gt("start_at", new Date().toISOString()).order("start_at").order("id").range(a, b)),
      sb.from("meeting_types").select("id").eq("workspace_id", ws.id).eq("owner_id", user).eq("active", true),
    ]);
    return { ahead, forms: await formsWith(sb, ws.id, (must(types) as { id: string }[]).map((t) => t.id)) };
  }, `leave:${ws.id}:${user}`);
  const theirs = rec.data?.ahead.filter((m) => m.host_id === user) ?? [];
  const host = hosts.some((h) => h.value === to) ? to : (hosts[0]?.value ?? "");
  const both = how === "give" ? theirs.filter((m) => rec.data!.ahead.some((o) => o.host_id === host && o.start_at < m.end_at && o.end_at > m.start_at)).length : 0;
  async function leave() {
    if (busy || !rec.data) return;
    setBusy(true);
    const { error: failed } = await withRetry(() => sb.rpc("member_leave", { p_ws: ws.id, p_user: user, p_to: theirs.length && how === "give" ? host || null : null, p_cancel: theirs.length > 0 && how === "cancel" }));
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't save"));
    onDone();
  }
  return (
    <Modal
      title={me ? `Leave ${ws.name}?` : `Remove ${email}?`}
      onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" busy={busy} disabled={!rec.data && !rec.error} onClick={() => void leave()}>{me ? "Leave" : "Remove"}</Button></>}
    >
      {rec.error ? <ErrorNote message={rec.error} /> : !rec.data ? <Loading /> : null}
      <p className="text-muted">Invitations {me ? "you" : "they"} sent that nobody has accepted yet will stop working.</p>
      {theirs.length ? (
        <>
          <p>{me ? "You have" : "They have"} {theirs.length === 1 ? "an upcoming meeting" : `${theirs.length} upcoming meetings`} with clients.</p>
          <ul className="space-y-1 text-muted">
            {theirs.slice(0, SHOWN).map((m) => <li key={m.id} className="wrap-anywhere">{at(m.start_at)}: {m.title} with {m.name}</li>)}
            {theirs.length > SHOWN ? <li>{theirs.length - SHOWN} more</li> : null}
          </ul>
          <Segmented value={how} onChange={setHow} options={[{ value: "give", label: "Give to a teammate", icon: <User size={13} /> }, { value: "cancel", label: "Cancel them", icon: <X size={13} /> }]} />
          {how === "give" ? <Field icon={<CalendarClock />} label="New host"><Select className={selectField} ariaLabel="New host" value={host} onChange={setTo} options={hosts} /></Field> : null}
          <p className="text-muted">
            {canMail ? "Each client gets an email." : "Emails are not available, so please tell the clients directly."}
            {both ? ` ${both === 1 ? "One is" : `${both} are`} at the same time as a meeting the new host already has.` : ""}
            {how === "give" && theirs.some((m) => m.place === "video") ? " Video links stay as they are. They can be changed in Meetings." : ""}
          </p>
        </>
      ) : null}
      {rec.data ? <p className="text-muted">If {me ? "your" : "their"} timer is running, its time is logged first, 8 hours at most.</p> : null}
      {rec.data?.forms.length ? <p className="text-muted">Their booking links stop working. {NO_CALENDAR(rec.data.forms)}</p> : null}
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}
