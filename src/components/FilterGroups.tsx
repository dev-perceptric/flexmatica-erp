"use client";

import { useState } from "react";
import { Plus, Trash } from "./Icons";
import { TypedFilter } from "./TypedFilter";
import { Select } from "./Select";
import { IconButton, inputClass, Segmented } from "./ui";
import { isDayOp, needsValue, OPS } from "@/lib/filterOps";
import { isGroup, type Filter, type FilterGroup, type Op } from "@/lib/viewFilters";
import type { ListType } from "@/lib/fieldTypes";

// The advanced filter, like Twenty's: rules in rows, the first starting with "If", the second choosing "and" or
// "or" for the whole group, and a rule group that holds rows of its own. Changes apply as they're made; a rule that
// isn't filled in yet is left out of the list until it is.

/** The parts of a table column the editor needs. */
export type FilterField = { key: string; label: string; type: ListType; options?: string[]; /** A related field with several values. */ many?: boolean; joined?: boolean };
type Way = "rules" | "words";
const WAY = "flex-filter-way";
const lastWay = (): Way => { try { return localStorage.getItem(WAY) === "words" ? "words" : "rules"; } catch { return "rules"; } };

const field = `${inputClass} w-full min-w-0`;
const blankRule = (f: FilterField | undefined): Filter => ({ key: f?.key ?? "", op: (OPS[f?.type ?? "text"] ?? OPS.text)[0]!.op, value: "" });

/** A new advanced filter: one empty rule on the first field. */
export const newGroup = (fields: FilterField[]): FilterGroup => ({ op: "and", items: [blankRule(fields[0])] });

export function AdvancedFilter({ fields, value, onChange }: { fields: FilterField[]; value: FilterGroup; onChange: (g: FilterGroup | null) => void }) {
  const [way, setWay] = useState<Way>(lastWay);
  const turn = (w: Way) => {
    setWay(w);
    try { localStorage.setItem(WAY, w); } catch { /* Only the choice isn't remembered. */ }
    if (w === "rules" && !value.items.length) onChange(newGroup(fields));
  };
  const head = <Segmented value={way} onChange={turn} options={[{ value: "rules", label: "Rules" }, { value: "words", label: "Typed" }]} />;
  if (way === "words") return <div className="space-y-2">{head}<TypedFilter fields={fields} value={value} onChange={onChange} /></div>;
  return (
    <div className="space-y-2">
      {head}
      <GroupRows fields={fields} group={value} depth={0} onChange={(g) => onChange(g.items.length ? g : null)} />
      <div className="flex flex-wrap items-center gap-1 border-t border-line pt-2">
        <AddButton label="Add rule" onClick={() => onChange({ ...value, items: [...value.items, blankRule(fields[0])] })} />
        <AddButton label="Add rule group" onClick={() => onChange({ ...value, items: [...value.items, { op: value.op === "and" ? "or" : "and", items: [blankRule(fields[0])] }] })} />
        <button type="button" onClick={() => onChange(null)} className="ml-auto h-7 rounded-round px-2.5 text-[12px] text-muted hover:bg-hover hover:text-ink">
          Remove all
        </button>
      </div>
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-7 items-center gap-1.5 rounded-round px-2.5 text-[12px] text-muted transition-colors duration-[var(--duration-fast)] hover:bg-hover hover:text-ink active:bg-pressed">
      <Plus size={12} /> {label}
    </button>
  );
}

function GroupRows({ fields, group, depth, onChange }: { fields: FilterField[]; group: FilterGroup; depth: number; onChange: (g: FilterGroup) => void }) {
  const set = (i: number, item: Filter | FilterGroup | null) => onChange({ ...group, items: item ? group.items.map((x, j) => (j === i ? item : x)) : group.items.filter((_, j) => j !== i) });
  return (
    <div className="space-y-1.5">
      {group.items.map((item, i) => (
        <div key={i} className="flex min-w-0 items-start gap-1.5">
          <div className="flex min-h-8 w-16 shrink-0 items-center text-[12px] text-muted">
            {i === 0 ? (
              "If"
            ) : i === 1 ? (
              <Select
                className="h-8 w-16"
                value={group.op}
                ariaLabel="Join rules with"
                onChange={(op) => onChange({ ...group, op })}
                options={[
                  { value: "and", label: "and" },
                  { value: "or", label: "or" },
                ]}
              />
            ) : (
              <span className="px-2">{group.op}</span>
            )}
          </div>
          {isGroup(item) ? (
            <div className="min-w-0 flex-1 space-y-1.5 rounded-lg bg-canvas p-2">
              <GroupRows fields={fields} group={item} depth={depth + 1} onChange={(g) => set(i, g.items.length ? g : null)} />
              <div className="flex items-center gap-1">
                <AddButton label="Add rule" onClick={() => set(i, { ...item, items: [...item.items, blankRule(fields[0])] })} />
                <IconButton label="Remove group" className="ml-auto size-7 hover:!text-danger" onClick={() => set(i, null)}>
                  <Trash size={13} />
                </IconButton>
              </div>
            </div>
          ) : (
            <RuleRow fields={fields} rule={item} onChange={(r) => set(i, r)} />
          )}
        </div>
      ))}
    </div>
  );
}

function RuleRow({ fields, rule, onChange }: { fields: FilterField[]; rule: Filter; onChange: (r: Filter | null) => void }) {
  const f = fields.find((x) => x.key === rule.key);
  const type = f?.type ?? "text";
  const ops = OPS[type] ?? OPS.text;
  // Rules made from a column's value list ("is one of") keep their values; the editor shows them as a condition.
  const listed = rule.op === "in" || rule.op === "nin";
  const opOptions = listed ? [{ value: rule.op, label: rule.op === "in" ? "is one of" : "is none of" }, ...ops.map((o) => ({ value: o.op, label: o.label }))] : ops.map((o) => ({ value: o.op, label: o.label }));
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-start gap-1.5">
      <div className="min-w-32 flex-1">
        <Select
          className={field}
          value={rule.key}
          ariaLabel="Field"
          onChange={(key) => {
            const next = fields.find((x) => x.key === key);
            onChange({ key, op: (OPS[next?.type ?? "text"] ?? OPS.text)[0]!.op, value: "" });
          }}
          options={fields.map((x) => ({ value: x.key, label: x.label }))}
        />
      </div>
      <div className="min-w-28 flex-1">
        <Select className={field} value={rule.op} ariaLabel="Condition" onChange={(op: Op) => onChange({ key: rule.key, op, value: needsValue(op) ? (rule.value ?? "") : undefined, ...(rule.quant ? { quant: rule.quant } : {}) })} options={opOptions} />
      </div>
      <div className="min-w-28 flex-1">
        {listed ? (
          <p className="flex min-h-8 items-center px-1 text-[13px] wrap-anywhere text-body">{(rule.values ?? []).map((x) => x || "(Blanks)").join(", ") || "Nothing"}</p>
        ) : needsValue(rule.op) ? (
          <ValueInput type={type} options={f?.options} op={rule.op} value={rule.value ?? ""} onChange={(value) => onChange({ ...rule, value })} />
        ) : null}
      </div>
      <IconButton label="Remove rule" className="size-8 hover:!text-danger" onClick={() => onChange(null)}>
        <Trash size={13} />
      </IconButton>
    </div>
  );
}

function ValueInput({ type, options, op, value, onChange }: { type: ListType; options?: string[]; op: Op; value: string; onChange: (v: string) => void }) {
  if (type === "select" && options?.length && op === "is")
    return <Select className={field} value={value} ariaLabel="Value" placeholder="Value" onChange={onChange} options={options.map((o) => ({ value: o, label: o }))} />;
  const days = isDayOp(op);
  const kind = type === "date" && !days ? "date" : days || type === "number" || type === "currency" ? "number" : "text";
  return <input className={field} type={kind} value={value} onChange={(e) => onChange(e.target.value)} placeholder={days ? "Days" : "Value"} aria-label="Value" />;
}
