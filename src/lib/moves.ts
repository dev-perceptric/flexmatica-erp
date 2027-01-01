// A sheet of clients an agency already has, read into one row per client (docs/logic.md, section 30). Pure, so tests load it
// directly. The database checks every row again before it sends anything (move_read in db/030_moves.sql).

import { unzipSync } from "fflate";
import { toMinor } from "./books/money.ts";
import { parseDay } from "./calendarGrid.ts";
import { parseCsv } from "./csv.ts";
import { firstCharge } from "./raises.ts";
import { parseTsv } from "./sheet.ts";
import { box, leastIn, MOST, type Line } from "./quotes.ts";

export const FIELDS = ["client", "person", "email", "service", "price", "day"] as const;
export type Field = (typeof FIELDS)[number];
export const FIELD: Record<Field, string> = { client: "Client", person: "Contact", email: "Email", service: "Service", price: "Monthly price", day: "Next payment" };
/** Which column holds what. -1 is none. */
export type Map = Record<Field, number>;
export type Item = { id: string; name: string; price: number };
/** `was`: the day in the sheet, when that has passed and the next one is taken instead. */
export type Draft = { key: string; client: string; person: string; email: string; on: string | null; was?: string; items: Item[] };
export type Sheet = { /** Every row below the header. */ rows: string[][]; /** The header, or null when the sheet has none. */ head: string[] | null; map: Map };

/** At most this many clients in one sheet, the same as in the database. */
export const MOST_CLIENTS = 500;
export const MOST_ITEMS = 20;
/** Bytes a file may have, packed and unpacked. */
export const MAX_FILE = 5_000_000;
const MAX_XML = 60_000_000;

// Files --------------------------------------------------------------------------------------------------------------------

const plain = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
/** The text of a cell or a shared string: its runs, without how each is said aloud. */
const textOf = (xml: string) => plain([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => m[1] ?? "").join(""));
const column = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The first sheet of an Excel workbook as rows of text. Dates come out as the number Excel keeps for them. */
export function readXlsx(bytes: Uint8Array): string[][] {
  const files = unzipSync(bytes, { filter: (f) => /^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(f.name) && f.originalSize < MAX_XML });
  const read = (name: string) => (files[name] ? new TextDecoder().decode(files[name]) : "");
  const first = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(read("xl/workbook.xml"))?.[1];
  const target = [...read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${first}"`))?.match(/Target="([^"]+)"/)?.[1];
  const path = target ? (target.startsWith("/") ? target.slice(1) : `xl/${target}`) : "xl/worksheets/sheet1.xml";
  const sheet = read(path) || read(Object.keys(files).find((f) => f.startsWith("xl/worksheets/")) ?? "");
  if (!sheet) throw new Error("This file has no sheet");
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textOf(m[1] ?? ""));
  return [...sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((r) => {
    const out: string[] = [];
    for (const [, open = "", inside = ""] of (r[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = /\br="([A-Z]+\d+)"/.exec(open)?.[1];
      const i = at ? column(at) : out.length;
      if (i > 200) continue;
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inside)?.[1] ?? "";
      const type = /\bt="(\w+)"/.exec(open)?.[1];
      while (out.length < i) out.push("");
      out[i] = type === "s" ? (shared[Number(v)] ?? "") : type === "inlineStr" ? textOf(inside) : type === "e" ? "" : plain(v);
    }
    return out;
  });
}

/** Pasted cells or a text file. Copied cells are split by tabs, and a European CSV by semicolons. */
export function readText(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, "");
  // Only what's between the names of the columns counts, not a comma inside one.
  const top = s.replace(/"(?:[^"]|"")*"/g, "").split(/[\r\n]/, 1)[0]!, many = (by: string) => top.split(by).length;
  if (top.includes("\t")) return parseTsv(s);
  return parseCsv(s, many(";") > many(",") ? ";" : ",");
}

// Columns ------------------------------------------------------------------------------------------------------------------

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const isEmail = (s: string) => EMAIL.test(s.trim());
/** Names of a column in the exports of other billing tools, best first. */
const NAMES: Record<Field, RegExp[]> = {
  email: [/^e-?mail/, /e-?mail/],
  day: [/next.*(charge|payment|bill|invoice|due|date)/, /(charge|payment|billing|due|renewal|invoice) ?(date|day)/, /period.*end/, /^(date|day|due|renews?)$/],
  price: [/monthly.*(price|amount|fee|total|rate)/, /^(price|amount|fee|rate|monthly|mrr|total|retainer|cost)\b/, /amount|price|\bmrr\b|\bfee\b/],
  service: [/service/, /^(plan|product|item|description|package|subscription)\b/, /plan|product/],
  person: [/contact/, /^(person|full name|first name|signatory)$/, /person/],
  client: [/^(client|company|customer|business|organi[sz]ation|account)( name)?$/, /(company|client|business|organi[sz]ation)/, /customer|account/, /^name$/],
};
const NONE: Map = { client: -1, person: -1, email: -1, service: -1, price: -1, day: -1 };

function byName(head: string[]): Map {
  const names = head.map((h) => h.trim().toLowerCase().replace(/[_.]+/g, " ").replace(/\s*\([^)]*\)/g, ""));
  const map = { ...NONE };
  const used = new Set<number>();
  const most = Math.max(...FIELDS.map((f) => NAMES[f].length));
  // The best names of every field first, so "Customer email" is never taken as the client.
  for (let i = 0; i < most; i++)
    for (const f of Object.keys(NAMES) as Field[]) {
      if (map[f] >= 0 || !NAMES[f][i]) continue;
      const at = names.findIndex((n, c) => n && !used.has(c) && !/\bid$/.test(n) && !(f !== "email" && /e-?mail/.test(n)) && NAMES[f][i]!.test(n));
      if (at >= 0) {
        map[f] = at;
        used.add(at);
      }
    }
  return map;
}

/** By what's in the cells, for a sheet without a header or the columns whose names nobody knows. */
function byCells(rows: string[][], read: Read, map: Map = { ...NONE }, head: string[] = []): Map {
  const wide = Math.max(0, ...rows.map((r) => r.length));
  const used = new Set(Object.values(map));
  const free = new Set(Array.from({ length: wide }, (_, i) => i).filter((i) => !used.has(i) && !/(^|[\s_])id$/i.test(head[i]?.trim() ?? "")));
  const take = (f: Field, ok: (s: string) => boolean) => {
    if (map[f] >= 0) return;
    const share = (c: number) => { const full = rows.map((r) => r[c]?.trim() ?? "").filter(Boolean); return full.length ? full.filter(ok).length / full.length : 0; };
    const best = [...free].map((c) => [c, share(c)] as const).filter(([, n]) => n > 0.6).sort((a, b) => b[1] - a[1])[0];
    if (best) { map[f] = best[0]; free.delete(best[0]); }
  };
  take("email", isEmail);
  take("day", (s) => /[/.\-\s]/.test(s) && Boolean(readDay(s, read)));
  take("price", (s) => (readPrice(s, read.currency) ?? 0) >= 100);
  take("client", (s) => /\p{L}/u.test(s));
  // What's left of the words: a service repeats, a person doesn't. With one column left, it's the service.
  const left = [...free].filter((c) => rows.some((r) => /\p{L}/u.test(r[c] ?? "")));
  const kinds = (c: number) => new Set(rows.map((r) => r[c]?.trim().toLowerCase())).size;
  const service = map.service >= 0 ? map.service : left.length > 1 ? [...left].sort((a, b) => kinds(a) - kinds(b))[0] : left[0];
  if (service !== undefined) map.service = service;
  const person = left.find((c) => c !== service);
  if (person !== undefined && map.person < 0) map.person = person;
  return map;
}

export type Read = { today: string; currency: string; dayFirst: boolean };

/** Finds the header and which column is which. The person can still change both. */
export function readSheet(grid: string[][], read: Read): Sheet {
  const all = grid.map((r) => r.map((c) => (c ?? "").trim())).filter((r) => r.some(Boolean));
  // Some exports begin with a title or two.
  const at = all.slice(0, 6).findIndex((r) => !r.some(isEmail) && Object.values(byName(r)).filter((c) => c >= 0).length >= 2);
  if (at >= 0) return { rows: all.slice(at + 1), head: all[at]!, map: byCells(all.slice(at + 1), read, byName(all[at]!), all[at]!) };
  // A first row with nothing like an address, a price or a day, above rows that have them, is a header in words we don't know.
  const values = (r: string[]) => r.some((c) => isEmail(c) || (/\d/.test(c) && (readPrice(c, read.currency) !== null || readDay(c, read) !== null)));
  const named = all.length > 1 && !values(all[0]!) && values(all[1]!);
  const rows = named ? all.slice(1) : all;
  return { rows, head: named ? all[0]! : null, map: byCells(rows, read) };
}

// Values -------------------------------------------------------------------------------------------------------------------

/** "$1,800.00", "1.800,00 €", "1800/mo" in minor units, or null. */
export function readPrice(text: string, currency: string): number | null {
  let s = text.replace(/[^\d.,-]/g, "").replace(/[.,]+$/, "");
  if (!/\d/.test(s) || s.startsWith("-")) return null;
  const [dot, comma] = [s.lastIndexOf("."), s.lastIndexOf(",")];
  // The last of the two is the decimal one. A comma alone is one only with fewer than three digits after it.
  if (comma > dot && (dot >= 0 || s.length - comma - 1 < 3)) s = s.replace(/\./g, "").replace(",", ".");
  else if (dot >= 0 && comma < 0 && (s.match(/\./g)!.length > 1 || (s.length - dot - 1 === 3 && /^\d{1,3}\./.test(s)))) s = s.replace(/\./g, "");
  return toMinor(s, currency);
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** A day as sheets write it: a date, a day of the month, or the number Excel keeps. */
export function readDay(text: string, { today, dayFirst }: Pick<Read, "today" | "dayFirst">): string | null {
  const s = text.trim();
  // With a time behind it: "2027-01-15 00:00:00", "2027-01-15T00:00Z", "1/15/2027 9:30 AM".
  const day = /^(\S*\d\S*?)[T ]\d{1,2}:\d{2}/.exec(s)?.[1] ?? s;
  if (/^\d{5}(\.\d+)?$/.test(day)) return iso(1899, 11, 30 + Math.floor(Number(day)));
  const only = /^(\d{1,2})(?:st|nd|rd|th)?(?: of (?:the|each|every) month)?$/i.exec(day);
  if (only) return Number(only[1]) >= 1 && Number(only[1]) <= 31 ? nextOn(today, Number(only[1])) : null;
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const found = parseDay(day.replace(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/, "$1/$2/$3").replace(/^(\d{1,2})-([a-z]{3,})-(\d{2,4})$/i, (_, a: string, b: string, c: string) => `${a} ${b} ${c.length === 2 ? `20${c}` : c}`), new Date(y, m - 1, d), dayFirst);
  if (!found) return null;
  // Without a year, "Jan 15" in December is the one that's coming.
  return found < today && !/\d{4}/.test(day) && !/[/.\-]\d{1,2}[/.\-]\d{2}$/.test(day) ? `${Number(found.slice(0, 4)) + 1}${found.slice(4)}` : found;
}
/** The next day of the month `n` after today. */
export function nextOn(today: string, n: number): string {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return firstCharge("", from, n);
}
/** Whether 3/4 is March or April, when one date in the column settles it. */
export function orderOf(cells: string[], usual: boolean): boolean {
  for (const c of cells) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/.exec(c.trim());
    if (m && Number(m[1]) > 12) return true;
    if (m && Number(m[2]) > 12) return false;
  }
  return usual;
}

/** One row per client. A client on more rows has more services, and so has a row below it with no client of its own. */
export function drafts({ rows, map }: Pick<Sheet, "rows" | "map">, read: Read): Draft[] {
  const get = (r: string[], f: Field) => (map[f] < 0 ? "" : (r[map[f]] ?? "").replace(/\s+/g, " ").trim());
  const how = { ...read, dayFirst: orderOf(rows.map((r) => get(r, "day")), read.dayFirst) };
  const made: Draft[] = [];
  const by = new Map<string, Draft>();
  for (const r of rows) {
    const [client, email] = [get(r, "client"), get(r, "email").toLowerCase()];
    const [service, price] = [get(r, "service"), readPrice(get(r, "price"), read.currency)];
    if (/^(grand |sub)?total\b/i.test(client) || (!client && !email && !service && price === null)) continue;
    if (!client && !email && !service) continue;
    const id = client.toLowerCase() || email;
    let d = id ? by.get(id) : made.at(-1);
    if (!d) {
      const found = readDay(get(r, "day"), how);
      const late = found !== null && found <= read.today;
      d = { key: `r${made.length}`, client: client.slice(0, 200), person: get(r, "person").slice(0, 200), email, on: late ? nextOn(read.today, Number(found.slice(8))) : found, ...(late ? { was: found } : {}), items: [] };
      made.push(d);
      if (id) by.set(id, d);
    }
    if (!d.email && email) d.email = email;
    if (service || price !== null || !d.items.length) d.items.push({ id: `i${d.items.length}`, name: service.slice(0, 200), price: Math.min(price ?? 0, MOST + 1) });
  }
  return made;
}

// Checks -------------------------------------------------------------------------------------------------------------------

export const asLines = (items: Item[]): Line[] => items.map((i) => ({ id: i.id, name: i.name, description: "", qty: 1, price: i.price, every: "month", optional: false, picked: false }));
export const monthlyOf = (items: Item[], taxBp: number) => box(asLines(items), "month", taxBp).total;

export type Problem = { field: "client" | "email" | "day" | "items"; why: string };
/** What's still wrong with a row, in the words the database uses. */
export function problemOf(d: Draft, taxBp: number, today: string, currency?: string): Problem | null {
  if (!d.client.trim()) return { field: "client", why: "Client name required" };
  if (!isEmail(d.email)) return { field: "email", why: "Email address required" };
  if (!d.on) return { field: "day", why: "First payment date required" };
  if (d.on <= today) return { field: "day", why: "First payment date must be in the future" };
  if (Date.parse(d.on) - Date.parse(today) > 366 * 86_400_000) return { field: "day", why: "First payment date must be within a year" };
  if (!d.items.length) return { field: "items", why: "Service required" };
  if (d.items.length > MOST_ITEMS) return { field: "items", why: `Up to ${MOST_ITEMS} services per client` };
  if (d.items.some((i) => !i.name.trim())) return { field: "items", why: "Service name required" };
  if (d.items.some((i) => i.price <= 0)) return { field: "items", why: "Monthly price required" };
  const total = monthlyOf(d.items, taxBp);
  if (total < leastIn(currency)) return { field: "items", why: "Total below the card payment minimum" };
  if (total > MOST || d.items.some((i) => i.price > MOST)) return { field: "items", why: "Total above the card payment limit" };
  return null;
}
/** A row as moves_send takes it. */
export const rowOf = (d: Draft, taxBp: number) => ({ client: d.client.trim(), person: d.person.trim(), email: d.email.trim(), on: d.on, tax_bp: taxBp, lines: d.items.map((i) => ({ name: i.name.trim(), price: i.price })) });

// The list -----------------------------------------------------------------------------------------------------------------

export type MoveState = "sent" | "viewed" | "changes" | "confirmed" | "ready" | "expired" | "closed";
/** Where a client stands. "confirmed" is with their name, and "ready" with a payment method too. */
export function moveState(q: { status: string; expires_on: string | null; pay_by: string | null; paid_at: string | null }, closed: boolean, today: string): MoveState {
  if (q.paid_at) return "ready";
  if (closed) return "closed";
  if (q.status === "declined") return "changes";
  if (q.status === "signed") return q.pay_by && q.pay_by < today ? "expired" : "confirmed";
  return q.expires_on && q.expires_on < today ? "expired" : q.status === "viewed" ? "viewed" : "sent";
}
