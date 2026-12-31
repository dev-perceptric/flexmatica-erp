// The icon a field shows next to its name, everywhere it has one: the record page, the new-record form, list columns
// and the Data model. A field's own icon (picked in the Data model) wins, then what the field is about, then its type.
// Names are Lucide's; "linkedin" is ours, since Lucide has no company logos.

import { FIELD_TYPES, type FieldType } from "./fieldTypes.ts";

const TYPE_ICON: Record<string, string> = { text: "type", hash: "hash", toggle: "toggle-left", clock: "calendar-clock", calendar: "calendar", tag: "tag", tags: "tags", star: "star", file: "paperclip", dollar: "circle-dollar-sign", mail: "mail", globe: "link", phone: "phone", user: "user", map: "map-pin", code: "braces", list: "brackets", function: "square-function", sigma: "sigma" };

/** What a field is about, by its key. A longer key also matches on its last word: "client_type" reads as "type". */
const BY_KEY: Record<string, string> = {
  domain: "globe",
  website: "globe",
  email: "mail",
  owner_id: "user",
  company_id: "building-2",
  contact_id: "user",
  company: "building-2",
  lifecycle: "refresh-cw",
  pipeline_id: "square-kanban",
  stage: "milestone",
  amount: "circle-dollar-sign",
  currency: "coins",
  probability: "target",
  next_step: "chevron-right",
  deal: "handshake",
  created: "calendar-plus",
  last_touch: "clock",
  industry: "factory",
  size: "users",
  employees: "users",
  seats: "users",
  headcount: "users",
  people: "users",
  linkedin: "linkedin",
  linkedin_url: "linkedin",
  title: "briefcase",
  role: "briefcase",
  buying_role: "crown",
  seniority: "award",
  department: "network",
  description: "text-align-start",
  about: "text-align-start",
  notes: "text-align-start",
  region: "map",
  territory: "map",
  location: "map-pin",
  headquarters: "map-pin",
  address: "map-pin",
  city: "map-pin",
  country: "flag",
  tier: "layers",
  plan: "layers",
  segment: "chart-pie",
  type: "shapes",
  status: "circle-dot",
  health: "heart-pulse",
  source: "compass",
  priority: "signal-high",
  labels: "tags",
  estimate: "clock",
  project: "square-kanban",
  parent: "network",
  cycle: "calendar-sync",
  milestone: "milestone",
  shared: "building-2",
  private: "lock",
  also: "users",
  modules: "package",
  release: "rocket",
  goals: "target",
  repeats: "refresh-cw",
  cycles: "calendar-sync",
  template: "layers",
  urgency: "signal-high",
  product: "package",
  products: "package",
  service: "wrench",
  services: "wrench",
  forecast: "chart-line",
  score: "gauge",
  competitor: "swords",
  tech_stack: "cpu",
  renewal_date: "calendar-sync",
  meeting: "calendar",
  published: "calendar",
  format: "paperclip",
  length: "hash",
  section: "layers",
};
const NAME: Record<string, string> = { company: "building-2", person: "contact", deal: "handshake" };

/** The icon for a type alone. */
export const typeIconName = (t: FieldType | "system" | undefined) => (t === "system" ? "calendar-clock" : (TYPE_ICON[FIELD_TYPES.find((f) => f.value === t)?.icon ?? "text"] ?? "type"));

/** A field's icon name. `name` is its key; `own` is the icon picked for it; `object` tells a company's name from a person's. */
export function fieldIconName(f: { name?: string; type?: FieldType | "system"; own?: string | null; object?: string }): string {
  if (f.own) return f.own;
  const byType = typeIconName(f.type);
  const key = f.name;
  if (!key) return byType;
  if (key === "name") return NAME[f.object ?? ""] ?? byType;
  if (Object.hasOwn(BY_KEY, key)) return BY_KEY[key];
  // Only plain text and choices take a hint from their last word; a date or an amount already says what it is.
  const last = key.slice(key.lastIndexOf("_") + 1);
  return ["text", "long_text", "select", "multi_select"].includes(f.type ?? "text") && Object.hasOwn(BY_KEY, last) ? BY_KEY[last] : byType;
}

/** Every icon a field can get without anyone picking one. */
export const DEFAULT_FIELD_ICONS = [...new Set([...Object.values(TYPE_ICON), ...Object.values(BY_KEY), ...Object.values(NAME)])];
