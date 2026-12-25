// The conditions a filter offers for each kind of column, in words. Shared by the column filter, the advanced filter
// (groups) and the words Otto reads about a list.

import type { ListType as FieldType } from "./fieldTypes.ts";
import type { Filter, Op } from "./viewFilters.ts";

export const DAY_OPS = [
  { op: "next_days" as Op, label: "in the next N days" },
  { op: "last_days" as Op, label: "in the last N days" },
  { op: "over_days" as Op, label: "more than N days ago" },
];

export const OPS: Record<FieldType, { op: Op; label: string }[]> = {
  text: [
    { op: "contains", label: "contains" },
    { op: "is", label: "is" },
    { op: "empty", label: "is empty" },
    { op: "not_empty", label: "is not empty" },
  ],
  url: [
    { op: "contains", label: "contains" },
    { op: "empty", label: "is empty" },
    { op: "not_empty", label: "is not empty" },
  ],
  select: [
    { op: "is", label: "is" },
    { op: "empty", label: "is empty" },
    { op: "not_empty", label: "is not empty" },
  ],
  number: [
    { op: "gt", label: "more than" },
    { op: "lt", label: "less than" },
    { op: "is", label: "equals" },
    { op: "empty", label: "is empty" },
  ],
  currency: [
    { op: "gt", label: "more than" },
    { op: "lt", label: "less than" },
    { op: "empty", label: "is empty" },
    { op: "not_empty", label: "is not empty" },
  ],
  date: [{ op: "before", label: "before" }, { op: "after", label: "after" }, ...DAY_OPS, { op: "empty", label: "is empty" }, { op: "not_empty", label: "is not empty" }],
  checkbox: [
    { op: "true", label: "is checked" },
    { op: "false", label: "is not checked" },
  ],
};

const EXTRA_LABEL: Partial<Record<Op, string>> = { in: "is", nin: "is not", stale: "more than N days ago or never" };
export const opText = (type: FieldType, op: Op) => EXTRA_LABEL[op] ?? OPS[type]?.find((o) => o.op === op)?.label ?? op;
export const needsValue = (op: Op) => !["empty", "not_empty", "true", "false", "in", "nin"].includes(op);
export const isDayOp = (op: Op) => DAY_OPS.some((d) => d.op === op);

/** A condition in words: "more than 30 days ago", with plain words for zero days ("in the past", "today"). */
export const condText = (type: FieldType, f: Filter) => {
  const op = opText(type, f.op);
  if (!needsValue(f.op)) return op;
  if (f.value === "0" && f.op === "over_days") return "is in the past";
  if (f.value === "0" && f.op === "next_days") return "is today";
  return op.includes("N") ? op.replace("N", f.value ?? "") : `${op} ${f.value}`;
};
