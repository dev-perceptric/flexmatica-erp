"use client";

import { useRef, useState } from "react";
import { addRecords, newRecord } from "../boardBits";
import { useFieldNames, useTeamChoices, loadAttrs, fieldColumn, type FieldAttr } from "../FieldColumns";
import { EditableField } from "../EditableField";
import { Briefcase, Building, Globe, Mail, Receipt, Repeat, Tag, Users } from "../Icons";
import { countOf, type Added, type Column } from "../ListTools";
import { Modal } from "../Overlay";
import { EmptyFields, FieldGroup } from "../RecordBits";
import { allRows, deleteRecords, RecordPicker, type ListKind, type RecordKind, type RecordName } from "../Records";
import { Avatar, Button, CompanyChip, ErrorNote, Field, Input, useApp, useLoad, type Tone } from "../ui";
import { notify } from "../Undo";
import { fmtDate } from "@/lib/format";
import type { FieldType, FieldValue } from "@/lib/fieldTypes";
import { plainError, withRetry } from "@/lib/retry";
import { isRuleError } from "@/lib/pipelines";

export type Status = "lead" | "active" | "paused" | "ended";
/** A client's status follows their billing (guard_status in db/003_payments.sql), so no screen edits it. */
export const STATUSES: { value: Status; label: string; tone: Tone }[] = [
  { value: "lead", label: "Lead", tone: "sky" },
  { value: "active", label: "Active", tone: "green" },
  { value: "paused", label: "Paused", tone: "amber" },
  { value: "ended", label: "Ended", tone: "gray" },
];
export const statusOf = (v: string) => STATUSES.find((s) => s.value === v) ?? STATUSES[0]!;

export const blank = <span className="text-faint">—</span>;
export const day = (iso: string | null | undefined) => (iso ? fmtDate(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso), { year: true }) : null);

type Row = { id: string; owner_id: string | null; created_at: string; fields: Record<string, unknown> | null };
type Save<T> = (row: T, key: string, value: FieldValue, place?: "fields" | "row") => Promise<void>;

/** What every list and record needs: the team's own fields for this kind of record, and teammates to pick from. */
export function useFields(object: RecordKind) {
  const { sb, ws } = useApp();
  const attrs = useLoad(() => loadAttrs(sb, ws.id, object), `${ws.id}:attrs:${object}`, `scr:${ws.id}:attrs:${object}`);
  const names = useFieldNames(sb, ws.id, attrs.data);
  const team = useTeamChoices(sb, ws.id);
  return { attrs: attrs.data ?? [], error: attrs.error, names, team, reload: attrs.reload };
}

/** The columns every list ends with: owner, when it was added, and the team's own fields. */
export function lastColumns<T extends Row>(f: { attrs: FieldAttr[]; names: (id: string) => string | undefined; team: { value: string; label: string }[] }, save: Save<T>): Column<T>[] {
  const owner = (r: T) => f.team.find((m) => m.value === r.owner_id)?.label ?? null;
  return [
    {
      key: "owner",
      label: "Owner",
      type: "select",
      icon: <Users size={13} />,
      options: f.team.map((m) => m.label),
      edit: { type: "user", people: f.team, value: (r) => r.owner_id, save: (r, v) => save(r, "owner_id", v, "row") },
      fresh: { key: "owner_id" },
      get: owner,
      render: (r) => {
        const who = owner(r);
        return who ? (
          <span className="flex min-w-0 items-center gap-1.5" title={who}>
            <Avatar label={who} size={16} />
            <span className="truncate">{who}</span>
          </span>
        ) : (
          blank
        );
      },
    },
    { key: "created", label: "Created", type: "date", hide: true, get: (r) => r.created_at, render: (r) => <span className="text-muted">{day(r.created_at)}</span> },
    ...f.attrs.map((a) => fieldColumn<T>(a, (r) => r.fields, f.names, save, f.team)),
  ];
}

export const clientColumn = <T extends { companies: RecordName | null }>(): Column<T> => ({
  key: "client",
  label: "Client",
  type: "text",
  width: 200,
  icon: <Building size={13} />,
  get: (r) => r.companies?.name ?? null,
  render: (r) => (r.companies ? <CompanyChip name={r.companies.name} /> : blank),
});

type List<T> = { set: (fn: (rows: T[] | null) => T[] | null) => void; reload: () => void };

/** The Client column of people and deals: a client from the list, or the name of a new one. */
export function useClientColumn<T extends { id: string; companies: RecordName | null }>(list: List<T>, save: Save<T>): Column<T> {
  const { sb, ws } = useApp();
  const clients = useLoad(() => allRows<RecordName>((a, b) => sb.from("companies").select("id, name").eq("workspace_id", ws.id).order("name").order("id").range(a, b)), `${ws.id}:client-names`, `scr:${ws.id}:client-names`);
  // Pasting one new name into ten rows makes one client.
  const making = useRef(new Map<string, Promise<RecordName>>());
  const same = (name: string) => clients.data?.find((c) => c.name.toLowerCase() === name.toLowerCase());
  const make = (name: string) => {
    const key = name.toLowerCase();
    const made = making.current.get(key) ?? newRecord(sb, ws.id, "company", { name }).then((id) => (clients.reload(), { id, name }));
    making.current.set(key, made);
    void made.catch(() => making.current.delete(key));
    return made;
  };
  const put = (r: T, c: RecordName | null) => {
    const done = save(r, "company_id", c?.id ?? null, "row");
    list.set((rows) => rows?.map((x) => (x.id === r.id ? { ...x, companies: c } : x)) ?? rows);
    return done;
  };
  const options = [...new Set((clients.data ?? []).map((c) => c.name))];
  return {
    ...clientColumn<T>(),
    edit: {
      type: "select",
      options,
      open: true,
      value: (r) => r.companies?.name ?? null,
      save: (r, v) => {
        const name = typeof v === "string" ? v.trim() : "";
        const known = name ? same(name) : null;
        return known === undefined ? make(name).then((c) => put(r, c), (e) => Promise.reject(new Error(saveError(e)))) : put(r, known);
      },
    },
    fresh: { key: "company" },
  };
}

/** What a list does with rows typed or pasted into it. A pasted block can be undone. */
export function useAddRows(type: RecordKind, noun: string, list: { reload: () => void }, more: Record<string, unknown> = {}) {
  const { sb, ws } = useApp();
  return async (rows: Record<string, FieldValue>[], pasted: boolean): Promise<Added[]> => {
    const out = await addRecords(sb, ws.id, type, rows.map((r) => ({ ...more, ...r })));
    list.reload();
    const ids = out.flatMap((x) => (x.id ? [x.id] : []));
    if (pasted && ids.length)
      notify(`Added ${countOf(ids.length, noun)}`, {
        label: "Undo",
        run: () => void deleteRecords(sb, type, ids).then(list.reload, (e) => (list.reload(), notify(saveError(e)))),
      });
    return out.map((x) => ({ id: x.id, error: x.error ? saveError(x.error) : null }));
  };
}

export type BuiltIn = { key: string; label: string; type: FieldType; value: FieldValue; options?: { value: string; label: string }[]; money?: boolean; readOnly?: boolean };

/** Saves one field of an open record, with one line and Retry when it doesn't save. */
export function useSaveField(type: ListKind, id: string, onSaved: () => void) {
  const { sb } = useApp();
  return async function save(key: string, value: FieldValue): Promise<boolean> {
    const { error } = await withRetry(() => sb.rpc("update_record", { p_type: type, p_id: id, p_key: key, p_value: value }));
    if (error) {
      const text = plainError(error.message, "Couldn't save");
      notify(text, isRuleError(text) ? undefined : { label: "Retry", run: () => void save(key, value) });
      return false;
    }
    onSaved();
    return true;
  };
}

const isEmpty = (v: FieldValue | undefined) => v == null || v === "" || (Array.isArray(v) && !v.length);

/** A record's General and System groups. Every field is edited in place, and the empty ones wait behind one line. */
export function RecordFields({ type, row, builtIn, links, onSaved, children }: { type: RecordKind; row: Row; builtIn: BuiltIn[]; links?: React.ReactNode; onSaved: () => void; children?: React.ReactNode }) {
  const { ws } = useApp();
  const f = useFields(type);
  const save = useSaveField(type, row.id, onSaved);
  const own = (key: string) => (row.fields?.[key] ?? null) as FieldValue;
  const all = [
    ...builtIn.map((b) => ({
      empty: isEmpty(b.value),
      el: (
        <EditableField
          wrap
          key={b.key}
          label={b.label}
          fieldKey={b.key}
          object={type}
          type={b.type}
          required={b.key === "name"}
          readOnly={b.readOnly}
          config={b.money ? { currency: ws.currency } : undefined}
          options={b.options?.map((o) => o.label)}
          value={b.options ? (b.options.find((o) => o.value === b.value)?.label ?? null) : b.value}
          onSave={(v) => save(b.key, b.options ? (b.options.find((o) => o.label === v)?.value ?? null) : v)}
        />
      ),
    })),
    { empty: !row.owner_id, el: <EditableField wrap key="owner_id" label="Owner" fieldKey="owner_id" object={type} type="user" people={f.team} value={row.owner_id} onSave={(v) => save("owner_id", v)} /> },
    ...f.attrs.map((a) => ({
      empty: isEmpty(own(a.key)),
      el: <EditableField wrap key={a.key} label={a.label} fieldKey={a.key} icon={a.icon} object={type} type={a.type} options={a.options ?? []} config={a.config} people={f.team} value={own(a.key)} onSave={(v) => save(a.key, v)} />,
    })),
  ];
  const empty = all.filter((x) => x.empty);
  return (
    <>
      <FieldGroup id={`${type}:general`} title="General">
        {all.filter((x) => !x.empty).map((x) => x.el)}
        {links}
        <EmptyFields count={empty.length}>{empty.map((x) => x.el)}</EmptyFields>
      </FieldGroup>
      {children}
      <FieldGroup id={`${type}:system`} title="System">
        <EditableField wrap label="Created" fieldKey="created" type="text" value={day(row.created_at)} readOnly onSave={async () => {}} />
      </FieldGroup>
    </>
  );
}

/** Adds a client, a person or a deal. `client` fills in the client already open. */
export function NewRecord({ type, client, pipelineId, onClose, onMade }: { type: RecordKind; client?: RecordName; pipelineId?: string; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const [v, setV] = useState<Record<string, string>>({});
  const [company, setCompany] = useState<RecordName | null>(client ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  const box = (key: string, label: string, icon: React.ReactNode, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field icon={icon} label={label}>
      <Input aria-label={label} value={v[key] ?? ""} onChange={set(key)} {...props} />
    </Field>
  );

  async function add() {
    if (busy) return;
    if (!v.name?.trim()) return setError("Name required");
    setBusy(true);
    setError("");
    try {
      const filled = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()]).filter(([, x]) => x));
      const domain = filled.domain ? hostOf(filled.domain) : undefined;
      const id = await newRecord(sb, ws.id, type, { ...filled, ...(domain ? { domain } : {}), ...(type === "company" ? {} : { company_id: company?.id ?? "" }), ...(pipelineId ? { pipeline_id: pipelineId } : {}) });
      onMade(id);
    } catch (e) {
      setError(saveError(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={{ company: "New client", person: "New person", deal: "New deal" }[type]}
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
        {box("name", "Name", <Tag />, { autoFocus: true, maxLength: 200 })}
        {type === "company" ? (
          box("domain", "Website", <Globe />, { placeholder: "example.com", inputMode: "url" })
        ) : null}
        {type === "person" ? (
          <>
            {box("email", "Email", <Mail />, { type: "email" })}
            {box("title", "Job title", <Briefcase />, { maxLength: 120 })}
          </>
        ) : null}
        {type === "deal" ? (
          <div className="grid grid-cols-2 gap-3">
            {box("monthly", "Monthly fee", <Repeat />, { type: "number", min: 0, step: "0.01" })}
            {box("amount", "One-time fee", <Receipt />, { type: "number", min: 0, step: "0.01" })}
          </div>
        ) : null}
        {type === "company" ? null : (
          <Field icon={<Building />} label="Client">
            <RecordPicker sb={sb} wsId={ws.id} type="company" value={company} onChange={setCompany} placeholder="Client name" />
          </Field>
        )}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** "https://www.Example.com/about" as "example.com". What isn't a web address stays as typed. */
export function hostOf(text: string): string {
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return text;
  }
}

/** A save that failed, in words. Two records can't share a website or an email address. */
export function saveError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (m.includes("check constraint")) return "One of the values is too long";
  if (m.includes("companies_domain")) return "A client with this website already exists";
  if (m.includes("contacts_email")) return "A person with this email address already exists";
  return plainError(m, "Couldn't save. Try again.");
}
