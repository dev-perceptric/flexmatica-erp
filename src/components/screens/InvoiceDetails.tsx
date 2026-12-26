"use client";

import { useState } from "react";
import { Building, Hash, MapPin, Pencil, Plus, Receipt } from "../Icons";
import { Modal } from "../Overlay";
import { Button, ErrorNote, Field, Input, Loading, must, Property, quiet, Section, TextArea, useApp, useLoad } from "../ui";
import { BILLED, party, taxLabel, type Billed } from "@/lib/parties";
import { attempt } from "./quoteBits";

type Of = { table: "workspaces" | "companies"; id: string; name: string };

/** One side's name, address and tax number on invoices, in a few lines that open to be edited. */
export function BillingDetails({ of, value, country = null, locked = false, onSaved }: { of: Of; value: Billed; country?: string | null; locked?: boolean; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const p = party(value);
  const label = of.table === "workspaces" ? taxLabel(country) : "Tax number";
  const lines = [p.name, p.address, p.tax_id && `${label}: ${p.tax_id}`].filter(Boolean);
  return (
    <>
      <button type="button" disabled={locked} onClick={() => setOpen(true)} className={`${quiet} whitespace-pre-line wrap-anywhere ${lines.length ? "" : "flex items-center gap-1.5 text-muted"}`}>
        {lines.length ? lines.join("\n") : <><Plus size={14} /> Address and tax number</>}
      </button>
      {open ? <DetailsForm of={of} value={value} label={label} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} /> : null}
    </>
  );
}

/** The agency's own, as a part of Settings. */
export function InvoiceDetails() {
  const { sb, ws } = useApp();
  const [open, setOpen] = useState(false);
  const rec = useLoad(async () => must(await sb.from("workspaces").select(`country, ${BILLED}`).eq("id", ws.id).single()) as unknown as Billed & { country: string | null }, `${ws.id}:billed`);
  const label = taxLabel(rec.data?.country ?? null);
  const p = rec.data ? party(rec.data) : {};
  const rows = ([[<Building key="n" />, "Business name", p.name], [<MapPin key="a" />, "Address", p.address], [<Hash key="t" />, label, p.tax_id]] as const).filter(([, , v]) => v);
  return (
    <Section icon={<Receipt />} label="Invoice details">
      {rec.error ? <ErrorNote message={rec.error} /> : !rec.data ? <Loading /> : (
        <div className="flex min-h-14 flex-wrap items-start gap-x-4 gap-y-2 pt-2">
          {rows.length ? (
            <div className="min-w-0 flex-1 basis-60 space-y-0.5">
              {rows.map(([icon, k, v]) => (
                <Property key={k} icon={icon} label={k}>
                  <span className="block px-2 py-1.5 whitespace-pre-line wrap-anywhere">{v}</span>
                </Property>
              ))}
            </div>
          ) : (
            <span className="min-h-8 min-w-0 flex-1 content-center text-muted">No address or tax number yet</span>
          )}
          <Button variant="ghost" onClick={() => setOpen(true)}>
            {rows.length ? <Pencil size={14} /> : <Plus size={14} />} {rows.length ? "Edit details" : "Add details"}
          </Button>
        </div>
      )}
      {open && rec.data ? <DetailsForm of={{ table: "workspaces", id: ws.id, name: ws.name }} value={rec.data} label={label} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); rec.reload(); }} /> : null}
    </Section>
  );
}

function DetailsForm({ of, value, label, onClose, onSaved }: { of: Of; value: Billed; label: string; onClose: () => void; onSaved: () => void }) {
  const { sb } = useApp();
  const [name, setName] = useState(value.bill_name ?? "");
  const [address, setAddress] = useState(value.bill_address ?? "");
  const [tax, setTax] = useState(value.bill_tax ?? "");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    const ok = await attempt(() => sb.from(of.table).update({ bill_name: name.trim() || null, bill_address: address.trim() || null, bill_tax: tax.trim() || null }).eq("id", of.id).select("id"));
    setBusy(false);
    if (ok) onSaved();
  }
  return (
    <Modal
      title={of.table === "workspaces" ? "Invoice details" : `Invoice details of ${of.name}`}
      onClose={onClose}
      submit
      locked={busy}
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
      <Field label="Business name">
        <Input aria-label="Business name" autoFocus maxLength={200} placeholder={of.name} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Address">
        <TextArea aria-label="Address" rows={3} maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <Field label={label}>
        <Input aria-label={label} maxLength={60} value={tax} onChange={(e) => setTax(e.target.value)} />
      </Field>
    </Modal>
  );
}
