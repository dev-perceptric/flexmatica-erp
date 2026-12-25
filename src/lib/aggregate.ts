// Calculations for a list's footer: pick one per column (count, sum, earliest...) and it's saved with the view.
// Pure, so the table, saved views and tests share one copy.

import type { ListType } from "./fieldTypes.ts";

export type Calc = "count" | "empty" | "not_empty" | "pct_empty" | "pct_not_empty" | "unique" | "sum" | "avg" | "min" | "max" | "earliest" | "latest" | "checked" | "unchecked";

const COMMON: Calc[] = ["count", "empty", "not_empty", "pct_empty", "pct_not_empty", "unique"];
const BY_TYPE: Record<ListType, Calc[]> = {
  text: COMMON,
  url: COMMON,
  select: COMMON,
  number: [...COMMON, "sum", "avg", "min", "max"],
  currency: [...COMMON, "sum", "avg", "min", "max"],
  date: [...COMMON, "earliest", "latest"],
  checkbox: ["count", "checked", "unchecked", "pct_not_empty"],
};

export const CALC_LABEL: Record<Calc, string> = {
  count: "Count all",
  empty: "Count empty",
  not_empty: "Count not empty",
  pct_empty: "Percent empty",
  pct_not_empty: "Percent not empty",
  unique: "Count unique",
  sum: "Sum",
  avg: "Average",
  min: "Min",
  max: "Max",
  earliest: "Earliest",
  latest: "Latest",
  checked: "Count checked",
  unchecked: "Count not checked",
};
/** The short form shown in the footer next to the number. */
export const CALC_SHORT: Record<Calc, string> = {
  count: "Count",
  empty: "Empty",
  not_empty: "Not empty",
  pct_empty: "Empty",
  pct_not_empty: "Not empty",
  unique: "Unique",
  sum: "Sum",
  avg: "Avg",
  min: "Min",
  max: "Max",
  earliest: "Earliest",
  latest: "Latest",
  checked: "Checked",
  unchecked: "Not checked",
};

export const calcsFor = (type: ListType): Calc[] => BY_TYPE[type] ?? COMMON;

type Value = string | number | boolean | null | undefined;
const blank = (v: Value) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));
const num = (v: Value) => {
  if (typeof v === "number") return v;
  const s = String(v).replace(/[^0-9.-]/g, "");
  return /\d/.test(s) ? Number(s) : NaN;
};
const time = (v: Value) => Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? `${v}T00:00:00Z` : String(v));

/** The raw result: a number, a date as ISO text, or null when there's nothing to work on. */
export function aggregate(calc: Calc, values: Value[]): number | string | null {
  const filled = values.filter((v) => !blank(v));
  const pct = (n: number) => (values.length ? Math.round((n / values.length) * 1000) / 10 : null);
  switch (calc) {
    case "count":
      return values.length;
    case "empty":
      return values.length - filled.length;
    case "not_empty":
      return filled.length;
    case "pct_empty":
      return pct(values.length - filled.length);
    case "pct_not_empty":
      return pct(filled.length);
    case "unique":
      return new Set(filled.map((v) => String(v).trim().toLowerCase())).size;
    case "checked":
      return values.filter((v) => v === true || v === "true").length;
    case "unchecked":
      return values.filter((v) => !(v === true || v === "true")).length;
    case "sum":
    case "avg":
    case "min":
    case "max": {
      const nums = filled.map(num).filter(Number.isFinite);
      if (!nums.length) return null;
      if (calc === "sum") return nums.reduce((a, b) => a + b, 0);
      if (calc === "avg") return nums.reduce((a, b) => a + b, 0) / nums.length;
      return calc === "min" ? Math.min(...nums) : Math.max(...nums);
    }
    case "earliest":
    case "latest": {
      const dated = filled.filter((v) => Number.isFinite(time(v)));
      if (!dated.length) return null;
      return String(dated.reduce((a, b) => ((calc === "earliest" ? time(b) < time(a) : time(b) > time(a)) ? b : a)));
    }
  }
}

/** The result as people read it in the footer. Money shows in `currency` (the field's, or the workspace's for deal amounts). */
export function formatAggregate(calc: Calc, type: ListType, result: number | string | null, currency = "USD"): string {
  if (result === null) return "—";
  if (calc === "pct_empty" || calc === "pct_not_empty") return `${result}%`;
  if (calc === "earliest" || calc === "latest") {
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(result)) ? `${result}T00:00:00` : String(result));
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : String(result);
  }
  const n = Number(result);
  if (type === "currency" && ["sum", "avg", "min", "max"].includes(calc)) return Math.round(n).toLocaleString("en-US", { style: "currency", currency, maximumFractionDigits: 0, minimumFractionDigits: 0 });
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}
