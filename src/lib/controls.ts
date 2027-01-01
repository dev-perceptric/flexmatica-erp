// Rules for the whole agency and the log of changes, in words (docs/logic.md, section 50).
import { formatMoney } from "./books/money.ts";
import { AREAS, LEVELS, type Can } from "./roles.ts";

export type Only = "projects" | "share" | "delete" | "private";
export type Controls = { scripts: boolean; log: boolean; admins_only: Only[] };
export const OFF: Controls = { scripts: false, log: false, admins_only: [] };
export const ONLY: { value: Only; label: string; hint: string }[] = [
  { value: "projects", label: "Start projects", hint: "Members work in the projects they're given" },
  { value: "share", label: "Share outside the team", hint: "Client pages, guests, and public pages and dashboards" },
  { value: "delete", label: "Delete", hint: "Clients, people, deals, quotes, projects, tasks and pages" },
  { value: "private", label: "Hide projects and tasks", hint: "Members can't keep work from the rest of the team" },
];

export type Change = { id: number; at: string; actor: string | null; what: string; did: "added" | "changed" | "deleted"; item: string | null; place: string | null; was: Record<string, unknown> | null; now: Record<string, unknown> | null };
const KEYS: Record<string, string> = {
  role: "role", role_id: "own role", lead_id: "lead", private: "private", is_on: "on", active: "on", archived_at: "archived", accepted_at: "accepted", charges_enabled: "payments on", pay_bank: "bank payments", pay_card: "card payments",
  bill_name: "invoice name", bill_address: "invoice address", bill_tax: "tax number", admins_only: "for admins only", log: "change log", types: "news", shared: "visible to client", company_name: "company", every: "charged", link: "public link", mail_address: "address for requests",
  ending: "ends after this period", monthly: "a month", method: "paid by", stopped_at: "stopped", reminders: "payment and quote reminders", week_mail: "Monday email",
};
const keyText = (k: string) => KEYS[k] ?? k.replaceAll("_", " ");
function valueText(k: string, v: unknown, currency?: unknown): string {
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "none";
  if (k === "can") return AREAS.map((a) => `${a.label}: ${(LEVELS.find((l) => l.value === (v as Can)[a.value])?.label ?? "?").toLowerCase()}`).join(", ");
  if (k === "admins_only") return (v as Only[]).map((o) => ONLY.find((x) => x.value === o)?.label.toLowerCase() ?? o).join(", ");
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (k === "price" || k === "monthly") return money(v, currency);
  if (k.endsWith("_at")) return "yes";
  return Array.isArray(v) ? v.join(", ") : String(v);
}
const money = (v: unknown, currency: unknown) => (typeof currency === "string" ? formatMoney(Number(v), currency) : (Number(v) / 100).toFixed(2));
/** What happened, in one line: "Changed the member kim@agency.com". */
export function changeText(c: Pick<Change, "what" | "did" | "item" | "place" | "was" | "now">): string {
  if (c.what === "refund") return `Refunded ${money(c.now?.amount, c.now?.currency)}${c.item ? ` of ${c.item}` : ""}`;
  if (c.what === "invoice" && c.now?.status === "paid") return `Marked invoice ${c.item} as paid`;
  if (c.what === "invoice" && c.now?.status === "void") return `Cancelled invoice ${c.item}`;
  if (c.what === "billing") return `${c.did === "deleted" ? "Deleted" : c.now?.status === "paused" ? "Paused" : c.now?.status === "active" ? "Resumed" : c.now?.status === "ended" || c.now?.ending === true ? "Ended" : c.now?.ending === false ? "Kept" : "Changed"} the billing of ${c.item}`;
  const it = c.what === "control" || c.what === "agency" ? `the ${c.what === "control" ? "controls" : "agency"}` : `the ${c.what}${c.item ? ` ${c.item}` : ""}`;
  const at = c.place ? ` in ${c.place}` : "";
  if (c.did === "changed" && c.now && "trashed_at" in c.now) return `${c.now.trashed_at ? "Deleted" : "Restored"} ${it}${at}`;
  if (c.did === "deleted" && (c.what === "task" || c.what === "page")) return `Deleted ${it}${at} for good`;
  return `${{ added: "Added", changed: "Changed", deleted: "Deleted" }[c.did]} ${it}${at}`;
}
/** Each thing that changed, from and to. Code isn't written out. */
export function changeLines(c: Pick<Change, "did" | "was" | "now">): string[] {
  if (c.did !== "changed") return [];
  return Object.keys(c.now ?? {}).filter((k) => k !== "trashed_at" && (k !== "currency" || !!c.was && "currency" in c.was)).map((k) => (k === "code" ? "Code changed" : `${keyText(k).replace(/^./, (x) => x.toUpperCase())}: ${valueText(k, c.was?.[k], c.now!.currency)} → ${valueText(k, c.now![k], c.now!.currency)}`));
}
