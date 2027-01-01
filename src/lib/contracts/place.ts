// The fields on a contract PDF: who fills each one, how big it starts, and what's in it. Coordinates are points on the
// page as it's shown, from its top left corner. The database checks the same lists (contract_fields_ok in
// db/012_contracts.sql, and db/023_signing.sql for the second person).

import type { Detection, FieldKind, Rect } from "./fields.ts";
import { emptySection } from "./doc.ts";
import { unprintable } from "./letters.ts";
import { quoteWord, unknownWord, type Values } from "./words.ts";

/** The people at the client: the first one signs, then the second. */
export type Side = "client" | "second";
export type Who = Side | "agency" | "quote";
export type Kind = "signature" | "initials" | "date" | "name" | "title" | "company" | "text" | "checkbox" | "number" | "monthly" | "quarterly" | "yearly" | "once" | "start" | "term";
export type PageSize = { width: number; height: number };
export type Placed = Rect & { id: string; page: number; kind: Kind; who: Who; required: boolean; label: string };
/** One person's name and signature, as pictures (data: addresses). */
export type Mark = { name: string; mark: string | null; initials: string | null };
/** The second person. `person` is who's asked, `on` the day they signed. */
export type Second = Omit<Mark, "name"> & { name: string | null; person?: string | null; on?: string | null };
export type Signer = { name: string; title?: string; mark?: string; on?: string };
/** A contract as it was sent with a quote. Without a file it's a written one, and its words are the quote's terms. */
export type Sent = { name: string; file?: string; pages?: PageSize[]; fields?: Placed[]; sha?: string; signer?: Signer; values: Values; filled: Record<string, string> };

export const KINDS: Record<Kind, { label: string; w: number; h: number }> = {
  signature: { label: "Signature", w: 170, h: 40 },
  initials: { label: "Initials", w: 56, h: 26 },
  date: { label: "Date", w: 110, h: 20 },
  name: { label: "Full name", w: 170, h: 20 },
  title: { label: "Job title", w: 140, h: 20 },
  company: { label: "Company", w: 170, h: 20 },
  text: { label: "Text", w: 170, h: 20 },
  checkbox: { label: "Checkbox", w: 14, h: 14 },
  number: { label: "Quote number", w: 80, h: 20 },
  monthly: { label: "Monthly total", w: 110, h: 20 },
  quarterly: { label: "Quarterly total", w: 110, h: 20 },
  yearly: { label: "Yearly total", w: 110, h: 20 },
  once: { label: "One-time total", w: 110, h: 20 },
  start: { label: "Billing start", w: 120, h: 20 },
  term: { label: "Minimum term", w: 110, h: 20 },
};
export const PALETTE: Record<Who, { label: string; kinds: Kind[] }> = {
  client: { label: "Client", kinds: ["signature", "initials", "name", "title", "company", "date", "text", "checkbox"] },
  second: { label: "Second signer", kinds: ["signature", "initials", "name", "title", "company", "date", "text", "checkbox"] },
  agency: { label: "Agency", kinds: ["signature", "name", "title", "company", "date"] },
  quote: { label: "Quote", kinds: ["monthly", "quarterly", "yearly", "once", "start", "term", "number"] },
};
export const MOST_FIELDS = 200;
/** The ones the client types or ticks. The rest fill themselves. */
export const typed = (f: { kind: Kind; who: Who }) => (f.who === "client" || f.who === "second") && (f.kind === "title" || f.kind === "text" || f.kind === "checkbox");

/** The ones one person types or ticks, in reading order. */
export const asksOf = (fields: Placed[], side: Side) => fields.filter((f) => f.who === side && typed(f)).sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);

/** What a field shows. `me` is the client signing now, or how they signed, and `second` the same of the second person. */
export function shownIn(f: Placed, c: Pick<Sent, "signer" | "values" | "filled">, me: Mark, signed = false, second?: Second | null): string {
  const v = c.values;
  if (f.who === "quote") return (f.kind in v ? v[f.kind as keyof Values] : "") ?? "";
  if (f.who === "agency") {
    const s = c.signer;
    return (f.kind === "signature" ? s?.mark : f.kind === "name" ? s?.name : f.kind === "title" ? s?.title : f.kind === "company" ? v.agency : s?.on ? longDay(s.on) : "") ?? "";
  }
  const who = f.who === "second" ? second : me;
  if (f.kind === "signature") return who?.mark ?? "";
  if (f.kind === "initials") return who?.initials ?? "";
  if (f.kind === "name") return who?.name?.trim() ?? "";
  if (f.kind === "company") return v.client ?? "";
  if (f.kind === "date" && f.who === "second") return second?.on ? longDay(second.on) : "";
  if (f.kind === "date") return me.mark || signed ? (v.date ?? "") : "";
  return c.filled[f.id] ?? "";
}
export const longDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });

export const clamp = (r: Rect, p: PageSize): Rect => {
  const n = (v: number) => Math.round(v * 100) / 100;
  const w = Math.min(Math.max(8, r.w), p.width);
  const h = Math.min(Math.max(8, r.h), p.height);
  return { x: n(Math.min(Math.max(0, r.x), p.width - w)), y: n(Math.min(Math.max(0, r.y), p.height - h)), w: n(w), h: n(h) };
};

const AGENCY = /\b(agency|provider|contractor|consultant|supplier|vendor|seller|freelancer|studio|marketer)\b/i;
const CLIENT = /\b(client|customer|buyer|purchaser|owner)\b/i;
const FOUND: Partial<Record<FieldKind, Kind>> = { signature: "signature", initials: "initials", date: "date", name: "name", title: "title", company: "company", text: "text", checkbox: "checkbox" };

/** The spots found in a PDF, given to the agency or the client by what stands above them. */
export function placeFound(d: Detection, agency: string, sizes: PageSize[], id: () => string): Placed[] {
  const says = (label: string, re: RegExp) => re.test(label);
  const mine = agency.trim().toLowerCase();
  const roles = [...d.roles].sort((a, b) => a.position - b.position);
  const sure = new Map<number, Who>();
  for (const r of roles) {
    const label = `${r.label} ${r.person ?? ""}`;
    if ((mine && label.toLowerCase().includes(mine)) || says(label, AGENCY)) sure.set(r.position, "agency");
    else if (says(label, CLIENT)) sure.set(r.position, "client");
  }
  // One of two is known: the other is the other. Neither is: contracts name the agency first. One signer is the client.
  const open = roles.filter((r) => !sure.has(r.position));
  if (roles.length === 1 && open.length) sure.set(open[0]!.position, "client");
  else for (const r of open) sure.set(r.position, [...sure.values()].includes("agency") ? "client" : "agency");
  // Two people at the client each sign their own place. A third one's stays with the first, and is pointed out before sending.
  const theirs = roles.filter((r) => sure.get(r.position) === "client" && d.fields.some((f) => f.role === r.position && f.kind === "signature"));
  if (theirs.length > 1 && roles.some((r) => sure.get(r.position) === "agency")) sure.set(theirs[1]!.position, "second");
  return d.fields.flatMap((f): Placed[] => {
    const kind = FOUND[f.kind];
    const page = sizes[f.page - 1];
    const who = sure.get(f.role) ?? "client";
    if (!kind || !page || (who === "agency" && !PALETTE.agency.kinds.includes(kind))) return [];
    return [{ id: id(), page: f.page, kind, who, required: kind !== "checkbox" && f.required, label: "", ...clamp(f.rect, page) }];
  }).slice(0, MOST_FIELDS);
}

/** Someone with more than one place to sign that has a name beside it: most likely somebody else's line. Nobody, or who. */
export function signsTwice(fields: Placed[]): Side | null {
  for (const who of ["client", "second"] as const) {
    const near = (f: Placed, kind: Kind) => fields.some((o) => o.who === who && o.kind === kind && o.page === f.page && Math.abs(o.y - f.y) < 130 && Math.abs(o.x - f.x) < 130);
    const signs = fields.filter((f) => f.who === who && f.kind === "signature" && near(f, "name"));
    const names = fields.filter((f) => f.who === who && f.kind === "name");
    if (signs.length > 1 && names.length > 1) return who;
  }
  return null;
}
/** What to ask before this contract goes out, after contractBlocked found nothing wrong. */
export type Doubt = { title: string; body: string; ok: string; /** What the other button does. */ cancel: string; sign?: boolean };
export function contractDoubts(k: Pick<Contract, "body" | "file_id" | "fields"> | undefined, signer: Signer | null, texts: (string | null | undefined)[], /** They may add the agency's signature. */ admin = true): Doubt[] {
  const out: Doubt[] = [];
  const odd = unprintable(...texts, k && !k.file_id ? k.body : null);
  if (odd) out.push({ title: "Letters missing in the PDF", body: `${odd} letters show as empty boxes in the PDF and the signed copy. The client's page shows them correctly.`, ok: "Send anyway", cancel: "Back to editing" });
  const twice = k?.file_id ? signsTwice(k.fields) : null;
  if (twice) out.push({ title: "One person signs in two places", body: `${twice === "client" ? "The first signatory" : "The second signatory"} has more than one signature with a name beside it. If one is for somebody else, select the field and change “Signed by”.`, ok: "Send anyway", cancel: "Back to editing" });
  if (k && !k.file_id && !signer?.mark) out.push({ title: "No agency signature", body: "This contract goes out with the client's signature only. A signature can't be added once it's sent.", ok: "Send without it", ...(admin ? { cancel: "Add your signature", sign: true } : { cancel: "Back to editing" }) });
  return out;
}

/** An agency's contract, as it's kept. */
export type Contract = { id: string; name: string; body: string; file_id: string | null; pages: PageSize[]; fields: Placed[]; is_default: boolean };
export const NO_SIGNER = "Agency signature required for this contract";
/** Why this contract can't go out yet, or null when it can. The database checks the same (quote_send and agreement_send),
 *  except for a section left without text, which only this stops. `two` is with a second person, `alone` without a quote. */
export function contractBlocked(k: Pick<Contract, "body" | "file_id" | "fields"> | undefined, signer: Signer | null, { two = false, alone = false } = {}): string | null {
  if (!k) return null;
  if (!k.file_id && !k.body.trim()) return "Contract text required";
  if (k.file_id && !k.fields.some((f) => f.kind === "signature" && f.who === "client")) return "Client signature field required on the contract";
  const signs = k.fields.some((f) => f.kind === "signature" && f.who === "second");
  if (k.file_id && two && !signs) return "Second signature field required on the contract";
  if (k.file_id && !two && k.fields.some((f) => f.who === "second")) return "Second signatory required for this contract";
  if (alone && (k.fields.some((f) => f.who === "quote") || (!k.file_id && quoteWord(k.body)))) return "Quote field in a contract without a quote";
  if (k.fields.some((f) => f.who === "agency") && !signer?.mark) return NO_SIGNER;
  const odd = k.file_id ? null : unknownWord(k.body);
  if (odd !== null) return `Unknown field in the contract text: ${odd || "empty"}`;
  const bare = k.file_id ? null : emptySection(k.body);
  return bare === null ? null : `Text required in section “${bare}”`;
}
