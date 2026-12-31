"use client";

import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { CheckSquare, Pencil, Plus, ShieldCheck, Tag, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { Select, selectField } from "../Select";
import { PlanNeeded, usePlanHas } from "../PlanBits";
import { Sheet } from "../Sheet";
import { Button, ErrorNote, Field, IconButton, Input, Section, useApp } from "../ui";
import { notify } from "../Undo";
import { plainError, withRetry } from "@/lib/retry";
import { AREAS, FULL, LEVELS, roleText, withArea, type Can } from "@/lib/roles";

export type RoleRow = { id: string; name: string; can: Can };

/** The roles an agency makes for itself. Owners and admins always do everything. */
export function Roles({ roles, onChanged }: { roles: RoleRow[]; onChanged: () => void }) {
  const { sb } = useApp();
  const [open, setOpen] = useState<RoleRow | "new" | null>(null);
  const has = usePlanHas("roles");
  async function remove(r: RoleRow) {
    if (!(await askConfirm(`Delete “${r.name}”?`, { ok: "Delete", danger: true }))) return;
    const { error } = await withRetry(() => sb.from("roles").delete().eq("id", r.id));
    if (error) notify(plainError(error.message, "Couldn't delete the role"));
    onChanged();
  }
  return (
    <Section icon={<ShieldCheck />} label="Roles" count={roles.length || undefined} actions={has ? <Button variant="plain" onClick={() => setOpen("new")}><Plus size={14} /> New role</Button> : null}>
      {roles.length ? (
        <Sheet
          label="Roles"
          min={440}
          cols={[{ label: "Role", icon: <Tag />, width: 180 }, { label: "Access", icon: <CheckSquare /> }, { label: "Actions", hideLabel: true, width: 80 }]}
          rows={roles.map((r) => ({
            key: r.id,
            cells: [
              <span key="n" className="font-medium wrap-anywhere">{r.name}</span>,
              <span key="c" className="wrap-anywhere text-muted">{roleText(r.can)}</span>,
              <span key="x" className="flex justify-end">
                <IconButton label={`Edit ${r.name}`} className="size-6" onClick={() => setOpen(r)}><Pencil size={13} /></IconButton>
                <IconButton label={`Delete ${r.name}`} align="end" className="size-6 hover:!text-danger" onClick={() => void remove(r)}><Trash size={13} /></IconButton>
              </span>,
            ],
          }))}
        />
      ) : !has ? <PlanNeeded part="roles">A role of your own limits what someone can open.</PlanNeeded> : <p className="text-[13px] text-muted">Members can see and edit all areas. A role limits what someone can open.</p>}
      {open ? <RoleDialog role={open === "new" ? null : open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); onChanged(); }} /> : null}
    </Section>
  );
}

function RoleDialog({ role, onClose, onSaved }: { role: RoleRow | null; onClose: () => void; onSaved: () => void }) {
  const { sb, ws } = useApp();
  const [name, setName] = useState(role?.name ?? "");
  const [can, setCan] = useState<Can>(role?.can ?? FULL);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    if (!name.trim()) return setError("Name required");
    setBusy(true);
    setError("");
    const { error: failed } = role ? await sb.from("roles").update({ name, can }).eq("id", role.id) : await sb.from("roles").insert({ workspace_id: ws.id, name, can });
    setBusy(false);
    if (failed) return setError(failed.message.includes("roles_name") ? "Another role has this name" : plainError(failed.message, "Couldn't save the role"));
    onSaved();
  }
  return (
    <Modal title={role ? "Edit role" : "New role"} onClose={onClose} submit footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name"><Input autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" /></Field>
        <ul className="divide-y divide-line-light">
          {AREAS.map((a) => (
            <li key={a.value} className="flex min-h-12 items-center gap-3 py-2">
              <span className="min-w-0 flex-1"><span className="block font-medium">{a.label}</span><span className="block text-[12px] text-muted wrap-anywhere">{a.hint}</span></span>
              <Select className={`${selectField} !w-32`} ariaLabel={a.label} value={can[a.value]} onChange={(v) => setCan(withArea(can, a.value, v))} options={LEVELS} />
            </li>
          ))}
        </ul>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
