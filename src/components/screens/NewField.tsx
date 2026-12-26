"use client";

import { useState } from "react";
import type { FieldAttr } from "../FieldColumns";
import { ListIcon, Shapes, Tag } from "../Icons";
import { Modal } from "../Overlay";
import type { RecordKind } from "../Records";
import { Select, selectField } from "../Select";
import { Button, ErrorNote, Field, Input, TextArea, useApp } from "../ui";
import type { FieldType } from "@/lib/fieldTypes";
import { freeKey } from "@/lib/pipelines";
import { plainError, withRetry } from "@/lib/retry";

/** The field types a team can add. */
export const FIELD_CHOICES: { value: FieldType; label: string }[] = [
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
const TAKEN = ["bill_name", "bill_address", "bill_tax", "name", "domain", "status", "owner_id", "email", "phone", "title", "company", "company_id", "contact_id", "pipeline_id", "stage", "amount", "monthly", "probability", "close_date", "next_step", "fields", "created_at", "updated_at"];

/** Adds a field of the team's own to clients, people or deals. */
export function NewField({ kind, fields, onClose, onMade }: { kind: RecordKind; fields: FieldAttr[]; onClose: () => void; onMade: () => void }) {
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
          <Select className={selectField} ariaLabel="Type" value={type} onChange={setType} options={FIELD_CHOICES} />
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
