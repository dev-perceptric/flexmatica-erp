"use client";

import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { AlignLeft, Bell, Check, Dollar, FileIcon, Package, Pencil, Plus, Receipt, Repeat, ScrollText, Tag, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { Button, ErrorNote, Field, IconButton, Input, Loading, must, Property, quiet, Section, Segmented, TextArea, useApp, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import type { Every } from "@/lib/quotes";
import { attempt } from "./quoteBits";
import { EVERY_ICON, MoneyInput, type Service } from "./QuoteLines";

/** What the agency sells, to drop into quotes. */
export function Services() {
  const { sb, ws } = useApp();
  const [open, setOpen] = useState<Service | "new" | null>(null);
  const list = useLoad(async () => must(await sb.from("services").select("id, name, description, price, every").eq("workspace_id", ws.id).order("created_at")) as Service[], `${ws.id}:services`);
  async function remove(s: Service) {
    if (!(await askConfirm(`Delete “${s.name}”?`, { body: "Existing quotes are not affected.", ok: "Delete", danger: true }))) return;
    if (await attempt(() => sb.from("services").delete().eq("id", s.id).select("id"), "Couldn't delete it")) list.reload();
  }
  return (
    <Section
      icon={<Package />}
      label="Services"
      count={list.data?.length}
      actions={
        <Button variant="plain" onClick={() => setOpen("new")}>
          <Plus size={14} /> New service
        </Button>
      }
    >
      {list.error ? <ErrorNote message={list.error} /> : null}
      {list.data ? null : <Loading />}
      {list.data?.length === 0 ? <p className="mt-1 text-muted">No services yet</p> : null}
      <ul className="mt-1 divide-y divide-line-light">
        {list.data?.map((s) => (
          <li key={s.id} className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 py-1">
            <span className="text-faint">{EVERY_ICON[s.every]}</span>
            <span className="min-w-0 flex-1 basis-40 wrap-anywhere">{s.name}</span>
            <span className="text-muted tabular-nums">
              {formatMoney(s.price, ws.currency)}
              {s.every === "month" ? "/mo" : ""}
            </span>
            <span className="flex">
              <IconButton label={`Edit ${s.name}`} onClick={() => setOpen(s)}>
                <Pencil size={14} />
              </IconButton>
              <IconButton label={`Delete ${s.name}`} align="end" onClick={() => void remove(s)}>
                <Trash size={14} />
              </IconButton>
            </span>
          </li>
        ))}
      </ul>
      {open ? <ServiceForm of={open === "new" ? null : open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); list.reload(); }} /> : null}
    </Section>
  );
}

export function ServiceForm({ of, onClose, onSaved }: { of: Service | null; onClose: () => void; onSaved: () => void }) {
  const { sb, ws } = useApp();
  const [s, setS] = useState(of ?? { name: "", description: "", price: 0, every: "month" as Every });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (part: Partial<Service>) => {
    setS({ ...s, ...part });
    setError("");
  };
  async function save() {
    if (busy) return;
    if (!s.name.trim()) return setError("Name required");
    if (!s.price) return setError("Price required");
    setBusy(true);
    const row = { name: s.name.trim(), description: s.description, price: s.price, every: s.every };
    const done = await attempt(() => (of ? sb.from("services").update(row).eq("id", of.id) : sb.from("services").insert({ ...row, workspace_id: ws.id })).select("id"));
    setBusy(false);
    if (done) onSaved();
  }
  return (
    <Modal
      title={of ? "Edit service" : "New service"}
      onClose={onClose}
      submit
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name">
          <Input aria-label="Name" autoFocus maxLength={200} placeholder="SEO retainer" value={s.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field icon={<Repeat />} label="Billing">
          <Segmented<Every> value={s.every} onChange={(every) => set({ every })} options={[{ value: "month", label: "Monthly", icon: <Repeat /> }, { value: "once", label: "One-time", icon: <Receipt /> }]} />
        </Field>
        <Field icon={<Dollar />} label="Price">
          <MoneyInput label="Price" currency={ws.currency} value={s.price} onChange={(price) => set({ price })} />
        </Field>
        <Field icon={<AlignLeft />} label="Description">
          <TextArea aria-label="Description" rows={4} maxLength={4000} value={s.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** What the client sees and signs besides the quote itself: the agency's own agreement. */
export function ClientPage() {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => must(await sb.from("workspaces").select("agreement, reminders").eq("id", ws.id).single()) as { agreement: string; reminders: boolean }, `${ws.id}:client-page`);
  const emailed = useMail();
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (part: { agreement?: string; reminders?: boolean }) => {
    setBusy(true);
    const done = await attempt(() => sb.from("workspaces").update(part).eq("id", ws.id).select("id"));
    setBusy(false);
    if (done) rec.reload();
    return done;
  };
  const agreement = text ?? rec.data?.agreement ?? "";
  return (
    <Section icon={<FileIcon />} label="Quote settings">
      {rec.error ? <ErrorNote message={rec.error} /> : null}
      {rec.data ? (
        <div className="mt-1 space-y-0.5">
          {emailed ? (
            <Property icon={<Bell />} label="Reminders">
              <Segmented value={rec.data.reminders ? "on" : "off"} onChange={(v: "on" | "off") => void save({ reminders: v === "on" })} options={[{ value: "on", label: "Automatic" }, { value: "off", label: "Off" }]} />
            </Property>
          ) : null}
          <Property icon={<ScrollText />} label="Agreement">
            <textarea aria-label="Service agreement" rows={1} maxLength={20000} placeholder="Agreement text" className={`${quiet} field-sizing-content max-h-96 resize-none leading-relaxed`} value={agreement} onChange={(e) => setText(e.target.value)} />
          </Property>
          {text === null || text === rec.data.agreement ? null : (
            <div className="flex justify-end pt-2">
              <Button busy={busy} onClick={() => void save({ agreement }).then((ok) => ok && setText(null))}>
                <Check size={14} /> Save agreement
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Loading />
      )}
    </Section>
  );
}
