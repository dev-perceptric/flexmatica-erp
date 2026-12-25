"use client";

import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { loadAttrs, type FieldAttr } from "../FieldColumns";
import { FieldIcon } from "../FieldIcon";
import { Building, Check, Clock, Coins, LinkIcon, ListIcon, Plus, Settings, Shapes, Tag, Trash, UserPlus, Users } from "../Icons";
import { Modal } from "../Overlay";
import type { RecordKind, TeamRow } from "../Records";
import { Select, selectField } from "../Select";
import { Avatar, Badge, Button, CopyButton, ErrorNote, Field, IconButton, Input, Loading, must, Page, Property, quiet, Section, Segmented, TextArea, useApp, useLoad, type Role } from "../ui";
import { notify } from "../Undo";
import { ClientPage, Services } from "./SettingsQuotes";
import { StripeAccount } from "./SettingsStripe";
import type { FieldType } from "@/lib/fieldTypes";
import { freeKey } from "@/lib/pipelines";
import { plainError, withRetry } from "@/lib/retry";

const ROLES: { value: Role; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
];
const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "SGD", "CHF", "SEK", "NOK", "DKK", "PLN", "AED", "INR", "JPY", "HKD", "MXN", "BRL", "ZAR"];
const KINDS: { value: RecordKind; label: string }[] = [
  { value: "company", label: "Clients" },
  { value: "person", label: "People" },
  { value: "deal", label: "Deals" },
];
const TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "long_text", label: "Long text" },
  { value: "number", label: "Number" },
  { value: "currency", label: "Currency" },
  { value: "date", label: "Date" },
  { value: "select", label: "Single select" },
  { value: "multi_select", label: "Multi-select" },
  { value: "checkbox", label: "Checkbox" },
  { value: "url", label: "Link" },
  { value: "user", label: "Team member" },
];
// Built-in columns, so a field of the team's own never takes one of their names. The database refuses them too.
const TAKEN = ["name", "domain", "status", "owner_id", "email", "phone", "title", "company", "company_id", "contact_id", "pipeline_id", "stage", "amount", "monthly", "probability", "close_date", "next_step", "fields", "created_at", "updated_at"];

/** Runs a change and shows one short line with Retry when it still fails after trying again. */
async function change(run: () => PromiseLike<{ error: { message: string } | null }>, after: () => void) {
  const { error } = await withRetry(run);
  if (error) notify(plainError(error.message, "Couldn't save"), { label: "Retry", run: () => void change(run, after) });
  else after();
}

export function SettingsScreen() {
  const { ws } = useApp();
  const admin = ws.role !== "member";
  return (
    <Page icon={<Settings size={14} />} title="Settings">
      <div className="mx-auto w-full max-w-[680px] space-y-10 py-2">
        {admin ? <Agency /> : null}
        {admin ? <StripeAccount /> : null}
        {admin ? <Services /> : null}
        {admin ? <ClientPage /> : null}
        <Team />
        {admin ? <Fields /> : null}
      </div>
    </Page>
  );
}

function Agency() {
  const { sb, ws } = useApp();
  const [name, setName] = useState(ws.name);
  const [currency, setCurrency] = useState(ws.currency);
  const [timezone, setTimezone] = useState(ws.timezone);
  const [busy, setBusy] = useState(false);
  const zones = Intl.supportedValuesOf("timeZone");
  const same = name.trim() === ws.name && currency === ws.currency && timezone === ws.timezone;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    // The whole app shows the name, the currency and the time zone, so it starts again with the new ones.
    await change(() => sb.from("workspaces").update({ name: name.trim(), currency, timezone }).eq("id", ws.id), () => window.location.reload());
    setBusy(false);
  }
  return (
    <Section icon={<Building />} label="Agency">
      <form onSubmit={save} className="mt-1 space-y-0.5">
        <Property icon={<Tag />} label="Name">
          <input aria-label="Name" required maxLength={120} className={quiet} value={name} onChange={(e) => setName(e.target.value)} />
        </Property>
        <Property icon={<Coins />} label="Currency">
          <Select className={quiet} ariaLabel="Currency" value={currency} onChange={setCurrency} options={[...new Set([ws.currency, ...CURRENCIES])].map((c) => ({ value: c, label: c }))} />
        </Property>
        <Property icon={<Clock />} label="Time zone">
          <Select className={quiet} ariaLabel="Time zone" value={timezone} onChange={setTimezone} options={[...new Set([ws.timezone, ...zones])].map((z) => ({ value: z, label: z.replaceAll("_", " ") }))} />
        </Property>
        {same ? null : (
          <div className="flex justify-end pt-2">
            <Button type="submit" busy={busy}>
              <Check size={14} /> Save changes
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

function Team() {
  const { sb, ws, session } = useApp();
  const team = useLoad(async () => must(await sb.rpc("team", { p_ws: ws.id })) as TeamRow[], `${ws.id}:team-rows`);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const emailed = useMail();
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const owner = ws.role === "owner";
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const { data, error: failed } = await sb.rpc("invite_create", { p_ws: ws.id, p_email: email, p_role: role });
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't create the invitation"));
    setLink(`${window.location.origin}/invite/${data as string}`);
    if (emailed) notify(`Invitation sent to ${email.trim()}`);
    setEmail("");
    team.reload();
  }
  async function remove(m: TeamRow) {
    const me = m.user_id === session.user.id;
    if (!(await askConfirm(m.pending ? `Cancel the invitation for ${m.email}?` : me ? `Leave ${ws.name}?` : `Remove ${m.email}?`, { ok: m.pending ? "Cancel invitation" : me ? "Leave" : "Remove", danger: true }))) return;
    await change(() => (m.pending ? sb.from("invites").delete().eq("id", m.invite_id!) : sb.rpc("member_remove", { p_ws: ws.id, p_user: m.user_id })), () => (me ? window.location.reload() : team.reload()));
  }
  return (
    <Section icon={<Users />} label="Team" count={team.data?.length}>
      {team.error ? <ErrorNote message={team.error} /> : null}
      {!team.data ? <Loading /> : null}
      {team.data?.map((m) => (
        <div key={m.invite_id ?? m.user_id} className="flex min-h-11 flex-wrap items-center gap-3 border-b border-line-light py-1.5">
          <Avatar label={m.email} size={24} />
          <span className="min-w-0 flex-1 wrap-anywhere">{m.email}</span>
          {m.pending ? <Badge tone="amber">Invited</Badge> : null}
          {owner && !m.pending ? <Select className="w-28" ariaLabel={`Role for ${m.email}`} value={m.role} onChange={(r) => void change(() => sb.rpc("member_set_role", { p_ws: ws.id, p_user: m.user_id, p_role: r }), () => (m.user_id === session.user.id ? window.location.reload() : team.reload()))} options={ROLES} /> : <span className="text-muted">{ROLES.find((r) => r.value === m.role)?.label}</span>}
          {(m.pending ? ws.role !== "member" : owner || m.user_id === session.user.id) ? (
            <IconButton label={m.pending ? "Cancel invitation" : m.user_id === session.user.id ? "Leave" : "Remove"} onClick={() => void remove(m)}>
              <Trash size={14} />
            </IconButton>
          ) : null}
        </div>
      ))}
      {ws.role === "member" ? null : (
        <form onSubmit={invite} className="space-y-3 pt-3">
          <div className="flex flex-wrap gap-2">
            <Input type="email" required className="min-w-48 flex-1" aria-label="Email address" placeholder="Email address" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Select className={`${selectField} !w-28`} ariaLabel="Role" value={role} onChange={setRole} options={ROLES.filter((r) => r.value !== "owner")} />
            <Button type="submit" busy={busy}>
              <UserPlus size={14} /> Invite
            </Button>
          </div>
          {error ? <ErrorNote message={error} /> : null}
          {link ? (
            <Field icon={<LinkIcon />} label="Invitation link, valid for 14 days" aside={<CopyButton text={link} label="Copy link" />}>
              <p className="text-[12px] wrap-anywhere text-muted select-all">{link}</p>
            </Field>
          ) : null}
        </form>
      )}
    </Section>
  );
}

function Fields() {
  const { sb, ws } = useApp();
  const [kind, setKind] = useState<RecordKind>("company");
  const [adding, setAdding] = useState(false);
  const list = useLoad(() => loadAttrs(sb, ws.id, kind, true), `${ws.id}:all-attrs:${kind}`);
  async function remove(a: FieldAttr) {
    if (!(await askConfirm(`Delete “${a.label}”?`, { body: "Its values will be hidden on every record.", ok: "Delete", danger: true }))) return;
    await change(() => sb.from("attributes").delete().eq("id", a.id!), list.reload);
  }
  return (
    <Section
      icon={<Shapes />}
      label="Custom fields"
      actions={
        <>
          <Segmented value={kind} onChange={setKind} options={KINDS} />
          <Button variant="plain" onClick={() => setAdding(true)}>
            <Plus size={14} /> New field
          </Button>
        </>
      }
    >
      {list.error ? <ErrorNote message={list.error} /> : null}
      {list.data?.length === 0 ? <p className="mt-1 text-muted">No custom fields yet</p> : null}
      {list.data?.map((a) => (
        <div key={a.id} className="flex min-h-10 flex-wrap items-center gap-3 border-b border-line-light py-1 last:border-0">
          <FieldIcon name={a.key} own={a.icon} type={a.type} size={14} />
          <span className="min-w-0 flex-1 wrap-anywhere">{a.label}</span>
          <span className="text-muted">{TYPES.find((t) => t.value === a.type)?.label ?? a.type}</span>
          <IconButton label={`Delete ${a.label}`} onClick={() => void remove(a)}>
            <Trash size={14} />
          </IconButton>
        </div>
      ))}
      {adding ? <NewField kind={kind} fields={list.data ?? []} onClose={() => setAdding(false)} onMade={() => { setAdding(false); list.reload(); }} /> : null}
    </Section>
  );
}

function NewField({ kind, fields, onClose, onMade }: { kind: RecordKind; fields: FieldAttr[]; onClose: () => void; onMade: () => void }) {
  const { sb, ws } = useApp();
  const [label, setLabel] = useState("");
  const [type, setType] = useState<FieldType>("text");
  const [options, setOptions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = type === "select" || type === "multi_select";
  async function add() {
    if (busy) return;
    if (!label.trim()) return setError("Name required");
    const list = [...new Set(options.split("\n").map((o) => o.trim()).filter(Boolean))];
    if (choices && !list.length) return setError("At least one option required");
    setBusy(true);
    setError("");
    const { error: failed } = await withRetry(() => sb.from("attributes").insert({ workspace_id: ws.id, object: kind, key: freeKey(label, [...TAKEN, ...fields.map((f) => f.key)]), label: label.trim(), type, options: choices ? list : [], config: type === "currency" ? { currency: ws.currency } : {}, position: fields.length }));
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't add the field"));
    onMade();
  }
  return (
    <Modal
      title="New field"
      onClose={onClose}
      submit
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} onClick={() => void add()}>
            Add
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name">
          <Input aria-label="Name" autoFocus maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field icon={<Shapes />} label="Type">
          <Select className={selectField} ariaLabel="Type" value={type} onChange={setType} options={TYPES} />
        </Field>
        {choices ? (
          <Field icon={<ListIcon />} label="Options, one per line">
            <TextArea rows={4} aria-label="Options, one per line" value={options} onChange={(e) => setOptions(e.target.value)} />
          </Field>
        ) : null}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
