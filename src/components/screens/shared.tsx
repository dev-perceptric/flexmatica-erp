"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { addRecords, newRecord } from "../boardBits";
import { useFieldNames, useTeamChoices, loadAttrs, fieldColumn, type FieldAttr } from "../FieldColumns";
import { askConfirm } from "../Dialogs";
import { EditableField } from "../EditableField";
import { Briefcase, Building, Globe, Mail, Receipt, Repeat, Tag, Users } from "../Icons";
import { countOf, type Added, type Column } from "../ListTools";
import { Modal } from "../Overlay";
import { EmptyFields, FieldGroup } from "../RecordBits";
import { allRows, archiveClients, deleteRecords, keptClients, RecordPicker, type ListKind, type RecordKind, type RecordName } from "../Records";
import { Avatar, Button, CompanyChip, ErrorNote, Field, Input, useApp, useLoad, type Tone } from "../ui";
import { deleteLater, notify } from "../Undo";
import { fmtDate } from "@/lib/format";
import type { FieldType, FieldValue } from "@/lib/fieldTypes";
import { plainError, withRetry } from "@/lib/retry";
import { knownError } from "@/lib/plainError";
import { nameTwice } from "@/lib/names";
import { cleanSite } from "@/lib/site";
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

type NamedClient = RecordName & { domain: string | null; created_at: string; archived_at: string | null };
type List<T> = { set: (fn: (rows: T[] | null) => T[] | null) => void; reload: () => void };

/** The Client column of people and deals: a client from the list, or the name of a new one. */
export function useClientColumn<T extends { id: string; companies: RecordName | null }>(list: List<T>, save: Save<T>): Column<T> {
  const { sb, ws } = useApp();
  const clients = useLoad(() => allRows<NamedClient>((a, b) => sb.from("companies").select("id, name, domain, created_at, archived_at").eq("workspace_id", ws.id).order("name").order("id").range(a, b)), `${ws.id}:client-names`, `scr:${ws.id}:client-names`);
  // Pasting one new name into ten rows makes one client.
  const making = useRef(new Map<string, Promise<RecordName>>());
  // Two clients with one name show their website too, so each can be told apart and picked.
  const active = (clients.data ?? []).filter((c) => !c.archived_at);
  const labels = nameTwice(active.map((c) => ({ id: c.id, name: c.name, more: c.domain ?? `added ${day(c.created_at)}` })));
  const labelOf = (c: RecordName) => labels.get(c.id) ?? c.name;
  /** The client a label or a typed name means: null for none, and an error when it could be two. */
  const find = (text: string): RecordName | null => {
    const picked = active.find((c) => labels.get(c.id) === text);
    if (picked) return picked;
    const same = (c: RecordName) => c.name.toLowerCase() === text.toLowerCase();
    const found = active.filter(same);
    if (found.length > 1) throw new Error(`${found.length} clients are called ${text}. Please pick one from the list.`);
    return found[0] ?? clients.data?.find(same) ?? null;
  };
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
  const options = active.map(labelOf);
  return {
    ...clientColumn<T>(),
    edit: {
      type: "select",
      options,
      open: true,
      value: (r) => (r.companies ? labelOf(r.companies) : null),
      save: async (r, v) => {
        const name = typeof v === "string" ? v.trim() : "";
        const known = name ? find(name) : null;
        return name && !known ? make(name).then((c) => put(r, c), (e) => Promise.reject(new Error(saveError(e)))) : put(r, known);
      },
    },
    fresh: {
      key: "company",
      sends: (v): Record<string, FieldValue> => {
        const picked = active.find((c) => labels.get(c.id) === v);
        return picked ? { company_id: picked.id } : { company: v };
      },
    },
  };
}

type Twin = { n: number; id: string; name: string; domain: string | null; archived: boolean };
/** The clients that new ones look like, by name or website, by the new one's place. Only a hint: when it can't be checked, nothing is said. */
async function findTwins(sb: SupabaseClient, wsId: string, rows: { id?: unknown; name?: unknown; domain?: unknown }[]): Promise<Map<number, Twin>> {
  const { data } = await sb.rpc("client_twins", { p_ws: wsId, p_rows: rows.map((r) => ({ id: r.id ?? null, name: r.name ?? null, domain: r.domain ?? null })) });
  return new Map(((data ?? []) as Twin[]).map((t) => [t.n - 1, t]));
}
const twinName = (t: Twin) => `${t.name}${t.archived ? " (archived)" : ""}`;

/** Asks before adding clients who seem to be here already. Gives back the places of the ones to leave out. */
export function useAskTwins() {
  const { sb, ws } = useApp();
  const router = useRouter();
  return async (rows: { id?: unknown; name?: unknown; domain?: unknown }[]): Promise<Set<number>> => {
    const twins = await findTwins(sb, ws.id, rows);
    // One row with a website that's taken is refused by itself, and stays there to be put right.
    const taken = rows.length === 1 ? twins.get(0) : undefined;
    if (taken?.domain && !taken.archived && !taken.domain.includes("/") && cleanSite(String(rows[0]!.domain ?? "")) === taken.domain) return new Set();
    const [first] = twins.values();
    if (!first) return new Set();
    const one = twins.size === 1;
    const typed = String(rows[first.n - 1]!.name ?? "").trim();
    const names = [...twins.values()].map(twinName);
    const more = names.length - 8;
    const go = await askConfirm(one ? `${twinName(first)} is already a client` : `${twins.size} of these are already clients`, {
      body: one ? (typed.toLowerCase() === first.name.toLowerCase() ? "Add another client with this name?" : `“${typed}” looks like the same client.`) : `${names.slice(0, 8).join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
      ok: "Add anyway",
      cancel: one ? "Don't add" : "Skip them",
    });
    if (go) return new Set();
    notify(one ? `${typed || "The client"} wasn't added` : `${countOf(twins.size, "clients")} skipped`, one ? { label: "Open", run: () => router.push(`/clients/${first.id}`) } : undefined);
    return new Set(twins.keys());
  };
}

/** What a list does with rows typed or pasted into it. A pasted block can be undone. */
export function useAddRows(type: RecordKind, noun: string, list: { reload: () => void }, more: Record<string, unknown> = {}) {
  const { sb, ws } = useApp();
  const askTwins = useAskTwins();
  return async (rows: Record<string, FieldValue>[], pasted: boolean, own: string[]): Promise<Added[]> => {
    const skip = type === "company" ? await askTwins(rows.map((r, i) => ({ ...r, id: own[i] }))) : new Set<number>();
    const sent = await addRecords(sb, ws.id, type, rows.map((r, i) => ({ ...more, ...r, id: own[i] })).filter((_, i) => !skip.has(i)));
    const out: Added[] = rows.map((_, i) => (skip.has(i) ? { id: null, error: null, skipped: true } : sent.shift()!));
    list.reload();
    const ids = out.flatMap((x) => (x.id ? [x.id] : []));
    if (pasted && ids.length)
      notify(`Added ${countOf(ids.length, noun)}`, {
        label: "Undo",
        run: () => void deleteRecords(sb, type, ids).then(list.reload, (e) => (list.reload(), notify(saveError(e)))),
      });
    return out.map((x) => ({ ...x, error: x.error ? saveError(x.error) : null }));
  };
}

/** Archiving clients, and deleting them: the ones with a signed quote or contract or a sent invoice have to stay, and can be archived instead. */
export function useClientCare(reload?: () => void) {
  const { sb } = useApp();
  const named = (list: { id: string; name: string }[]) => (list.length === 1 ? list[0]!.name : countOf(list.length, "clients"));
  async function archive(list: { id: string; name: string }[], on = true): Promise<void> {
    try {
      await archiveClients(sb, list.map((c) => c.id), on);
      notify(`${on ? "Archived" : "Restored"} ${named(list)}`, { label: "Undo", run: () => void archive(list, !on) });
    } catch (e) {
      notify(saveError(e));
    }
    reload?.();
  }
  /** False when the person stepped back, or nothing could go. */
  async function remove(list: { id: string; name: string }[]): Promise<boolean> {
    let kept: RecordName[];
    try {
      kept = await keptClients(sb, list.map((c) => c.id));
    } catch (e) {
      notify(saveError(e));
      return false;
    }
    const rest = list.filter((c) => !kept.some((k) => k.id === c.id));
    if (kept.length) {
      const names = kept.slice(0, 5).map((k) => k.name).join(", ");
      const why = "Clients with a signed quote or contract, or a sent invoice, have to stay. Archive them to take them off the list.";
      const title = `${names}${kept.length > 5 ? ` and ${kept.length - 5} more` : ""} can't be deleted`;
      if (!rest.length) {
        if (await askConfirm(title, { body: why, ok: "Archive" })) await archive(kept);
        return false;
      }
      if (!(await askConfirm(title, { body: why, ok: `Delete the other ${countOf(rest.length, "clients")}`, danger: true }))) return false;
    }
    deleteLater(`Deleted ${named(rest)}`, rest.map((c) => c.id), () => deleteRecords(sb, "company", rest.map((c) => c.id)), reload);
    return true;
  }
  return { archive, remove };
}

export type BuiltIn = { key: string; label: string; type: FieldType; value: FieldValue; options?: { value: string; label: string }[]; money?: boolean; readOnly?: boolean; read?: (text: string) => FieldValue | undefined };

/** Saves one field of an open record, with one line and Retry when it doesn't save. */
export function useSaveField(type: ListKind, id: string, onSaved: () => void) {
  const { sb } = useApp();
  return async function save(key: string, value: FieldValue): Promise<boolean> {
    const { error } = await withRetry(() => sb.rpc("update_record", { p_type: type, p_id: id, p_key: key, p_value: value }));
    if (error) {
      const text = saveError(error.message);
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
          read={b.read}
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

/** Adds a client, a person or a deal. `client` fills in the client already open. `picks` when it's for choosing a client, not opening one. */
export function NewRecord({ type, client, pipelineId, picks = false, onClose, onMade }: { picks?: boolean; type: RecordKind; client?: RecordName; pipelineId?: string; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const [v, setV] = useState<Record<string, string>>({});
  const [company, setCompany] = useState<RecordName | null>(client ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [twin, setTwin] = useState<Twin | null>(null);
  // The same id each time Add is pressed, so a lost answer never adds it twice.
  const [own] = useState(() => crypto.randomUUID());
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setV({ ...v, [k]: e.target.value });
    setTwin(null);
  };
  const box = (key: string, label: string, icon: React.ReactNode, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field icon={icon} label={label}>
      <Input aria-label={label} value={v[key] ?? ""} onChange={set(key)} {...props} />
    </Field>
  );

  async function add() {
    if (busy) return;
    if (!v.name?.trim()) return setError("Name required");
    const domain = cleanSite(v.domain ?? "");
    if (domain === undefined) return setError("Website isn't valid");
    setBusy(true);
    setError("");
    try {
      const filled = Object.fromEntries(Object.entries({ ...v, domain: domain ?? "" }).map(([k, x]) => [k, x.trim()]).filter(([, x]) => x));
      const found = type === "company" && !twin ? (await findTwins(sb, ws.id, [{ ...filled, id: own }])).get(0) : undefined;
      if (found) {
        setTwin(found);
        return setBusy(false);
      }
      const id = await newRecord(sb, ws.id, type, { id: own, ...filled, ...(type === "company" ? {} : { company_id: company?.id ?? "" }), ...(pipelineId ? { pipeline_id: pipelineId } : {}) });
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
            {twin ? "Add anyway" : "Add"}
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
        {twin ? (
          <p role="status" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="min-w-0 wrap-anywhere">
              <span className="font-medium">{twinName(twin)}</span> is already a client{twin.domain ? <span className="text-muted"> ({twin.domain})</span> : null}
            </span>
            <Button variant="plain" onClick={() => onMade(twin.id)}>
              {picks ? "Use this client" : "Open"}
            </Button>
          </p>
        ) : null}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** A save that failed, in words. Two records can't share a website or an email address. */
export function saveError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  const known = knownError(m);
  if (known) return known;
  if (m.includes("check constraint")) return "One of the values is too long";
  return plainError(m, "Couldn't save. Try again.");
}
