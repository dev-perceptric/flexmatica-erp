import { wordsOf, type Rich } from "./rich.ts";

// Columns of a table that hold one kind of thing (docs/logic.md, section 48). What's in a cell stays text, so searching, copying, history
// and exports know it. The header says what kind the column is, and a cell that doesn't fit is marked, never changed or refused.

export type ColKind = "text" | "number" | "date" | "choice" | "people" | "tick";
export const COL_KINDS: { value: ColKind; label: string }[] = [{ value: "text", label: "Text" }, { value: "number", label: "Number" }, { value: "date", label: "Date" }, { value: "choice", label: "Choice" }, { value: "people", label: "People" }, { value: "tick", label: "Checkbox" }];
export const COL_TONES = ["gray", "blue", "green", "amber", "red", "violet"] as const;
export type ColOption = { name: string; tone: (typeof COL_TONES)[number] };
export type Col = { kind: ColKind; options: ColOption[] };
export const TICK = "✓";

export function colOf(attrs: Record<string, unknown> | null | undefined): Col {
  const kind = COL_KINDS.find((k) => k.value === attrs?.col)?.value ?? "text";
  const options = Array.isArray(attrs?.options) ? (attrs.options as Partial<ColOption>[]).filter((o) => typeof o?.name === "string" && o.name).map((o) => ({ name: o.name!, tone: COL_TONES.includes(o.tone!) ? o.tone! : "gray" as const })) : [];
  return { kind, options: kind === "choice" ? options : [] };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-01-05 as it's written in a cell: 5 Jan 2026, which reads the same everywhere. */
export const dateText = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m! - 1]} ${y}`; };
/** The day a cell says, as 2026-01-05. */
export function dateOf(text: string): string | null {
  const t = text.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t), y = 0, mo = 0, d = 0;
  if (m) [y, mo, d] = [+m[1]!, +m[2]!, +m[3]!];
  else {
    m = /^(\d{1,2})\.? ([a-z]{3,9})\.?,? (\d{4})$/i.exec(t);
    const us = m ? null : /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i.exec(t), word = m?.[2] ?? us?.[1];
    if (!word) return null;
    mo = MONTHS.findIndex((x) => word.toLowerCase().startsWith(x.toLowerCase())) + 1;
    [y, d] = m ? [+m[3]!, +m[1]!] : [+us![3]!, +us![2]!];
  }
  const at = new Date(Date.UTC(y, mo - 1, d));
  return mo > 0 && y > 0 && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
}
/** The number a cell says, with either way to write thousands and decimals, and a currency or percent sign around it. */
export function numberOf(text: string): number | null {
  let t = text.trim().replace(/^([-−]?)\s*(?:[$€£¥]|[A-Z]{3}(?=[\s\d]))\s*/, "$1").replace(/\s*(?:[$€£¥%]|(?<=[\s\d])[A-Z]{3})$/, "").replace(/−/g, "-").replace(/[\s\u00a0\u202f'’]/g, "");
  if (!/^[-+]?[\d.,]*\d$/.test(t)) return null;
  const dot = t.lastIndexOf("."), comma = t.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) t = dot > comma ? t.replace(/,/g, "") : t.replace(/\./g, "").replace(",", ".");
  else if (comma >= 0) t = /^[-+]?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  else if (/^[-+]?\d{1,3}(\.\d{3}){2,}$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const YES = /^(✓|✔|☑|x|yes|true|done)$/i, NO = /^(|no|false|☐|-)$/i;
/** How a cell looks: the kind it fits, or that it doesn't. */
export function lookOf(col: Col, cell: Rich): { kind?: ColKind; tone?: string; on?: boolean; bad?: string } {
  const t = wordsOf(cell).trim();
  if (col.kind === "text" || (!t && col.kind !== "tick")) return {};
  if (col.kind === "number") return numberOf(t) === null ? { bad: "Not a number" } : { kind: "number" };
  if (col.kind === "date") return dateOf(t) ? { kind: "date" } : { bad: "Not a date" };
  if (col.kind === "tick") return t === TICK ? { kind: "tick", on: true } : t ? { bad: "Not ticked or empty" } : { kind: "tick", on: false };
  if (col.kind === "choice") { const o = col.options.find((x) => x.name === t); return o ? { kind: "choice", tone: o.tone } : { bad: "Not one of the choices" }; }
  const only = (n: Rich): boolean => n.type === "mention" || (n.type === "text" ? !n.text?.trim() : (n.content ?? []).every(only));
  return only(cell) ? { kind: "people" } : { bad: "Not a teammate" };
}
/** What's shown on a cell, the same while it's written and while it's read. */
export function cellLook(col: Col | undefined, cell: Rich): Record<string, string> {
  const l = col ? lookOf(col, cell) : {};
  return { ...(l.kind ? { "data-kind": l.kind } : {}), ...(l.tone ? { "data-tone": l.tone } : {}), ...(l.on ? { "data-on": "" } : {}), ...(l.bad ? { "data-bad": "", title: l.bad } : {}) };
}
/** What a cell's text becomes when its column gets this kind. The same text when it says nothing of that kind. */
export function fitted(col: Col, text: string, renamed: Record<string, string> = {}): string {
  const t = text.trim();
  if (col.kind === "date") { const d = dateOf(t); return d ? dateText(d) : text; }
  if (col.kind === "tick") return YES.test(t) ? TICK : NO.test(t) ? "" : text;
  if (col.kind === "choice") return Object.hasOwn(renamed, t) ? renamed[t]! : (col.options.find((o) => o.name.toLowerCase() === t.toLowerCase())?.name ?? text);
  return text;
}

/** Compares two cells of a column. Empty ones come last, and what doesn't fit just before them. */
export function compareCells(col: Col, a: Rich, b: Rich, down = false): number {
  const value = (c: Rich): [number, number | string] => {
    const t = wordsOf(c).trim();
    if (col.kind === "tick") return [0, t ? 1 : 0];
    if (!t) return [2, ""];
    if (lookOf(col, c).bad) return [1, t];
    return [0, col.kind === "number" ? numberOf(t)! : col.kind === "date" ? dateOf(t)! : col.kind === "choice" ? col.options.findIndex((o) => o.name === t) : t];
  };
  const [ga, x] = value(a), [gb, y] = value(b);
  if (ga !== gb) return ga - gb;
  const way = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
  return down ? -way : way;
}

/** The column every cell of a table is in, for a table that's read. */
export function columnsOf(table: Rich): number[][] {
  const taken: number[] = [];
  return (table.content ?? []).map((row) => {
    let x = 0;
    const at = (row.content ?? []).map((c) => {
      while ((taken[x] ?? 0) > 0) taken[x++]!--;
      const here = x, wide = Number(c.attrs?.colspan) || 1, tall = Number(c.attrs?.rowspan) || 1;
      for (let i = 0; i < wide; i++) taken[x++] = tall - 1;
      return here;
    });
    for (; x < taken.length; x++) if ((taken[x] ?? 0) > 0) taken[x]!--;
    return at;
  });
}
/** What each column holds: said by the header, which is the first row. */
export function colsIn(table: Rich): Col[] {
  const cols: Col[] = [], at = columnsOf(table)[0] ?? [];
  (table.content?.[0]?.content ?? []).forEach((c, i) => { if (c.type === "tableHeader") cols[at[i]!] = colOf(c.attrs); });
  return cols;
}
