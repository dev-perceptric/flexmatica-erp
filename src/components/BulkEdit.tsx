"use client";

import { useId, useState } from "react";
import { parseInput, type FieldValue } from "@/lib/fieldTypes";
import { Check } from "./Icons";
import type { Column } from "./ListTools";
import { Modal } from "./Overlay";
import { Select } from "./Select";
import { Button, ErrorNote, inputClass as ctrl } from "./ui";

/** Pick a field and a value for every ticked row. */
export function BulkEditDialog<T>({ columns, count, noun, onApply, onClose }: { columns: Column<T>[]; count: number; noun: string; onApply: (col: Column<T>, value: FieldValue) => Promise<void>; onClose: () => void }) {
  const editable = columns.filter((c) => c.edit && !c.first);
  // A choice field starts on its first choice, so Apply never clears a field by accident.
  const first = (c?: Column<T>) => (c?.edit?.type === "select" ? (c.edit.options?.[0] ?? "") : c?.edit?.type === "user" ? (c.edit.people?.[0]?.value ?? "") : "");
  const [key, setKey] = useState(editable[0]?.key ?? "");
  const [draft, setDraft] = useState(() => first(editable[0]));
  const [list, setList] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formId = useId();
  const col = editable.find((c) => c.key === key);
  const t = col?.edit?.type;

  function value(): FieldValue | undefined {
    if (!t) return undefined;
    if (t === "multi_select") return list.length ? list : null;
    if (t === "checkbox") return draft === "yes";
    if (t === "select" || t === "user") return draft || null;
    if (col?.edit?.read) return col.edit.read(draft);
    if (t === "text" || t === "long_text" || t === "rich_text" || t === "address") return draft.trim() ? draft.trim() : null;
    return draft.trim() ? parseInput(t, draft, col?.edit?.config) : null;
  }

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    const v = value();
    if (!col || v === undefined) return setError("Enter a valid value");
    setBusy(true);
    setError("");
    try {
      await onApply(col, v);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const choices = t === "user" ? (col?.edit?.people ?? []) : (col?.edit?.options ?? []).map((o) => ({ value: o, label: o }));
  return (
    <Modal
      title={`Edit ${count} ${noun}`}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="plain" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} type="submit" form={formId} disabled={busy || !col}>
            Apply
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={apply} className="space-y-3">
          {editable.length ? (
            <>
              <Select
                value={key}
                onChange={(k) => {
                  setKey(k);
                  setDraft(first(editable.find((c) => c.key === k)));
                  setList([]);
                }}
                ariaLabel="Field"
                className={`${ctrl} text-left`}
                options={editable.map((c) => ({ value: c.key, label: c.label }))}
              />
              {t === "select" || t === "user" ? (
                <Select value={draft} onChange={setDraft} ariaLabel="Value" className={`${ctrl} text-left`} options={[{ value: "", label: "Empty" }, ...choices]} />
              ) : t === "checkbox" ? (
                <Select value={draft || "no"} onChange={setDraft} ariaLabel="Value" className={`${ctrl} text-left`} options={[{ value: "yes", label: "Checked" }, { value: "no", label: "Not checked" }]} />
              ) : t === "multi_select" ? (
                <div className="flex flex-wrap gap-1" role="group" aria-label="Value">
                  {(col?.edit?.options ?? []).map((o) => {
                    const on = list.includes(o);
                    return (
                      <button key={o} type="button" aria-pressed={on} onClick={() => setList(on ? list.filter((x) => x !== o) : [...list, o])} className={`inline-flex h-7 items-center gap-1 rounded-sm border px-2 text-[12px] ${on ? "border-brand bg-brand-soft text-brand" : "border-line text-body hover:border-line-strong"}`}>
                        {on ? <Check size={11} /> : null}
                        {o}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <input
                  autoFocus
                  type={t === "date" ? "date" : t === "datetime" ? "datetime-local" : "text"}
                  inputMode={t === "number" || t === "currency" || t === "percent" ? "decimal" : undefined}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Empty"
                  aria-label="Value"
                  className={ctrl}
                />
              )}
            </>
          ) : (
            <p className="text-[13px] text-muted">No editable fields are showing.</p>
          )}
          <ErrorNote message={error} />
      </form>
    </Modal>
  );
}
