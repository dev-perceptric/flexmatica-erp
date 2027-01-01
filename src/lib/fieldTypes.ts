// Every field type a custom field can have, how each one shows, how lists treat it, and how typed input
// becomes a stored value. Shared by the app, the Fields page and the AI, so they always agree.

import { readDay, readMoment } from "./readDate.ts";
import { readNumber } from "./readNumber.ts";

export type FieldType =
  | "text"
  | "long_text"
  | "number"
  | "currency"
  | "percent"
  | "date"
  | "datetime"
  | "select"
  | "multi_select"
  | "checkbox"
  | "url"
  | "email"
  | "phone"
  | "user"
  | "rating"
  | "emails"
  | "links"
  | "phones"
  | "full_name"
  | "address"
  | "rich_text"
  | "files"
  | "json"
  | "array"
  // Worked out by the database (063): a formula on the record's own fields, or a rollup over related records.
  | "formula"
  | "rollup";

/** The handful of types list filters and sorting know. Every field type maps to one. */
export type ListType = "text" | "number" | "currency" | "date" | "select" | "url" | "checkbox";

export type RecordObject = "company" | "person" | "deal";
export type FieldValue = string | number | boolean | string[] | null;

/** Every type, with its icon (a name from components/Icons) and where the new-field picker shows it. */
export const FIELD_TYPES: { value: FieldType; label: string; icon: string; group: "basic" | "advanced" | "calculated" }[] = [
  { value: "text", label: "Text", icon: "text", group: "basic" },
  { value: "number", label: "Number", icon: "hash", group: "basic" },
  { value: "checkbox", label: "True/False", icon: "toggle", group: "basic" },
  { value: "datetime", label: "Date and time", icon: "clock", group: "basic" },
  { value: "date", label: "Date", icon: "calendar", group: "basic" },
  { value: "select", label: "Select", icon: "tag", group: "basic" },
  { value: "multi_select", label: "Multi-select", icon: "tags", group: "basic" },
  { value: "rating", label: "Rating", icon: "star", group: "basic" },
  { value: "files", label: "Files", icon: "file", group: "basic" },
  { value: "currency", label: "Currency", icon: "dollar", group: "basic" },
  { value: "emails", label: "Emails", icon: "mail", group: "basic" },
  { value: "links", label: "Links", icon: "globe", group: "basic" },
  { value: "phones", label: "Phones", icon: "phone", group: "basic" },
  { value: "full_name", label: "Full name", icon: "user", group: "basic" },
  { value: "address", label: "Address", icon: "map", group: "basic" },
  { value: "rich_text", label: "Rich text", icon: "text", group: "basic" },
  { value: "long_text", label: "Long text", icon: "text", group: "basic" },
  { value: "percent", label: "Percent", icon: "hash", group: "basic" },
  { value: "url", label: "Website", icon: "globe", group: "basic" },
  { value: "email", label: "Email", icon: "mail", group: "basic" },
  { value: "phone", label: "Phone", icon: "phone", group: "basic" },
  { value: "user", label: "Teammate", icon: "user", group: "basic" },
  { value: "json", label: "JSON", icon: "code", group: "advanced" },
  { value: "array", label: "Array", icon: "list", group: "advanced" },
  { value: "formula", label: "Formula", icon: "function", group: "calculated" },
  { value: "rollup", label: "Rollup", icon: "sigma", group: "calculated" },
];

/** Per-field settings kept in attributes.config. */
export type FieldConfig = {
  currency?: string;
  decimals?: number;
  date_display?: "date" | "relative";
  wrap?: boolean;
  max?: number;
  colors?: Record<string, string>;
  // Formula and rollup fields (063): what they return, and how they're worked out (see lib/formula).
  result?: "number" | "currency" | "percent" | "text" | "checkbox" | "date";
  ast?: unknown;
  source?: unknown;
  via?: unknown;
  op?: string;
  where?: unknown[];
};

/** Field types whose stored value reads the same in the database as on screen, so server filters agree (064). */
export const PLAIN_TYPES = new Set<FieldType>(["text", "long_text", "number", "currency", "percent", "date", "datetime", "select", "checkbox", "url", "email", "phone", "rating", "full_name", "address", "formula", "rollup"]);

/** Formula and rollup fields are worked out by the database, never typed. */
export const isCalculatedType = (t: string) => t === "formula" || t === "rollup";
/** The type a field's values have: a formula or rollup shows as what it returns. */
export const valueType = (t: FieldType, config?: FieldConfig | null): FieldType => (isCalculatedType(t) ? (config?.result ?? "number") : t);
/** Types whose value is a list of strings. */
export const LIST_TYPES: FieldType[] = ["multi_select", "user", "emails", "links", "phones", "array", "files"];
export const isListType = (t: FieldType) => LIST_TYPES.includes(t);

export const OBJECT_LABEL: Record<RecordObject, { one: string; many: string }> = {
  company: { one: "Company", many: "Companies" },
  person: { one: "Person", many: "People" },
  deal: { one: "Opportunity", many: "Opportunities" },
};

export const isFieldType = (t: unknown): t is FieldType => FIELD_TYPES.some((f) => f.value === t);
export const typeLabel = (t: FieldType) => FIELD_TYPES.find((f) => f.value === t)?.label ?? t;

/** How list filters, grouping and sorting treat a field type. */
export function listType(t: FieldType): ListType {
  switch (t) {
    case "number":
    case "percent":
    case "rating":
      return "number";
    case "currency":
      return "currency";
    case "date":
    case "datetime":
      return "date";
    case "select":
    case "user":
      return "select";
    case "checkbox":
      return "checkbox";
    case "url":
      return "url";
    default:
      return "text";
  }
}

/** The ids or choices in a value that can hold several: a list stays a list, one becomes a list of one. */
export function asList(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined && x !== "").map(String);
  if (v === null || v === undefined || v === "") return [];
  return [String(v)];
}

const blank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);

/** A value as plain text, for lists, search and the AI. Teammates use the names given. */
export function fieldText(t: FieldType, v: unknown, name?: (id: string) => string | undefined, config?: FieldConfig | null): string | null {
  if (blank(v)) return null;
  const decimals = typeof config?.decimals === "number" ? Math.max(0, Math.min(6, config.decimals)) : undefined;
  switch (t) {
    case "currency":
      try {
        return Number(v).toLocaleString("en-US", { style: "currency", currency: config?.currency || "USD", maximumFractionDigits: decimals ?? 0, minimumFractionDigits: decimals ?? 0 });
      } catch {
        return `${config?.currency ?? ""} ${Number(v).toLocaleString("en-US")}`.trim();
      }
    case "number":
      return Number(v).toLocaleString("en-US", decimals == null ? undefined : { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    case "rating": {
      const max = config?.max ?? 5;
      const n = Math.max(0, Math.min(max, Math.round(Number(v))));
      return "★".repeat(n) + "☆".repeat(max - n);
    }
    case "emails":
    case "links":
    case "phones":
    case "array":
      return asList(v).join(", ");
    case "files": {
      const n = asList(v).length;
      return `${n} ${n === 1 ? "file" : "files"}`;
    }
    case "json":
      return typeof v === "string" ? v : JSON.stringify(v);
    case "rich_text":
      return String(v).replace(/[*_`#>]/g, "").replace(/\n+/g, " ").trim();
    case "percent":
      return `${Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
    case "date":
      if (config?.date_display === "relative") return relativeDay(String(v).slice(0, 10));
      return new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    case "datetime": {
      if (config?.date_display === "relative") return relativeDay(String(v).slice(0, 10));
      const d = new Date(String(v));
      return Number.isFinite(d.getTime()) ? d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : String(v);
    }
    case "checkbox":
      return v ? "Yes" : "No";
    case "multi_select":
      return asList(v).join(", ");
    case "user":
      return asList(v)
        .map((id) => name?.(id) ?? "Unknown")
        .join(", ");
    default:
      return String(v);
  }
}

/** "today", "in 3 days", "5 days ago". */
export function relativeDay(day: string, now = new Date()) {
  const d = Math.round((Date.parse(`${day}T00:00:00`) - Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00`)) / 86_400_000);
  if (!Number.isFinite(d)) return day;
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d === -1) return "yesterday";
  return d > 0 ? `in ${d} days` : `${-d} days ago`;
}

/** Types whose lists compare each value by itself. The rest of the lists are names or files. */
const EACH = new Set<FieldType>(["multi_select", "emails", "links", "phones", "array"]);
export const listsEach = (t: FieldType) => EACH.has(t);

/** The value a list sorts and filters on. Dates keep their ISO form so they sort and match by day. */
export function listValue(t: FieldType, v: unknown, name?: (id: string) => string | undefined): string | number | boolean | null {
  if (blank(v)) return null;
  if (t === "number" || t === "currency" || t === "percent" || t === "rating") return Number(v);
  if (t === "checkbox") return Boolean(v);
  if (t === "date" || t === "datetime") return String(v);
  if (isListType(t) && t !== "files") return fieldText(t, v, name);
  if (t === "json" || t === "rich_text" || t === "files") return fieldText(t, v);
  return String(v);
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const URL_LIKE = (s: string) => /^[^\s]+\.[^\s]+$/.test(s.replace(/^https?:\/\//i, ""));
const PHONE = (s: string) => /\d{4,}/.test(s.replace(/[^\d]/g, ""));
/** Several values typed as one: split on commas, semicolons and new lines, blanks and repeats dropped. */
export const splitList = (s: string) => [...new Set(s.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean))];

/** Typed text as a stored value. Returns undefined when the text doesn't fit the type. */
export function parseInput(t: FieldType, raw: string, config?: FieldConfig | null): FieldValue | undefined {
  const s = raw.trim();
  if (!s) return null;
  switch (t) {
    case "rating": {
      const n = Number(s);
      const max = config?.max ?? 5;
      return Number.isInteger(n) && n >= 0 && n <= max ? n : undefined;
    }
    case "emails": {
      const list = splitList(s.toLowerCase());
      return list.every((x) => EMAIL.test(x)) ? list : undefined;
    }
    case "links": {
      const list = splitList(s);
      return list.every(URL_LIKE) ? list : undefined;
    }
    case "phones": {
      const list = splitList(s);
      return list.every(PHONE) ? list : undefined;
    }
    case "array":
      return splitList(s);
    case "json":
      try {
        return JSON.stringify(JSON.parse(s));
      } catch {
        return undefined;
      }
    case "files":
      return undefined;
    case "full_name":
      return s.replace(/\s+/g, " ");
    case "number":
    case "currency":
    case "percent": {
      // Never a guess: what isn't clearly one number is refused, so it can be put right.
      return readNumber(t === "percent" ? s.replace(/\s*%$/, "") : s, { money: t === "currency" }) ?? undefined;
    }
    case "date":
      // A sheet can send a midnight along with the day.
      return readDay(s.replace(/[T ,]+0?0:00(:00)?(\.0+)?$/, "")) ?? undefined;
    case "datetime":
      return readMoment(s)?.toISOString();
    case "email":
      return EMAIL.test(s) ? s.toLowerCase() : undefined;
    case "url":
      return URL_LIKE(s) ? s : undefined;
    case "phone":
      return PHONE(s) ? s : undefined;
    case "checkbox":
      return /^(yes|true|1|y)$/i.test(s);
    default:
      return s;
  }
}
